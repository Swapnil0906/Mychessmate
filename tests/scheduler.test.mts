import assert from "node:assert/strict";
import test from "node:test";
import { collectReviews, reviewIntervalMs, reviewSchedules, schedulerV1 } from "../src/lib/training/scheduler.ts";
import { curatedMoves } from "../src/lib/training/notation/fixtures.ts";
import { gradeNotation, type Prompt } from "../src/lib/training/notation/trainer.ts";

const minute = 60_000;
const day = 1440 * minute;
const at = (minutes: number, ms = 0) => new Date(Date.UTC(2026, 0, 1) + minutes * minute + ms).toISOString();
function answer(minutes: number, correct = true, id = String(minutes)) {
  return {
    id, attemptedAt: at(minutes), sessionId: "practice", mode: "coordinate",
    target: "a2", selected: correct ? "a2" : "c3", correct, responseMs: 800, orientation: "black",
  };
}
const schedule = (rows: unknown[], minutes: number) =>
  reviewSchedules(collectReviews(rows), at(minutes))["coordinate:square:a2"];

test("unexplored skills have no appointment or overdue debt", () => {
  const all = reviewSchedules(collectReviews([]), at(10000));
  assert.equal(Object.keys(all).length, 278);
  assert.deepEqual(all.coordinate, {
    id: "coordinate", modelVersion: "1.0.0", lastAttemptAt: null, lastScheduledReviewAt: null,
    successfulReviewStreak: 0, intervalMs: 0, nextReviewAt: null, status: "unexplored",
    overdueMs: 0, limitations: [],
  });
});

test("base intervals and mistake clamps cover every classification", () => {
  const levels = ["Unexplored", "Learning", "Weak", "Developing", "Proficient", "Strong", "Mastered"] as const;
  assert.deepEqual(levels.map(level => reviewIntervalMs(level, true, 0) / minute),
    [0, 10, 30, 360, 1440, 4320, 10080]);
  assert.deepEqual(levels.map(level => reviewIntervalMs(level, false, 4) / minute),
    [0, 10, 10, 90, 360, 1080, 1440]);
  assert.equal(reviewIntervalMs("Mastered", true, 3), 7 * day * 1.5 ** 3);
  assert.equal(reviewIntervalMs("Mastered", true, 4), 30 * day);
  assert.equal(reviewIntervalMs("Learning", true, 10000), 30 * day);
  assert.throws(() => reviewIntervalMs("Learning", true, -1), RangeError);
});

test("deadline is due at equality and overdue one millisecond later without changing state", () => {
  const state = collectReviews([answer(0)]);
  const view = (delta: number) => reviewSchedules(state, at(10, delta)).coordinate;
  assert.equal(view(-1).status, "upcoming");
  assert.equal(view(0).status, "due");
  assert.equal(view(0).overdueMs, 0);
  assert.deepEqual(view(1), { ...view(0), status: "overdue", overdueMs: 1 });
  assert.equal(view(day).overdueMs, day);
  assert.equal(view(0).successfulReviewStreak, 0);
});

test("only scheduled hits grow the streak, late reviews anchor at actual practice", () => {
  const early = schedule([answer(0), answer(9)], 9);
  assert.equal(early.nextReviewAt, at(10));
  assert.equal(early.lastScheduledReviewAt, null);
  assert.equal(early.successfulReviewStreak, 0);
  const rows = [answer(0), answer(10), answer(12)];
  const mid = schedule(rows, 12);
  assert.equal(mid.lastScheduledReviewAt, at(10));
  assert.equal(mid.lastAttemptAt, at(12));
  assert.equal(mid.intervalMs, 15 * minute);
  assert.equal(mid.nextReviewAt, at(25));
  const late = schedule([...rows, answer(30)], 30);
  assert.equal(late.lastScheduledReviewAt, at(30));
  assert.equal(late.successfulReviewStreak, 2);
  assert.equal(late.nextReviewAt, at(52.5));
});

