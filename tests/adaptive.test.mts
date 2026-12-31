import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { trainingStorage, coordinatePreferences } from "../src/lib/storage.ts";
import { defaultConfig, strategies, validConfig } from "../src/lib/training/coordinate.ts";
import { startCoordinateRun, restoreCoordinateRun } from "../src/lib/training/coordinateRun.ts";
import { startNotationRun, notationDefaults } from "../src/lib/training/notation/trainer.ts";
import { reconstruct, selectionSnapshot } from "../src/lib/training/adaptive.ts";
import { levels } from "../src/lib/training/notation/moves.ts";
import { SQUARES } from "chess.js";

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

const epoch = Date.UTC(2026, 0, 1);
function clock() {
  let time = 0, id = 0;
  return { now: () => time, wall: () => epoch + time, advance: (n: number) => { time += n; },
    random: () => 0, id: () => "test-" + ++id };
}
async function until(done: () => boolean) {
  for (let i = 0; i < 500; i++) {
    if (done()) return;
    await new Promise(resolve => setTimeout(resolve, 3));
  }
  assert.fail("Timed out");
}
const fixed = { format: "fixed", questions: 4, customCount: true, orientation: "mixed" } as const;
const adaptive = { ...defaultConfig, strategy: "adaptive" } as const;

test("Standard bypasses history and a failed adaptive initialization creates no session", async () => {
  const store = { ...trainingStorage, readAttemptHistory: async () => { throw new Error("unavailable"); } };
  await assert.rejects(startCoordinateRun(adaptive, store, clock()), /unavailable/);
  assert.deepEqual(await store.activeSessions(), []);
  const run = await startCoordinateRun(defaultConfig, store, clock());
  run.resume();
  assert.ok(run.question);
  assert.equal(validConfig({ ...adaptive, strategy: "wrong" }), false);
  await coordinatePreferences.save(adaptive);
  assert.deepEqual(await coordinatePreferences.load(), adaptive);
});

for (const strategy of strategies) {
  test(strategy + " covers coordinates and both notation directions with one snapshot per adaptive run", async () => {
    let loads = 0;
    const store = { ...trainingStorage, async readAttemptHistory() {
      loads++;
      return trainingStorage.readAttemptHistory!();
    } };
    const c = clock();
    for (const mode of ["coordinate", "readExecute", "observeWrite"] as const) {
      const run = mode === "coordinate" ? await startCoordinateRun({ ...defaultConfig, ...fixed, strategy }, store, c)
        : await startNotationRun({ ...notationDefaults, ...fixed, strategy, direction: mode, difficulty: "mixed" }, store, c);
      run.resume();
      const difficulties = new Set();
      for (let i = 0; i < 4; i++) {
        const q = run.question!;
        c.advance(70);
        if ("target" in q && "target" in run.question!) {
          // Narrow the controller with its own question type.
          const coord = run as Awaited<ReturnType<typeof startCoordinateRun>>;
          coord.ready(q);
          c.advance(100);
          coord.answer(q, q.target);
        } else if ("san" in q) {
          const notation = run as Awaited<ReturnType<typeof startNotationRun>>;
          difficulties.add(q.difficulty);
          notation.ready(q);
          c.advance(100);
          notation.answer(q, mode === "readExecute" ? q : q.san);
        }
        run.prepare();
        c.advance(400);
        await until(() => { run.tick(); return run.phase === "active" || run.phase === "completed"; });
      }
      assert.equal(run.phase, "completed");
      if (mode !== "coordinate") assert.deepEqual(difficulties, new Set(levels));
      const answers = await store.sessionAttempts(run.id);
      assert.equal(answers.filter(a => a.orientation === "white").length, 2);
      assert.ok(answers.every(a => a.correct && a.responseMs === 100));
      if (strategy === "standard") {
        assert.ok(answers.every(a => !a.selection));
        assert.equal(run.adaptation, undefined);
      } else {
        assert.ok(answers.every(a => a.selection?.strategy === strategy));
        assert.equal(Object.values(run.adaptation!.distribution).reduce((a, b) => a + b), 4);
        if (mode === "coordinate") assert.equal(run.adaptation!.distribution.exploration, 4);
        else assert.ok(answers.every(a => a.selection!.targetSkill.startsWith("notation:direction:" + mode)));
      }
    }
    assert.equal(loads, strategy === "standard" ? 0 : 3);
  });
}

