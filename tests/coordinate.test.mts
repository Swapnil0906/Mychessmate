import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { SQUARES, type Square } from "chess.js";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { coordinatePreferences, coordinateRecovery, trainingStorage, type CoordinateAttempt } from "../src/lib/storage.ts";
import {
  defaultConfig, evaluate, feedbackMs, nextQuestion, sessionResults, formatTime, parseDuration, parseCount, validConfig,
  type CoordinateConfig, type Pool,
} from "../src/lib/training/coordinate.ts";
import { CoordinateRun, restoreCoordinateRun, startCoordinateRun } from "../src/lib/training/coordinateRun.ts";

beforeEach(() => {
  const data = new Map<string, string>();
  Object.assign(globalThis, { indexedDB: new IDBFactory(), IDBKeyRange });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key),
  } });
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: globalThis.localStorage });
});

test("shuffled pools cover every square, including a forced boundary collision", () => {
  let pool: Pool = { remaining: [], balance: 0 };
  let seed = 7;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let round = 0; round < 8; round++) {
    const set = new Set<Square>();
    for (let i = 0; i < 64; i++) {
      const next = nextQuestion(pool, "white", random);
      assert.notEqual(next.question.target, pool.previous);
      assert.equal(next.question.orientation, "white");
      set.add(next.question.target);
      pool = next.pool;
    }
    assert.deepEqual(set, new Set(SQUARES));
  }
  const prior = { remaining: [], previous: SQUARES[0], balance: 0 };
  const forced = nextQuestion(prior, "black", () => 0);
  assert.notEqual(forced.question.target, prior.previous);
  assert.equal(forced.question.orientation, "black");
  assert.deepEqual(prior.remaining, []);
});

test("evaluation retains target and actual selection with fractional response time", () => {
  const q = { target: "a7", orientation: "black" } as const;
  assert.deepEqual(evaluate(q, "a8", 3.5, 109), { ...q, selected: "a8", responseMs: 105.5, correct: false });
  assert(evaluate(q, "a7", 3.5, 109).correct);
});

async function fixture(settings: Partial<CoordinateConfig> = {}, store = trainingStorage) {
  let ms = 0;
  let id = 0;
  const clock = {
    now: () => ms, random: () => 0.7, id: () => String(++id),
    wall: () => 1700000000000 + ms,
  };
  const config = { ...defaultConfig, ...settings };
  const checkpoint = { config, elapsed: 0, pool: { remaining: [], balance: 0 },
    deadline: config.format === "timed" ? clock.wall() + config.seconds * 1000 : undefined };
  await store.startSession({ id: "session", mode: "coordinate", orientation: config.orientation, startedAt: new Date(clock.wall()).toISOString() });
  const run = new CoordinateRun("session", checkpoint, store, [], clock);
  run.resume();
  const advance = (delta: number) => { ms += delta; };
  return { run, advance, clock };
}

async function until(condition: () => boolean) {
  for (let i = 0; i < 250; i++) {
    if (condition()) return;
    await new Promise(resolve => setTimeout(resolve, 2));
  }
  assert.fail("Timed out waiting for session transition");
}

test("first submission wins, readiness is stable, feedback and rendering delays are excluded", async () => {
  const { run, advance } = await fixture();
  const q = run.question!;
  run.answer(q, q.target);
  assert.equal(run.summary.attempts, 0);
  advance(500);
  run.ready(q);
  advance(120);
  run.ready(q);
  advance(80);
  run.answer(q, q.target);
  run.answer(q, q.target);
  await until(() => Number.isFinite(run.nextDelay()));
  assert.equal(run.summary.attempts, 1);
  advance(feedbackMs.correct - 1);
  run.tick();
  assert.equal(run.phase, "feedback");
  advance(1);
  run.tick();
  const next = run.question!;
  advance(50);
  run.ready(next);
  advance(400);
  run.answer(q, q.target);
  run.answer(next, next.target === "a1" ? "h8" : "a1");
  await until(() => Number.isFinite(run.nextDelay()));
  assert.equal(run.nextDelay(), feedbackMs.incorrect);
  run.end();
  await until(() => run.phase === "completed");
  assert.deepEqual((await trainingStorage.sessionAttempts(run.id)).map(a => a.responseMs), [200, 400]);
  assert.equal(run.results?.accuracy, 0.5);
  assert.equal(run.results?.averageCorrectResponseMs, 200);
  assert.equal((await trainingStorage.getSession(run.id))?.status, "completed");
});

