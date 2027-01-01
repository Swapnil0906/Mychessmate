import assert from "node:assert/strict";
import test from "node:test";
import { SQUARES, type Square } from "chess.js";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { trainingStorage, type CoordinateAttempt, type TrainingAttempt } from "../src/lib/storage.ts";
import { coordinateStats, heatBand, orderFor } from "../src/lib/training/coordinateStats.ts";
import { indexHistory, overview } from "../src/lib/training/overview.ts";

const date = (offset: number, ms = 0) => new Date(2026, 5, 10 + offset, 0, 0, 0, ms).toISOString();
function answer(i: number, target: Square = "e4", selected = target, responseMs = 1000,
  orientation: "white" | "black" = "white"): CoordinateAttempt {
  return { id: String(i), sessionId: "mixed", mode: "coordinate", orientation, attemptedAt: date(0, i),
    target, selected, correct: selected === target, responseMs };
}

test("64 distinct cells rotate by 180 degrees only for Black", () => {
  const white = orderFor("white");
  assert.equal(new Set(white).size, 64);
  assert.equal(white[0], "a8");
  assert.equal(white[63], "h1");
  assert.deepEqual(orderFor("combined"), white);
  assert.deepEqual(orderFor("black"), white.slice().reverse());
  const data = coordinateStats(white.map((target, i) => answer(i, target)));
  assert.equal(data.combined.practiced, 64);
  assert.equal(data.black.practiced, 0);
  assert.equal(Object.keys(data.black.squares).length, 64);
  assert.ok(Object.values(data.combined.files).every(f => f.attempts === 8));
  assert.ok(Object.values(data.combined.ranks).every(r => r.attempts === 8));
});

test("combined and per-view accuracy, means and exact medians use underlying samples", () => {
  const data = coordinateStats([answer(1, "e4", "e4", 0), answer(2, "e4", "e4", 500),
    answer(3, "e4", "e4", 4000, "black"), answer(4, "e4", "a1", 1, "black"), answer(5, "e4", "d4", 100, "black")]);
  const e4 = data.combined.squares.e4;
  assert.equal(e4.accuracy, 3 / 5);
  assert.equal(e4.averageCorrectMs, 1500);
  assert.equal(e4.medianCorrectMs, 500);
  assert.equal(data.white.squares.e4.medianCorrectMs, 250);
  assert.equal(data.black.squares.e4.accuracy, 1 / 3);
  assert.equal(data.black.squares.e4.averageCorrectMs, 4000);
});

test("files and ranks weight each answer and attribute errors to requested targets", () => {
  const { combined, black } = coordinateStats([answer(1), answer(2, "e4", "d5"), answer(3, "e4", "d5"),
    answer(4, "e2", "e2", 3000, "black"), answer(5, "a4", "a4", 500)]);
  assert.equal(combined.files.e.accuracy, 0.5);
  assert.equal(combined.files.e.averageCorrectMs, 2000);
  assert.equal(combined.ranks[4].accuracy, 0.5);
  assert.equal(combined.ranks[4].averageCorrectMs, 750);
  assert.equal(combined.files.d.attempts, 0);
  assert.equal(black.ranks[4].attempts, 0);
});

test("unpracticed, zero accuracy and missing speed are distinct from a slow correct response", () => {
  const { squares } = coordinateStats([answer(1, "e4", "d4"), answer(2, "e5", "e5", 3000)]).combined;
  assert.equal(heatBand(squares.d4, "accuracy"), "empty");
  assert.equal(heatBand(squares.e4, "accuracy"), 0);
  assert.equal(heatBand(squares.e4, "averageCorrectMs"), "missing");
  assert.equal(squares.e4.medianCorrectMs, null);
  assert.equal(heatBand(squares.e5, "averageCorrectMs"), 0);
  assert.equal(heatBand(squares.e5, "accuracy"), 3);
  assert.equal(heatBand(squares.e5, "attempts"), 0);
});

test("confusions are directional and recent samples are chronologically bounded", () => {
  const rows = Array.from({ length: 12 }, (_, i) => answer(i, "e4", i < 6 ? "d4" : "e4"));
  const data = coordinateStats([answer(16, "d4", "e4"), ...rows.reverse(), answer(1, "e4", "d4")]).combined;
  assert.deepEqual(data.missed, ["e4", "d4"]);
  assert.deepEqual(data.confusions, [
    { target: "e4", selected: "d4", count: 6 }, { target: "d4", selected: "e4", count: 1 },
  ]);
  assert.equal(data.squares.e4.lastAttemptAt, date(0, 11));
  assert.deepEqual(data.squares.e4.recent, [false, false, false, false, true, true, true, true, true, true]);
});

test("notation and invalid coordinate records cannot supply evidence", () => {
  const rows = [{ ...answer(0), mode: "notation" }, { ...answer(1), responseMs: NaN },
    { ...answer(2), correct: false }, { ...answer(3), target: "i9" }, { ...answer(4), attemptedAt: "bad" },
    answer(1)] as TrainingAttempt[];
  assert.equal(coordinateStats(rows).combined.overall.attempts, 1);
  const empty = coordinateStats([]).combined;
  assert.equal(empty.overall.accuracy, null);
  assert.ok(SQUARES.every(s => empty.squares[s].attempts === 0));
});

test("date boundary includes actual Mixed-session orientations even after abandonment", async () => {
  Object.assign(globalThis, { indexedDB: new IDBFactory(), IDBKeyRange });
  await trainingStorage.startSession({ id: "mixed", startedAt: date(-7), mode: "coordinate", orientation: "mixed" });
  await trainingStorage.recordAttempt({ ...answer(1), attemptedAt: date(-6, -1) });
  await trainingStorage.recordAttempt({ ...answer(2), attemptedAt: date(-6) });
  await trainingStorage.recordAttempt(answer(3, "e4", "d4", 11, "black"));
  await trainingStorage.abandonSession("mixed", date(0, 100));
  const index = indexHistory(await trainingStorage.statisticsSnapshot());
  const filtered = overview(index, 7, "coordinate", new Date(date(0, 1000)));
  const data = coordinateStats(filtered.sessions.flatMap(s => s.answers));
  assert.equal(data.white.overall.attempts, 1);
  assert.equal(data.black.overall.attempts, 1);
  assert.equal(data.black.overall.incorrect, 1);
  assert.equal(data.combined.overall.accuracy, 0.5);
});