test("the tenth persisted miss activates weakness selection after the coordinate cooldown", async () => {
  const c = clock();
  const rows = Array.from({ length: 9 }, (_, i) => ({
    mode: "coordinate", target: "a8", selected: "h1", correct: false, sessionId: "old",
    orientation: "white", responseMs: 500, attemptedAt: new Date(epoch - 100 + i).toISOString(), id: "old" + i,
  }));
  const store = { ...trainingStorage, readAttemptHistory: async () => rows };
  const run = await startCoordinateRun(adaptive, store, c);
  run.resume();
  for (let i = 0; i < 5; i++) {
    const q = run.question!;
    run.ready(q);
    c.advance(50);
    run.answer(q, "h1");
    run.answer(q, q.target);
    c.advance(850);
    await until(() => { run.tick(); return run.phase === "active"; });
  }
  const saved = await store.sessionAttempts(run.id);
  assert.equal(saved.length, 5);
  assert.equal(saved[0].selection?.bucket, "exploration");
  assert.equal(saved[4].target, "a8");
  assert.equal(saved[4].selection?.bucket, "weakness");
});

test("write retry, committed checkpoint replay and timed expiration count a review once", async () => {
  const c = clock();
  const prior = { mode: "coordinate", target: "a8", selected: "a8", correct: true, sessionId: "old",
    orientation: "white", responseMs: 500, attemptedAt: new Date(epoch - 600000).toISOString(), id: "old" };
  let fail = true;
  const store = { ...trainingStorage, async readAttemptHistory() {
    c.advance(500);
    return [prior, ...await trainingStorage.readAttemptHistory!()];
  }, async recordAttempt(a: Parameters<typeof trainingStorage.recordAttempt>[0]) {
    await trainingStorage.recordAttempt(a);
    if (fail) { fail = false; throw new Error("lost acknowledgement"); }
  } };
  const run = await startCoordinateRun({ ...adaptive, format: "timed", seconds: 30 }, store, c);
  assert.equal(run.remaining(), 30000);
  run.resume();
  run.readyCurrent();
  c.advance(240);
  run.answer(run.question!, "a8");
  await until(() => run.phase === "error");
  run.retry();
  await until(() => run.phase === "active");
  const restored = (await restoreCoordinateRun((await store.getSession(run.id))!, store, c))!;
  assert.equal(restored.deadline, run.deadline);
  assert.equal(restored.remaining(), 29260);
  assert.equal(restored.summary.attempts, 1);
  c.advance(30000);
  restored.resume();
  await until(() => restored.phase === "completed");
  assert.equal(restored.adaptation?.correct, 1);
  assert.equal(restored.adaptation?.reviewed, 1);
  assert.equal(restored.adaptation?.distribution.review, 1);
  assert.equal((await store.sessionAttempts(run.id)).length, 1);
});

test("a failed write survives reload, pending ID and strategy intact", async () => {
  const c = clock();
  const run = await startCoordinateRun(adaptive, { ...trainingStorage,
    recordAttempt: async () => { throw new Error("offline"); } }, c);
  run.resume();
  run.readyCurrent();
  run.answer(run.question!, "a8");
  await until(() => run.phase === "error");
  const restored = (await restoreCoordinateRun((await trainingStorage.getSession(run.id))!, trainingStorage, c))!;
  restored.resume();
  await until(() => restored.phase === "active");
  restored.end();
  await until(() => restored.phase === "completed");
  const rows = await trainingStorage.sessionAttempts(run.id);
  assert.equal(rows[0].id, run.feedback?.id);
  assert.equal(rows[0].selection?.strategy, "adaptive");
  assert.equal(restored.adaptation?.skills.length, 1);
  assert.equal(restored.adaptation?.skills[0].after, 60);
});

test("same-level substitution counts only the real piece and categories", async () => {
  const c = clock();
  const rolls = [0, 0.99];
  c.random = () => rolls.shift() ?? 0;
  const run = await startNotationRun({ ...notationDefaults, strategy: "adaptive", format: "fixed",
    questions: 1, customCount: true }, trainingStorage, c);
  run.resume();
  const q = run.question!;
  assert.equal(q.difficulty, "beginner");
  run.ready(q);
  run.answer(q, q);
  c.advance(400);
  await until(() => { run.tick(); return run.phase === "completed"; });
  assert.equal(run.adaptation?.distribution.substitution, 1);
  assert.equal(run.adaptation?.distribution.exploration, 0);
  assert.match(run.adaptation!.explanations[0], /king requested/);
  assert.ok(run.adaptation?.skills.every(s => s.name !== "king"));
});

test("a large incremental snapshot matches full replay including review deadlines", () => {
  const rows = Array.from({ length: 1001 }, (_, i) => ({
    mode: "coordinate", target: SQUARES[i % 64], selected: SQUARES[i % 64], correct: true, responseMs: 500,
    id: String(i), sessionId: i === 1000 ? "new" : "past", orientation: "white",
    attemptedAt: new Date(epoch + 1000 * i).toISOString(),
  }));
  const state = reconstruct(rows.slice(0, 1000), "new");
  const updated = reconstruct(rows.slice(1000), "new", state);
  const rebuilt = reconstruct(rows, "new");
  assert.deepEqual(selectionSnapshot(updated, epoch + 1000000), selectionSnapshot(rebuilt, epoch + 1000000));
  assert.deepEqual(updated.changes, rebuilt.changes);
  assert.equal(state.mastery.overall.attempts, 1000);
});
