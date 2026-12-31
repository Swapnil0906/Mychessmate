import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { coordinatePreferences, trainingStorage, type TrainingStorage } from "../src/lib/storage.ts";
import { defaultConfig, feedbackMs } from "../src/lib/training/coordinate.ts";
import {
  drawNotation, gradeNotation, notationDefaults, notationPreferences, notationRecovery, notationResults,
  restoreNotationRun, startNotationRun, validNotation, type NotationConfig, type NotationPool,
} from "../src/lib/training/notation/trainer.ts";
import { levels } from "../src/lib/training/notation/moves.ts";
import { curatedMoves } from "../src/lib/training/notation/fixtures.ts";
import { questionKey } from "../src/lib/training/notation/generator.ts";

beforeEach(() => {
  Object.assign(globalThis, { indexedDB: new IDBFactory(), IDBKeyRange });
  for (const key of ["localStorage", "sessionStorage"]) {
    const data = new Map<string, string>();
    Object.defineProperty(globalThis, key, { configurable: true, value: {
      getItem: (name: string) => data.get(name) ?? null,
      setItem: (name: string, value: string) => data.set(name, value),
      removeItem: (name: string) => data.delete(name),
    } });
  }
});

function clocks(value = 0) {
  let time = 0;
  let serial = 0;
  return {
    now: () => time, wall: () => 1700000000000 + time,
    random: () => value, id: () => String(++serial),
    advance(delta: number) { time += delta; },
  };
}

async function start(settings: Partial<NotationConfig> = {}, clock = clocks(), store: TrainingStorage = trainingStorage) {
  const run = await startNotationRun({ ...notationDefaults, ...settings }, store, clock);
  run.resume();
  run.readyCurrent();
  return { run, clock };
}

async function until(done: () => boolean) {
  for (let i = 0; i < 300; i++) {
    if (done()) return;
    await new Promise(resolve => setTimeout(resolve, 3));
  }
  assert.fail("Missing session transition");
}

test("independent preferences validate levels, flags and custom challenge boundaries", async () => {
  const config = { ...notationDefaults, customTime: true, customCount: true };
  for (const difficulty of [...levels, "mixed"]) assert.ok(validNotation({ ...config, difficulty }));
  for (const invalid of [{ difficulty: "easy" }, { indicators: 1 }, { explanations: null }]) {
    assert.ok(!validNotation({ ...config, ...invalid }));
  }
  for (const seconds of [9, 10, 14400, 14401, 10.5]) {
    assert.equal(validNotation({ ...config, seconds }), [10, 14400].includes(seconds));
  }
  for (const questions of [0, 1, 1000, 1001, 3.5]) {
    assert.equal(validNotation({ ...config, questions }), [1, 1000].includes(questions));
  }
  await coordinatePreferences.save(defaultConfig);
  await notationPreferences.save(config);
  assert.deepEqual(await notationPreferences.load(), config);
  assert.deepEqual(await coordinatePreferences.load(), defaultConfig);
});

test("mixed levels cover shuffled groups of four with balanced, independent orientation", async () => {
  const { run, clock } = await start({ orientation: "mixed", difficulty: "mixed", format: "fixed", customCount: true, questions: 8 });
  const seen = [];
  let previous = "";
  for (let i = 0; i < 8; i++) {
    const q = run.question!;
    assert.notEqual(questionKey(q), previous);
    previous = questionKey(q);
    seen.push(q.difficulty);
    run.ready(q);
    run.answer(q, q);
    run.prepare();
    clock.advance(400);
    await until(() => { run.tick(); return run.phase !== "feedback"; });
  }
  await until(() => run.phase === "completed");
  for (const i of [0, 4]) assert.deepEqual(new Set(seen.slice(i, i + 4)), new Set(levels));
  assert.equal(run.results!.answers.filter(row => row.orientation === "white").length, 4);
  assert.equal(run.results!.correct, 8);
  assert.equal((await trainingStorage.getSession(run.id))?.orientation, "mixed");
});