test("mixed fixed session balances actual attempts and finishes exactly at ten", async () => {
  const { run, advance } = await fixture({ orientation: "mixed", format: "fixed" });
  for (let i = 0; i < 10; i++) {
    const q = run.question!;
    run.ready(q);
    advance(125);
    run.answer(q, q.target);
    advance(feedbackMs.correct);
    await until(() => run.question !== q || run.phase === "completed");
  }
  assert.equal(run.phase, "completed");
  const rows = await trainingStorage.sessionAttempts(run.id);
  assert.equal(rows.length, 10);
  assert.equal(rows.filter(a => a.orientation === "white").length, 5);
  const session = await trainingStorage.getSession(run.id);
  assert.equal(session?.orientation, "mixed");
  assert.equal(session?.status, "completed");
  const report = await trainingStorage.getReport();
  assert.equal(report.byOrientation.black.attempts, 5);
  assert.equal(report.byOrientation.white.attempts, 5);
});

test("timed deadline rejects a late answer even before any timer fires", async () => {
  const { run, advance } = await fixture({ format: "timed" });
  const q = run.question!;
  run.ready(q);
  advance(30000);
  run.answer(q, q.target);
  await until(() => run.phase === "completed");
  run.tick();
  run.end();
  run.resume();
  run.answer(q, q.target);
  assert.equal(run.duration(), 30000);
  assert.equal(run.results?.attempts, 0);
  assert.equal(run.results?.accuracy, null);
  assert.equal(run.results?.averageCorrectResponseMs, null);
  assert.equal((await trainingStorage.getSession(run.id))?.status, "completed");
});

test("an answer just before expiry commits even while closing", async () => {
  const { run, advance } = await fixture({ format: "timed" });
  const q = run.question!;
  run.ready(q);
  advance(29999);
  run.answer(q, q.target);
  advance(1000);
  run.tick();
  await until(() => run.phase === "completed");
  assert.equal(run.results?.attempts, 1);
  assert.equal(run.duration(), 30000);
});

test("hidden time consumes the deadline, invalidates the target and records no miss", async () => {
  const { run, advance } = await fixture({ format: "timed", orientation: "black" });
  const q = run.question!;
  run.ready(q);
  advance(9000);
  run.pause();
  advance(15000);
  run.tick();
  assert.equal(run.duration(), 24000);
  run.resume();
  const next = run.question!;
  assert.notEqual(next.target, q.target);
  run.ready(next);
  run.answer(q, q.target);
  assert.equal(run.summary.attempts, 0);
  advance(6000);
  run.tick();
  await until(() => run.phase === "completed");
  assert.equal(run.results?.incorrect, 0);
});

test("ending an incomplete challenge abandons it without inventing answers", async () => {
  const { run } = await fixture({ format: "fixed" });
  run.end();
  await until(() => run.phase === "completed");
  assert.equal((await trainingStorage.getSession(run.id))?.status, "abandoned");
  assert.deepEqual(run.results?.missed, []);
});