test("early mistakes reset streaks and shorten but never postpone appointments", () => {
  const rows = [answer(0), answer(10), answer(25), answer(26, false)];
  const shortened = schedule(rows, 26);
  assert.equal(shortened.nextReviewAt, at(36));
  assert.equal(shortened.intervalMs, 10 * minute);
  assert.equal(shortened.lastScheduledReviewAt, at(25));
  assert.equal(shortened.successfulReviewStreak, 0);
  const kept = schedule([answer(0), answer(10), answer(24, false)], 24);
  assert.equal(kept.nextReviewAt, at(25));
  assert.equal(kept.successfulReviewStreak, 0);
  const missed = schedule([...rows, answer(36, false)], 36);
  assert.equal(missed.lastScheduledReviewAt, at(36));
  assert.equal(missed.nextReviewAt, at(126));
  assert.equal(missed.successfulReviewStreak, 0);
});

test("post-answer mastery determines each interval without looking ahead", () => {
  // Four Learning hits. The fifth reaches Proficient exactly at the prior deadline.
  const rows = [0, 10, 25, 47.5, 81.25].map(t => answer(t));
  const fifth = schedule(rows, 81.25);
  assert.equal(fifth.successfulReviewStreak, 4);
  assert.equal(fifth.intervalMs, day * 1.5 ** 4);
  const later = schedule([...rows, ...Array.from({ length: 110 }, (_, i) => answer(82 + i))], 200);
  assert.equal(later.nextReviewAt, fifth.nextReviewAt);
  assert.equal(later.successfulReviewStreak, 4);
  assert.ok(later.limitations.includes("bounded-history"));
});

test("incremental replay agrees with sorted full history beyond the mastery window", () => {
  const rows = Array.from({ length: 160 }, (_, i) => answer(i * 31 * 1440));
  const first = collectReviews(rows.slice(0, 105));
  const before = reviewSchedules(first, at(105 * 31 * 1440));
  const updated = collectReviews(rows.slice(105), first);
  assert.deepEqual(reviewSchedules(first, at(105 * 31 * 1440)), before);
  const now = at(160 * 31 * 1440);
  const report = reviewSchedules(updated, now);
  assert.deepEqual(report, reviewSchedules(collectReviews(rows.slice().reverse()), now));
  assert.equal(report.coordinate.successfulReviewStreak, 159);
  assert.equal(report.coordinate.intervalMs, 30 * day);
  assert.equal(report["coordinate:orientation:white"].status, "unexplored");
});

test("duplicates, invalid timestamps and late batches cannot rewrite schedules", () => {
  const row = answer(0);
  const first = collectReviews([{ ...row, attemptedAt: "bad" }, row, row, answer(10)]);
  const next = collectReviews([row], first);
  assert.equal(next.history.invalidRows, 1);
  assert.equal(next.history.duplicateRows, 2);
  assert.equal(reviewSchedules(next, at(10)).overall.successfulReviewStreak, 1);
  assert.throws(() => collectReviews([answer(5)], next), /Out-of-order/);
  assert.throws(() => reviewSchedules(next, at(9)), RangeError);
  assert.throws(() => reviewSchedules(next, "invalid"), TypeError);
  assert.equal(reviewSchedules(next, at(10)).overall.nextReviewAt, at(25));
});

test("same-time answers follow ID order and legacy notation schedules only known skills", () => {
  const tied = [answer(0), answer(10, false, "b"), answer(10, true, "a")];
  assert.deepEqual(schedule(tied, 10), schedule(tied.slice().reverse(), 10));
  assert.equal(schedule(tied, 10).successfulReviewStreak, 0);
  const q: Prompt = { ...curatedMoves[0], id: "q", source: "curated", orientation: "black" };
  const state = collectReviews([{ ...gradeNotation(q, q, 3000)!, execution: undefined,
    id: "legacy", sessionId: "old", attemptedAt: at(0) }]);
  const all = reviewSchedules(state, at(0));
  assert.equal(state.history.legacyNotationRows, 1);
  assert.deepEqual(all.notation.limitations, ["unknown-exercise"]);
  assert.equal(all.notation.nextReviewAt, at(10));
  assert.equal(all["notation:direction:readExecute"].status, "unexplored");
  assert.equal(all.notation.modelVersion, schedulerV1.version);
});