test("illegal movement, stale and duplicate submissions cannot change the response clock or totals", async () => {
  const { run, clock } = await start();
  const q = run.question!;
  assert.equal(q.sideToMove, "b");
  assert.equal(q.orientation, "white");
  clock.advance(100);
  run.answer(q, { from: q.from, to: q.from });
  assert.equal(run.summary.attempts, 0);
  clock.advance(120);
  run.answer(q, q);
  run.answer(q, q);
  assert.equal(run.feedback?.responseMs, 220);
  assert.equal(run.summary.attempts, 1);
  run.prepare();
  clock.advance(feedbackMs.correct - 1);
  run.tick();
  assert.equal(run.phase, "feedback");
  clock.advance(1);
  await until(() => { run.tick(); return run.phase === "inspect"; });
  clock.advance(6000);
  run.tick();
  assert.equal(run.question, q);
  run.advance();
  run.readyCurrent();
  run.answer(q, q);
  clock.advance(43);
  run.answer(run.question!, run.question!);
  assert.equal(run.feedback?.responseMs, 43);
  run.end();
  await until(() => run.phase === "completed");
  assert.equal(run.results!.attempts, 2);
});

test("wrong knight to the same square counts once and records its actual SAN for review", async () => {
  const { run, clock } = await start({ difficulty: "master", explanations: false }, clocks(.91));
  const q = run.question!;
  assert.equal(q.san, "Nb3d2");
  run.answer(q, { from: "b1", to: "d2" });
  assert.equal(run.feedback?.execution?.actualSan, "N1d2");
  assert.equal(run.feedback?.correct, false);
  assert.equal(run.feedback?.fenBefore, q.fenBefore);
  clock.advance(849);
  run.tick();
  assert.equal(run.question, q);
  clock.advance(1);
  await until(() => { run.tick(); return run.phase === "active"; });
  assert.notEqual(run.question, q);
  run.end();
  await until(() => run.phase === "completed");
  assert.equal(run.results!.byCategory.get("squareDisambiguation")?.incorrect, 1);
  assert.ok(!run.results!.byCategory.has("capture"));
  assert.equal(notationResults([]).byCategory.size, 0);
});

test("castling, en passant and promotions preserve canonical identity in either orientation", () => {
  for (const san of ["O-O", "O-O-O", "exd3", "a8=Q", "a8=B", "a8=N", "a8=R"]) {
    const move = curatedMoves.find(m => m.san === san)!;
    for (const orientation of ["white", "black"] as const) {
      const q = { ...move, orientation, id: san, source: "curated" as const };
      const answer = gradeNotation(q, q, 1)!;
      assert.ok(answer.correct);
      assert.equal(answer.execution.expectedUci, move.uci);
      assert.equal(answer.execution.actualSan, san);
      assert.equal(answer.orientation, orientation);
      if (move.promotion) {
        assert.equal(gradeNotation(q, { from: move.from, to: move.to }, 1), null);
        assert.equal(gradeNotation(q, { ...q, promotion: move.promotion === "q" ? "b" : "q" }, 1)?.correct, false);
      }
    }
  }
});

const timed = { format: "timed", customTime: true, seconds: 10, difficulty: "master" } as const;

test("uncommitted promotion and late choice expire without an attempt", async () => {
  const { run, clock } = await start(timed, clocks(.06));
  const q = run.question!;
  assert.equal(q.promotion, "n");
  run.answer(q, { from: q.from, to: q.to });
  assert.equal(run.summary.attempts, 0);
  clock.advance(10000);
  run.answer(q, q);
  await until(() => run.phase === "completed");
  assert.equal(run.results!.attempts, 0);
});

test("expiry during feedback waits for the accepted write and preserves the deadline", async () => {
  const { run, clock } = await start(timed);
  clock.advance(9900);
  run.answer(run.question!, run.question!);
  clock.advance(500);
  run.tick();
  await until(() => run.phase === "completed");
  assert.equal(run.results!.correct, 1);
  assert.equal((await trainingStorage.getSession(run.id))?.endedAt, new Date(run.deadline!).toISOString());
});