test("retry reuses the original ID after a failed write and survives ambiguous commit", async () => {
  const ids: string[] = [];
  const store = { ...trainingStorage, async recordAttempt(answer: CoordinateAttempt) {
    ids.push(answer.id);
    if (ids.length === 1) throw new Error("offline storage failure");
    await trainingStorage.recordAttempt(answer);
    if (ids.length === 2) throw new Error("lost response");
  } };
  const { run } = await fixture({}, store);
  const q = run.question!;
  run.ready(q);
  run.answer(q, q.target);
  await until(() => run.phase === "error");
  assert.equal((await coordinateRecovery.load(run.id))?.pending?.id, "1");
  run.retry();
  await until(() => run.phase === "error");
  run.retry();
  await until(() => run.phase === "active");
  assert.deepEqual(ids, ["1", "1", "1"]);
  assert.equal((await store.getSession(run.id))?.attempts, 1);
  assert.equal(run.summary.attempts, 1);
});

test("a reload restores preferences and replays an uncommitted answer once", async () => {
  const { run, advance, clock } = await fixture({ orientation: "mixed" }, {
    ...trainingStorage, async recordAttempt() { throw new Error("unavailable"); },
  });
  await coordinatePreferences.save(run.config);
  const q = run.question!;
  run.ready(q);
  advance(310);
  run.answer(q, q.target);
  await until(() => run.phase === "error");
  const saved = await coordinateRecovery.load(run.id);
  assert(saved);
  const restored = new CoordinateRun(run.id, saved, trainingStorage, [], clock);
  restored.resume();
  await until(() => restored.phase === "active");
  assert.deepEqual(await coordinatePreferences.load(), restored.config);
  assert.equal(restored.duration(), 310);
  assert.notEqual(restored.question?.target, q.target);
  restored.end();
  await until(() => restored.phase === "completed");
  assert.equal(restored.results?.attempts, 1);
  assert.equal(await coordinateRecovery.load(run.id), null);
});

test("miss ranking counts target squares across orientations, not wrong selections", () => {
  const rows = (["e4", "a2", "e4"] as const).map((target, i): CoordinateAttempt => ({
    mode: "coordinate", id: String(i), sessionId: "s", target, selected: "g7",
    orientation: i ? "white" : "black", correct: false, responseMs: 250,
    attemptedAt: new Date(i).toISOString(),
  }));
  assert.deepEqual(sessionResults(rows).missed, [{ square: "e4", count: 2 }, { square: "a2", count: 1 }]);
  assert.equal(sessionResults(rows).averageCorrectResponseMs, null);
  assert.deepEqual(sessionResults(rows.slice(0, 1)).missed, []);
});

test("custom times accept only whole fields within 10 seconds through 4 hours", () => {
  assert.equal(parseDuration("0", "00", "10"), 10);
  assert.equal(parseDuration("03", "59", "59"), 14399);
  assert.equal(parseDuration("4", "0", "0"), 14400);
  assert.equal(formatTime(10), "00:10");
  assert.equal(formatTime(3599), "59:59");
  assert.equal(formatTime(3600), "01:00:00");
  assert.equal(formatTime(14400), "04:00:00");
  for (const bad of ["", " ", "-1", "1.5", "1e1", "+4", "60"]) {
    assert.equal(parseDuration("0", bad, "20"), null);
    assert.equal(parseDuration("0", "2", bad), null);
    assert.equal(parseDuration(bad, "1", "0"), null);
  }
  assert.equal(parseDuration("0", "0", "9"), null);
  assert.equal(parseDuration("4", "0", "1"), null);
  for (const n of [9, 10.5, Infinity, 14401, "1e2"]) {
    assert(!validConfig({ ...defaultConfig, customTime: true, seconds: n }));
  }
  assert(validConfig(defaultConfig));
});

test("custom counts, including preset-equivalent choices, persist without coercion", async () => {
  for (const bad of ["0", "1001", "3.1", "-10", "1e2", " ", "+1", ""]) {
    assert.equal(parseCount(bad), null);
  }
  for (const n of [1, 10, 65, 1000]) {
    assert.equal(parseCount(String(n)), n);
    const config = { ...defaultConfig, customCount: true, questions: n, customTime: true, seconds: 3600 };
    await coordinatePreferences.save(config);
    assert.deepEqual(await coordinatePreferences.load(), config);
  }
  for (const n of [0, 3.1, 1001]) {
    await assert.rejects(coordinatePreferences.save({ ...defaultConfig, customCount: true, questions: n }));
  }
});

