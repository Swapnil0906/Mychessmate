import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { trainingStorage, type TrainingStorage } from "../src/lib/storage.ts";
import { checkedAttempt } from "../src/lib/training/validation.ts";
import { curatedMoves } from "../src/lib/training/notation/fixtures.ts";
import {
  gradeWriting, notationDefaults, notationPreferences, notationRecovery, restoreNotationRun,
  startNotationRun, validNotation, type NotationConfig,
} from "../src/lib/training/notation/trainer.ts";
import { demonstrationMs, editSan, keyRows, sanLimit, writingHint } from "../src/lib/training/notation/writing.ts";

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

const writing = { ...notationDefaults, direction: "observeWrite", keyboard: true } as const;
async function start(options: Partial<NotationConfig> = {}, store: TrainingStorage = trainingStorage) {
  let ms = 0, serial = 0;
  const clock = { now: () => ms, wall: () => 1700000000000 + ms, random: () => 0, id: () => String(++serial) };
  const run = await startNotationRun({ ...writing, ...options }, store, clock);
  run.resume();
  run.readyCurrent();
  return { run, clock, advance: (elapsed: number) => { ms += elapsed; } };
}

async function until(done: () => boolean) {
  for (let i = 0; i < 300; i++) {
    if (done()) return;
    await new Promise(resolve => setTimeout(resolve, 3));
  }
  assert.fail("Missing transition");
}

test("older settings default to execution and direction-specific toggles persist", async () => {
  assert.ok(validNotation(notationDefaults));
  assert.ok(!validNotation({ ...writing, direction: "future" }));
  assert.ok(!validNotation({ ...writing, keyboard: "true" }));
  await notationPreferences.save(writing);
  assert.deepEqual(await notationPreferences.load(), writing);
});

test("the keyboard supports every fixture, insertion, replacement, deletion and clear", () => {
  const keys = keyRows.flat();
  for (const move of curatedMoves) {
    const tokens = move.san.startsWith("O") ? [move.san] : [...move.san];
    let value = "";
    for (const key of tokens) {
      assert.ok(keys.includes(key));
      value = editSan(value, key, value.length, value.length).text;
    }
    assert.equal(value, move.san);
  }
  assert.deepEqual(editSan("Qf7#", "x", 1, 1), { text: "Qxf7#", caret: 2 });
  assert.deepEqual(editSan("O-O", "O-O-O", 0, 3), { text: "O-O-O", caret: 5 });
  assert.deepEqual(editSan("a8=N", "Backspace", 2, 4), { text: "a8", caret: 2 });
  assert.deepEqual(editSan("ab", "Backspace", 1, 1), { text: "b", caret: 0 });
  assert.deepEqual(editSan("ab", "Backspace", 0, 0), { text: "ab", caret: 0 });
  assert.equal(editSan("axb8=Q+", "Clear", 2, 4).text, "");
  assert.equal(editSan("a".repeat(sanLimit), "K", 0, 0).text.length, sanLimit);
});

test("strict writing grading preserves raw input and diagnoses notation mistakes", () => {
  for (const [san, submitted, hint] of [
    ["O-O", " 0-0 ", "Correct"], ["O-O-O", "0-0-0", "Correct"], ["Nf3", "g1f3", "coordinates"],
    ["Nf3", "nf3", "uppercase"], ["Nf3", "Nf4", "destination"], ["exd5", "ed5", "capture"],
    ["Nb3d2", "Nd2", "full starting"], ["N1d2", "Nd2", "rank"], ["Nbd2", "Nd2", "file"],
    ["a8=N", "a8=Q", "promotion"], ["Qxf7#", "Qxf7+", "checkmate"], ["Bb5+", "Bb5", "check"],
  ]) {
    const move = curatedMoves.find(m => m.san === san)!;
    const q = { ...move, id: san, orientation: "black", source: "curated" } as const;
    const answer = gradeWriting(q, submitted, 12.5)!;
    assert.equal(answer.correct, hint === "Correct");
    assert.equal(answer.writing.submittedSan, submitted);
    assert.ok(writingHint(q, submitted).includes(hint));
    assert.equal(gradeWriting(q, " \t ", 1), null);
  }
});

test("initial presentation locks answers, replay and blank input never reset response timing", async () => {
  const { run, advance } = await start();
  const q = run.question!;
  run.answer(q, q.san);
  assert.equal(run.summary.attempts, 0);
  advance(demonstrationMs);
  run.ready(q);
  run.answer(q, "   ");
  run.answer(q, q);
  advance(150);
  run.ready(q);
  advance(demonstrationMs);
  run.answer(q, q.san);
  run.answer(q, "wrong");
  assert.equal(run.feedback?.responseMs, 150 + demonstrationMs);
  assert.equal(run.summary.correct, 1);
  advance(400);
  await until(() => { run.tick(); return run.phase === "inspect"; });
  run.advance();
  run.answer(run.question!, "late");
  assert.equal(run.summary.attempts, 1);
  run.end();
  await until(() => run.phase === "completed");
});

test("deadline wins during replay even before a timer callback", async () => {
  const { run, advance } = await start({ format: "timed", customTime: true, seconds: 10 });
  advance(demonstrationMs);
  run.ready(run.question!);
  advance(10000 - demonstrationMs);
  run.answer(run.question!, run.question!.san);
  await until(() => run.phase === "completed");
  assert.equal(run.results!.attempts, 0);
});

test("failed written answer survives refresh, completes a fixed run once and validates against SAN", async () => {
  const { run, advance, clock } = await start({ format: "fixed", customCount: true, questions: 1 }, {
    ...trainingStorage, async recordAttempt() { throw new Error("offline write failure"); },
  });
  advance(demonstrationMs);
  run.ready(run.question!);
  advance(324);
  run.answer(run.question!, "  b8c6 ");
  await until(() => run.phase === "error");
  const pending = (await notationRecovery.load(run.id))!.pending!;
  assert.ok("writing" in pending);
  assert.equal(pending.writing.submittedSan, "  b8c6 ");
  assert.equal(pending.writing.direction, "observeWrite");
  assert.equal(pending.responseMs, 324);
  assert.equal(pending.correct, false);
  assert.throws(() => checkedAttempt({ ...pending, correct: true }));
  assert.throws(() => checkedAttempt({ ...pending, writing: { ...pending.writing, submittedSan: " " } }));
  assert.throws(() => checkedAttempt({ ...pending, writing: { ...pending.writing, categories: [] } }));
  const session = (await trainingStorage.getSession(run.id))!;
  const restored = (await restoreNotationRun(session, trainingStorage, clock))!;
  restored.resume();
  await until(() => restored.phase === "completed");
  assert.deepEqual(await trainingStorage.sessionAttempts(run.id), [pending]);
  assert.equal(restored.results?.byCategory.get("quiet")?.incorrect, 1);
  assert.equal(await notationRecovery.current(), null);
});

test("timed recovery retains direction and deadline and requires a fresh demonstration", async () => {
  const { run, advance, clock } = await start({ format: "timed" });
  run.pause();
  advance(12000);
  const restored = (await restoreNotationRun((await trainingStorage.getSession(run.id))!, trainingStorage, clock))!;
  restored.resume();
  restored.readyCurrent();
  assert.equal(restored.config.direction, "observeWrite");
  assert.equal(restored.remaining(), 18000);
  restored.answer(restored.question!, "Nc6");
  assert.equal(restored.summary.attempts, 0);
  advance(18000);
  restored.tick();
  await until(() => restored.phase === "completed");
});