test("refresh reconciles nested answer fields and resumes without extending the timer", async () => {
  const { run, clock } = await start(timed);
  const q = run.question!;
  run.answer(q, q);
  await until(() => run.nextDelay() === 400);
  clock.advance(5100);
  const session = (await trainingStorage.getSession(run.id))!;
  const restored = (await restoreNotationRun(session, trainingStorage, clock))!;
  restored.resume();
  assert.equal(restored.remaining(), 4900);
  assert.equal(restored.summary.correct, 1);
  assert.notEqual(questionKey(restored.question!), questionKey(q));
  restored.pause();
  clock.advance(5000);
  restored.resume();
  await until(() => restored.phase === "completed");
  assert.equal(await notationRecovery.current(), null);
  assert.equal(await notationRecovery.load(run.id), null);
  const again = await startNotationRun(restored.config, trainingStorage, clock);
  assert.notEqual(again.id, run.id);
  assert.equal((await trainingStorage.sessionAttempts(run.id)).length, 1);
});

test("unacknowledged write retries the same move ID without inflating results", async () => {
  const ids: string[] = [];
  const { run } = await start({}, clocks(), {
    ...trainingStorage,
    async recordAttempt(answer) {
      ids.push(answer.id);
      await trainingStorage.recordAttempt(answer);
      throw new Error("Lost acknowledgement");
    },
  });
  run.answer(run.question!, run.question!);
  await until(() => run.phase === "error");
  const pending = (await notationRecovery.load(run.id))!.pending!;
  run.retry();
  await until(() => run.phase === "active");
  assert.deepEqual(ids, [pending.id, pending.id]);
  assert.deepEqual(await trainingStorage.sessionAttempts(run.id), [pending]);
  run.end();
  await until(() => run.phase === "completed");
  assert.equal(run.results!.attempts, 1);
});

test("a failed promotion write survives refresh, rejects corrupt metadata and replays exactly once", async () => {
  const { run, clock } = await start(timed, clocks(.06), {
    ...trainingStorage,
    async recordAttempt() { throw new Error("Write aborted"); },
  });
  const q = run.question!;
  run.answer(q, { from: q.from, to: q.to, promotion: "b" });
  await until(() => run.phase === "error");
  const pending = (await notationRecovery.load(run.id))!.pending!;
  assert.ok("played" in pending);
  assert.equal(pending.execution?.actualSan, "a8=B");
  assert.equal(pending.correct, false);
  await assert.rejects(trainingStorage.recordAttempt({
    ...pending, execution: { ...pending.execution!, actualSan: "a8=N" },
  }), /Inconsistent execution/);
  assert.deepEqual(await trainingStorage.sessionAttempts(run.id), []);
  clock.advance(11000);
  const saved = (await trainingStorage.getSession(run.id))!;
  const restored = (await restoreNotationRun(saved, trainingStorage, clock))!;
  restored.resume();
  await until(() => restored.phase === "completed");
  assert.deepEqual(await trainingStorage.sessionAttempts(run.id), [pending]);
  assert.equal(restored.results?.incorrect, 1);
});

test("profile 200 deterministic mixed draws without React, storage or rendering", () => {
  let pool: NotationPool = { balance: 0, remaining: [] };
  let seed = 612;
  const clock = { ...clocks(), random: () => (seed = seed * 16807 % 2147483647) / 2147483647 };
  const times = [];
  for (let i = 0; i < 200; i++) {
    const start = performance.now();
    const next = drawNotation(pool, { ...notationDefaults, difficulty: "mixed" }, clock);
    times.push(performance.now() - start);
    pool = next.pool;
  }
  times.sort((a, b) => a - b);
  console.log("Mixed draw ms", { median: times[99], p95: times[189], max: times[199] });
});