function clocks() {
  let wall = 1700000000000;
  let mono = 0;
  let seq = 0;
  return {
    wall: () => wall, now: () => mono, id: () => String(++seq), random: () => 0.25,
    advance(ms: number) { wall += ms; mono += ms; },
    suspend(ms: number) { wall += ms; },
  };
}
const timed = { ...defaultConfig, format: "timed", seconds: 60 } as const;

async function recover(run: CoordinateRun, clock: ReturnType<typeof clocks>) {
  const session = await trainingStorage.getSession(run.id);
  assert(session);
  const restored = await restoreCoordinateRun(session, trainingStorage, clock);
  assert(restored);
  restored.resume();
  return restored;
}

test("repeated refresh preserves the absolute deadline even when performance.now stops", async () => {
  const clock = clocks();
  let run = await startCoordinateRun(timed, trainingStorage, clock);
  const deadline = run.deadline;
  run.resume();
  run.ready(run.question!);
  clock.advance(2500);
  run.pause();
  clock.suspend(15000);
  run = await recover(run, clock);
  assert.equal(run.deadline, deadline);
  assert.equal(run.remaining(), 42500);
  run.ready(run.question!);
  clock.advance(100);
  run.answer(run.question!, run.question!.target);
  await until(() => run.nextDelay() <= feedbackMs.correct);
  assert.equal(run.summary.totalResponseMs, 100);
  run.pause();
  clock.suspend(1200);
  run = await recover(run, clock);
  assert.equal(run.remaining(), 41200);
  assert.equal(run.summary.attempts, 1);
  assert.equal(run.deadline, deadline);
  clock.suspend(50000);
  run.tick();
  await until(() => run.phase === "completed");
  assert.equal(Date.parse((await trainingStorage.getSession(run.id))!.endedAt!), deadline);
});

test("refresh after expiry completes a legacy checkpoint using the original start", async () => {
  const clock = clocks();
  const run = await startCoordinateRun(timed, trainingStorage, clock);
  const saved = await coordinateRecovery.load(run.id);
  assert(saved);
  delete saved.deadline;
  await coordinateRecovery.save(run.id, saved);
  clock.suspend(70000);
  const resumed = await recover(run, clock);
  await until(() => resumed.phase === "completed");
  assert.equal(resumed.results?.attempts, 0);
  assert.equal(resumed.duration(), 60000);
  assert.equal(await coordinateRecovery.current(), null);
  assert.equal(await coordinateRecovery.load(run.id), null);
});

test("an unacknowledged but committed attempt reconciles once for fixed and free recovery", async () => {
  const clock = clocks();
  for (const format of ["fixed", "free"] as const) {
    const config = { ...defaultConfig, format, orientation: "mixed" as const };
    const run = await startCoordinateRun(config, trainingStorage, clock);
    run.resume();
    run.ready(run.question!);
    clock.advance(125);
    run.answer(run.question!, run.question!.target);
    await until(() => Number.isFinite(run.nextDelay()));
    assert((await coordinateRecovery.load(run.id))?.pending);
    const restored = await recover(run, clock);
    assert.equal(restored.id, run.id);
    assert.equal(restored.summary.correct, 1);
    assert.equal(restored.summary.attempts, 1);
    assert.notEqual(restored.question?.orientation, run.question?.orientation);
    assert.equal((await trainingStorage.getSession(run.id))?.status, "active");
    restored.end();
    await until(() => restored.phase === "completed");
    assert.equal(restored.results?.attempts, 1);
    assert.equal(restored.ending, format === "fixed" ? "abandoned" : "completed");
  }
});

