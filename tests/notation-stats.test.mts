import assert from "node:assert/strict";
import test from "node:test";
import { Chess } from "chess.js";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { trainingStorage, type NotationAnswer } from "../src/lib/storage.ts";
import { curatedMoves } from "../src/lib/training/notation/fixtures.ts";
import { categories, classifyMove, levels } from "../src/lib/training/notation/moves.ts";
import { gradeWriting, gradeNotation, type Prompt } from "../src/lib/training/notation/trainer.ts";
import { notationStats } from "../src/lib/training/notationStats.ts";
import { indexHistory, overview } from "../src/lib/training/overview.ts";

const date = (days: number, ms = 0) => new Date(2026, 5, 10 + days, 0, 0, 0, ms).toISOString();
const record = (i: number) => ({ id: String(i), sessionId: "mixed", attemptedAt: date(0, i) });
const question = (san: string): Prompt => ({
  ...curatedMoves.find(m => m.san === san)!, source: "curated", id: "q", orientation: "white",
});
function write(i: number, san = "e4", submitted = san, ms = 1000) {
  return { ...record(i), ...gradeWriting(question(san), submitted, ms)! };
}
function read(i: number, played = "e4", ms = 400) {
  return { ...record(i), ...gradeNotation(question("e4"), question(played), ms)! };
}

test("all recorded categories, pieces and levels appear without inflating totals", () => {
  const game = new Chess();
  game.move("a4"); game.move("e5");
  const answers = [...curatedMoves, classifyMove(game.move("Ra3"))].map((m, i) => ({
    ...record(i), ...gradeWriting({ ...question("e4"), ...m }, m.san, 100)!,
  }));
  const stats = notationStats(answers);
  assert.equal(stats.coverage, 13);
  assert.deepEqual(stats.categories.map(c => c.key), categories);
  assert.deepEqual(stats.levels.map(l => l.key), levels);
  assert.deepEqual(stats.pieces.map(p => p.key), ["k", "q", "r", "b", "n", "p"]);
  assert.ok([...stats.levels, ...stats.pieces].every(g => g.attempts > 0));
  for (const c of stats.categories) {
    assert.equal(c.correct, answers.filter(a => a.writing.categories.includes(c.key)).length);
  }
  assert.equal(stats.overall.attempts, answers.length);
});

test("weighted combined accuracy and correct timings use individual observations", () => {
  const answers = [write(1), write(2, "e4", "e4", 3000), write(3, "e4", "x", 1), read(4)];
  const stats = notationStats(answers);
  assert.equal(stats.overall.accuracy, 0.75);
  assert.equal(stats.overall.averageCorrectMs, 4400 / 3);
  assert.equal(stats.overall.medianCorrectMs, 1000);
  assert.equal(notationStats(answers, "observeWrite").overall.medianCorrectMs, 2000);
  assert.equal(notationStats(answers, "readExecute").overall.attempts, 1);
});

test("empty categories differ from zero accuracy with no correct time", () => {
  const stats = notationStats([write(1, "e4", "e2e4")]);
  const [quiet, capture] = stats.categories;
  assert.equal(quiet.accuracy, 0);
  assert.equal(quiet.averageCorrectMs, null);
  assert.equal(quiet.medianCorrectMs, null);
  assert.equal(capture.accuracy, null);
  assert.equal(notationStats([]).coverage, 0);
});

test("legacy answers contribute only to known dimensions", () => {
  const legacy = { ...read(1, "Nf3"), execution: undefined };
  const stats = notationStats([legacy]);
  assert.equal(stats.unknown, 1);
  assert.equal(stats.overall.mistakes[0].submitted, "g1f3");
  assert.equal(stats.orientations[0].incorrect, 1);
  assert.equal(stats.coverage, 0);
  assert.ok([...stats.levels, ...stats.pieces, ...stats.exercises].every(g => !g.attempts));
  assert.equal(notationStats([legacy], "readExecute").overall.attempts, 0);
});

test("mistakes retain actual moves and group equivalent SAN without regrading", () => {
  const stats = notationStats([read(1, "Nf3"), write(2, "e4", " 0-0 "), write(3, "e4", "O-O")]);
  const [written, executed] = stats.overall.mistakes;
  assert.equal(written.submitted, " 0-0 ");
  assert.equal(written.count, 2);
  assert.equal(executed.submitted, "Nf3 (g1f3)");
  assert.equal(executed.expected, "e4 (e2e4)");
  assert.deepEqual(stats.categories[0].mistakes, stats.overall.mistakes);
});

test("recent results use the latest ten attempts across unordered sessions", () => {
  const answers: NotationAnswer[] = Array.from({ length: 10 }, (_, i) => write(i + 1));
  answers.push(write(0, "e4", "wrong"));
  const stats = notationStats(answers);
  assert.equal(stats.overall.recentCorrect, 10);
  assert.equal(stats.categories[0].recentCount, 10);
});

test("abandoned Mixed session uses actual difficulty, orientation and local date boundary", async () => {
  Object.assign(globalThis, { indexedDB: new IDBFactory(), IDBKeyRange });
  await trainingStorage.startSession({ id: "mixed", startedAt: date(-7), mode: "notation", orientation: "mixed",
    practice: { format: "free", strategy: "standard", difficulty: "mixed", direction: "observeWrite" } });
  await trainingStorage.recordAttempt({ ...write(1), attemptedAt: date(-6, -1) });
  await trainingStorage.recordAttempt({ ...write(2, "e5"), attemptedAt: date(-6) });
  await trainingStorage.recordAttempt({ ...write(3, "axb8=R+"), orientation: "black" });
  await trainingStorage.abandonSession("mixed", date(0, 100));
  const data = overview(indexHistory(await trainingStorage.statisticsSnapshot()), 7, "all", new Date(date(0, 101)));
  const answers = data.sessions.flatMap(s => s.answers);
  assert.deepEqual(notationStats(answers).levels.map(l => l.attempts), [1, 0, 0, 1]);
  assert.equal(notationStats(answers, "combined", "white").levels[0].correct, 1);
  assert.equal(notationStats(answers, "observeWrite", "black").levels[3].correct, 1);
});
