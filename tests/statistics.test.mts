import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { DEFAULT_POSITION } from "chess.js";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { trainingStorage as store, type CoordinateAttempt } from "../src/lib/storage.ts";
import { indexHistory, overview } from "../src/lib/training/overview.ts";
import { gradeNotation, gradeWriting, type Prompt } from "../src/lib/training/notation/trainer.ts";
import { curatedMoves } from "../src/lib/training/notation/fixtures.ts";

beforeEach(() => Object.assign(globalThis, { indexedDB: new IDBFactory(), IDBKeyRange }));
const now = new Date(2026, 2, 11, 12);
const date = (offset: number, ms = 0) => new Date(2026, 2, 11 + offset, 0, 0, 0, ms).toISOString();
const start = (id: string, startedAt = date(0)) => store.startSession({
  id, startedAt, mode: "coordinate", orientation: "white",
});
function row(sessionId: string, id: string, correct = true, responseMs = 500, attemptedAt = date(0, 10)): CoordinateAttempt {
  return { sessionId, id, mode: "coordinate", target: "a1", selected: correct ? "a1" : "h8",
    orientation: "white", attemptedAt, correct, responseMs };
}
const read = async () => indexHistory(await store.statisticsSnapshot());

test("empty periods have no accuracy, speed or duration", async () => {
  const result = overview(await read(), 7, "all", now);
  assert.equal(result.overall.attempts, 0);
  assert.equal(result.overall.accuracy, null);
  assert.equal(result.overall.averageCorrectMs, null);
  assert.equal(result.durationMs, null);
  assert.equal(result.series.length, 7);
  assert.ok(result.series.every(p => p.attempts === 0 && p.accuracy === null));
});

test("accuracy is weighted by answers and correct-only speed includes zero and fractional times", async () => {
  await start("first");
  await store.recordAttempt(row("first", "a", true, 0));
  await store.completeSession("first", date(0, 5000));
  await start("second");
  for (const [i, correct] of [true, false, false, false].entries()) {
    await store.recordAttempt(row("second", "b" + i, correct, correct ? 501.5 : 5));
  }
  await store.abandonSession("second", date(0, 7000));
  const r = overview(await read(), "all", "all", now);
  assert.equal(r.overall.accuracy, 2 / 5);
  assert.equal(r.overall.averageCorrectMs, 250.75);
  assert.equal(r.completed, 1);
  assert.equal(r.abandoned, 1);
  assert.equal(r.durationMs, 12000);
  assert.equal(r.series[0].accuracy, 0.4);
  assert.equal(r.sessions.reduce((sum, s) => sum + s.summary.correct, 0), r.overall.correct);
});

test("local midnight boundaries and cross-boundary answers remain consistent across filters", async () => {
  await start("prior", date(-6, -1));
  await store.recordAttempt(row("prior", "old", false, 10, date(-6, -1)));
  await store.recordAttempt(row("prior", "boundary", true, 20, date(-6)));
  await store.completeSession("prior", date(-6, 10));
  await start("current");
  await store.recordAttempt(row("current", "now", false, 1, now.toISOString()));
  const data = await read();
  const week = overview(data, 7, "coordinate", now);
  assert.equal(week.completed, 0);
  assert.equal(week.active, 1);
  assert.equal(week.durationMs, null);
  assert.equal(week.overall.accuracy, 0.5);
  assert.deepEqual(week.series.map(p => p.accuracy), [1, null, null, null, null, null, 0]);
  assert.equal(week.sessions[1].included, false);
  assert.deepEqual(week.sessions[1].answers.map(a => a.id), ["boundary"]);
  const month = overview(data, 30, "all", now);
  assert.equal(month.completed, 1);
  assert.equal(month.overall.attempts, 3);
  assert.equal(month.series.length, 30);
});

test("session and answer IDs count once, ordered newest session first and oldest answer first", async () => {
  await start("older", date(-30));
  await start("newer", date(-29));
  const early = row("newer", "early", false, 20, date(-29));
  const late = row("newer", "late", false, 50, date(-28));
  await store.recordAttempt(late);
  await store.recordAttempt(early);
  const { sessions } = await store.statisticsSnapshot();
  const data = indexHistory({ sessions: [...sessions, ...sessions], attempts: [late, early, late] });
  const all = overview(data, "all", "all", now);
  assert.deepEqual(all.sessions.map(s => s.session.id), ["newer", "older"]);
  assert.deepEqual(all.sessions[0].answers, [early, late]);
  assert.equal(all.overall.attempts, 2);
  assert.equal(all.overall.averageCorrectMs, null);
  assert.equal(overview(data, 30, "all", now).sessions.length, 1);
});

test("notation directions remain independent of legacy notation and stored practice settings", async () => {
  const q: Prompt = { ...curatedMoves[0], id: "q", orientation: "white", source: "curated" };
  for (const id of ["execute", "write", "legacy"]) {
    await store.startSession({ id, startedAt: date(0), mode: "notation", orientation: "white" });
    const base = { id, sessionId: id, attemptedAt: date(0, 10) };
    if (id === "legacy") await store.recordAttempt({ ...base, mode: "notation", target: "e4", correct: true,
      targetSan: "e4", fenBefore: DEFAULT_POSITION, played: { from: "e2", to: "e4" }, responseMs: 100, orientation: "white" });
    else if (id === "write") await store.recordAttempt({ ...base, ...gradeWriting(q, "?", 10)! });
    else await store.recordAttempt({ ...base, ...gradeNotation(q, q, 500)! });
    await store.completeSession(id, date(0, 1000));
  }
  await store.startSession({ id: "empty", startedAt: date(0), mode: "notation", orientation: "mixed",
    practice: { format: "fixed", strategy: "standard", direction: "observeWrite", difficulty: "mixed" } });
  const data = await read();
  const all = overview(data, "all", "all", now);
  assert.equal(all.byExercise.unknown.attempts, 1);
  assert.equal(all.overall.attempts, 3);
  const legacy = all.sessions.find(s => s.exercise === "unknown")!;
  assert.equal(legacy.strategy, null);
  assert.equal(legacy.session.practice, undefined);
  assert.deepEqual(legacy.observedLevels, []);
  const writing = overview(data, 7, "observeWrite", now);
  assert.equal(writing.overall.accuracy, 0);
  assert.equal(writing.completed, 1);
  assert.equal(writing.active, 1);
  assert.equal(writing.durationMs, 1000);
  assert.equal(writing.byExercise.unknown.attempts, 0);
  assert.equal(writing.sessions.find(s => !s.answers.length)?.strategy, "Standard");
  assert.equal(overview(data, 7, "readExecute", now).overall.accuracy, 1);
});

test("long ranges are bounded and preserve totals and recorded adaptive strategy", async () => {
  await start("long", date(-500));
  for (const offset of [-500, -499, 0]) {
    await store.recordAttempt({ ...row("long", String(offset), offset !== 0, 900, date(offset)),
      selection: { strategy: "adaptive", bucket: "review", targetSkill: "coordinate:square:a1:orientation:white", version: "1.0.0" } });
  }
  const r = overview(await read(), "all", "all", now);
  assert.ok(r.series.length <= 30);
  assert.equal(r.series.reduce((n, p) => n + p.attempts, 0), 3);
  assert.equal(r.series[0].accuracy, 1);
  assert.equal(r.series.at(-1)?.accuracy, 0);
  assert.equal(r.sessions[0].strategy, "Adaptive");
});