test("a suspended timer expires during feedback without another prompt", async () => {
  const clock = clocks();
  const run = await startCoordinateRun(timed, trainingStorage, clock);
  run.resume();
  run.ready(run.question!);
  clock.advance(59950);
  run.answer(run.question!, run.question!.target);
  await until(() => run.phase === "feedback");
  clock.suspend(8000);
  run.resume();
  await until(() => run.phase === "completed");
  assert.equal(run.results?.attempts, 1);
  assert.equal(run.duration(), 60000);
});

test("expiry waits for a delayed accepted write and completes exactly once", async () => {
  const clock = clocks();
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let completions = 0;
  const store = {
    ...trainingStorage,
    async recordAttempt(answer: CoordinateAttempt) {
      await gate;
      await trainingStorage.recordAttempt(answer);
    },
    async completeSession(id: string, endedAt: string) {
      completions++;
      return trainingStorage.completeSession(id, endedAt);
    },
  };
  const run = await startCoordinateRun(timed, store, clock);
  run.resume();
  const q = run.question!;
  run.ready(q);
  clock.advance(59999);
  run.answer(q, q.target);
  clock.suspend(9000);
  run.tick();
  run.tick();
  run.resume();
  assert.equal(run.phase, "completing");
  assert.equal(completions, 0);
  release();
  await until(() => run.phase === "completed");
  run.tick();
  assert.equal(completions, 1);
  assert.equal(run.results?.attempts, 1);
});

test("an explicit exit during an interrupted write survives refresh past the deadline", async () => {
  const clock = clocks();
  let interrupt!: () => void;
  const delayed = new Promise<void>(resolve => { interrupt = resolve; });
  let writing = false;
  const run = await startCoordinateRun(timed, {
    ...trainingStorage,
    async recordAttempt() {
      writing = true;
      await delayed;
      throw new Error("Interrupted transaction");
    },
  }, clock);
  run.resume();
  run.readyCurrent();
  clock.advance(500);
  run.answer(run.question!, run.question!.target);
  await until(() => writing);
  const accepted = run.feedback!;
  run.end();
  interrupt();
  await until(() => run.phase === "error");
  clock.suspend(65000);
  const restored = await recover(run, clock);
  await until(() => restored.phase === "completed");
  assert.equal((await trainingStorage.getSession(run.id))?.status, "abandoned");
  assert.equal(restored.duration(), 500);
  assert.deepEqual(await trainingStorage.sessionAttempts(run.id), [accepted]);
});

test("train again gets a new ID and preserves the previous record and answer", async () => {
  const clock = clocks();
  const run = await startCoordinateRun({ ...defaultConfig, format: "fixed", customCount: true, questions: 1 }, trainingStorage, clock);
  run.resume();
  run.ready(run.question!);
  run.answer(run.question!, run.question!.target);
  clock.advance(feedbackMs.correct);
  await until(() => run.phase === "completed");
  const again = await startCoordinateRun(run.config, trainingStorage, clock);
  assert.notEqual(again.id, run.id);
  assert.equal(await coordinateRecovery.current(), again.id);
  assert.equal(again.summary.attempts, 0);
  assert.equal((await trainingStorage.getSession(run.id))?.status, "completed");
  assert.equal((await trainingStorage.sessionAttempts(run.id)).length, 1);
  assert.equal((await trainingStorage.getReport()).overall.correct, 1);
});

test("malformed recovery data never creates a replacement session or deletes history", async () => {
  const clock = clocks();
  const run = await startCoordinateRun(timed, trainingStorage, clock);
  const saved = await coordinateRecovery.load(run.id);
  assert(saved);
  await coordinateRecovery.save(run.id, { ...saved, deadline: run.deadline! + 1234 });
  await assert.rejects(recover(run, clock), /deadline/);
  assert.equal((await trainingStorage.activeSessions()).length, 1);
  assert.equal(await coordinateRecovery.current(), run.id);
});
