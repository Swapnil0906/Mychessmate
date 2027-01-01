import assert from "node:assert/strict";
import test from "node:test";
import type { CoordinateAttempt, TrainingSession } from "../src/lib/storage.ts";
import { loadProjection } from "../src/lib/training/adaptiveClient.ts";
import { reconstruct, selectionSnapshot } from "../src/lib/training/adaptive.ts";
import { currentSnapshot, progression, projectMastery } from "../src/lib/training/masteryProjection.ts";
import { candidates, catalog, compareStrategies, diagnostics, squareSkill, tracked } from "../src/lib/training/masteryStats.ts";
import { indexHistory, overview } from "../src/lib/training/overview.ts";
import { selectionV1 } from "../src/lib/training/selection.ts";
import { emptySummary } from "../src/lib/training/statistics.ts";

const now = new Date(2026, 10, 10, 13).getTime();
const day = 86400000;
const iso = (t: number) => new Date(t).toISOString();
const id = squareSkill("e4", "white");
function answer(i: number, correct = false, at = now - 10000 + i): CoordinateAttempt {
  return { id: String(i), sessionId: "s", mode: "coordinate", attemptedAt: iso(at),
    correct, responseMs: 1000, target: "e4", selected: correct ? "e4" : "d4", orientation: "white" };
}
const misses = Array.from({length: 10}, (_, i) => answer(i));

test("catalog excludes three totals and preserves every unexplored profile", () => {
  const report = projectMastery({ rows: [], now });
  const snapshot = currentSnapshot(report, now);
  assert.equal(Object.keys(snapshot.mastery).length, 278);
  assert.equal(new Set(tracked).size, 275);
  assert.equal(catalog(snapshot, "overall").counts.Unexplored, 275);
  assert.equal(catalog(snapshot, "coordinate").ids.length, 210);
  assert.equal(catalog(snapshot, "notation").ids.length, 65);
  assert.equal(snapshot.mastery[id].mastery, null);
  assert.equal(snapshot.mastery[id].confidence, 0);
});

test("engine classification and confidence differ from selectable weakness eligibility", () => {
  for (const n of [1, 5, 10]) {
    const rows = misses.slice(0, n);
    const snap = currentSnapshot(projectMastery({ rows, now }), now);
    assert.deepEqual(snap.mastery[id], selectionSnapshot(reconstruct(rows, "s"), now).mastery[id]);
    const data = catalog(snap, "overall");
    assert.equal(data.counts.Weak, n < 5 ? 0 : 5);
    assert.equal(data.targets.size, n === 10 ? 1 : 0);
    assert.equal(data.targets.has(id), n === 10);
  }
});

test("combined square is its own assessment and Black uses actual orientation", () => {
  const report = projectMastery({ now, rows: [...misses, { ...answer(11, true), orientation: "black" }] });
  const m = report.mastery;
  assert.equal(m[squareSkill("e4", "combined")].attempts, 11);
  assert.equal(m[id].attempts, 10);
  assert.equal(m[squareSkill("e4", "black")].attempts, 1);
  assert.equal(m[squareSkill("e4", "combined")].rawAccuracy, 1 / 11);
});

test("clock refresh respects due millisecond and review precedence without mastery decay", () => {
  const report = projectMastery({ now, rows: misses });
  const deadline = report.schedule.reviews.get(id)!.nextReviewMs;
  for (const [i, status] of ["upcoming", "due", "overdue"].entries()) {
    const s = currentSnapshot(report, deadline + i - 1);
    assert.equal(s.schedules[id].status, status);
    assert.equal(s.mastery, report.mastery);
    assert.equal(catalog(s, "overall").targets.has(id), i === 0);
  }
});

test("sampled progression equals historical prefixes without lookahead or date truncation", () => {
  const rows = Array.from({ length: 90 }, (_, i) => answer(i, i > 65, now - (89 - i) * day));
  const report = projectMastery({ now, rows: rows.slice().reverse() });
  for (const period of [7, 30, "all"] as const) {
    const points = progression(report, id, period);
    assert.equal(points.length, period === 7 ? 7 : 30);
    for (const p of [points[0], points.at(-1)!]) {
      const prior = reconstruct(rows.slice(0, p.attempts), "s").mastery[id];
      assert.equal(p.mastery, prior.mastery);
      assert.equal(p.rawAccuracy, prior.rawAccuracy);
    }
    assert.equal(report.mastery[id].attempts, 90);
  }
  // Correct reviews lengthen the interval, so some daily hits are early practice.
  assert.equal(report.reviewsByAnswer.size, reconstruct(rows, "s").changes.get(id)!.reviews);
  assert.ok(report.reviewsByAnswer.size < 89);
});

test("cold start redistributes only to exploration and configuration restricts notation targets", () => {
  const s = currentSnapshot(projectMastery({ now, rows: [] }), now);
  const ids = candidates("observeWrite", "black", "beginner");
  assert.ok(ids.every(k => k.includes("observeWrite")));
  assert.equal(ids.length, 7);
  assert.equal(candidates("readExecute", "white", "master").length, 19);
  const d = diagnostics(s, ids);
  assert.deepEqual(d.available, ["exploration"]);
  assert.ok(d.weights.every(w => w.effective.exploration === 100 && !w.effective.review));
});

test("established weakness, overdue, exploration and maintenance give distinct strategy distributions", () => {
  const rows = [...misses, ...misses.map((_, i) => ({ ...answer(20 + i, true), target: "a1", selected: "a1" } as const)),
    { ...answer(31, false, now - day), target: "c3" } as const];
  const s = currentSnapshot(projectMastery({ rows, now }), now);
  const d = diagnostics(s, candidates("coordinate", "white", "advanced"));
  assert.deepEqual(d.groups, { weakness: 1, review: 1, exploration: 61, maintenance: 1 });
  assert.deepEqual(d.weights.map(w => w.effective), Object.values(selectionV1.probabilities));
  assert.equal(diagnostics(s, candidates("coordinate", "black", "master")).unexplored, 64);
});

test("history groups recorded reasons, substitutions and actual skill reviews separately from unknowns", () => {
  const session: TrainingSession = { ...emptySummary(), id: "s", startedAt: iso(now - day),
    orientation: "white", status: "active", endedAt: null, mode: "coordinate" };
  const attempts = [answer(0, false, now - day), answer(1, true), answer(2)];
  attempts[1].selection = { strategy: "adaptive", bucket: "review", targetSkill: id, version: "1" };
  attempts[2].selection = { strategy: "adaptive", bucket: "weakness", targetSkill: squareSkill("a1","white"), version: "1" };
  const report = projectMastery({ rows: attempts, now });
  const data = overview(indexHistory({ sessions: [session], attempts }), 7, "all", new Date(now));
  const history = compareStrategies(data.sessions, report.reviewsByAnswer, "coordinate");
  const g = history.groups.get("adaptive")!;
  assert.equal(g.attempts, 2);
  assert.equal(g.distribution.weakness, 1);
  assert.equal(g.distribution.review, 1);
  assert.equal(g.substitutions, 1);
  assert.equal(g.successful, 1);
  assert.equal(history.groups.get("standard")!.attempts, 0);
  assert.equal(history.groups.get("unknown")!.unknown, 1);
  assert.equal(compareStrategies(data.sessions, report.reviewsByAnswer, "observeWrite").details.length, 0);
});

test("cancelled projection ignores late worker replies and releases workers on failure and retry", async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "Worker");
  let terminated = 0;
  const events: Fake[] = [];
  class Fake {
    onmessage!: (message: { data: unknown }) => void;
    postMessage() { events.push(this); }
    terminate() { terminated++; }
  }
  Object.assign(globalThis, { Worker: Fake });
  try {
    const request = { rows: [], now };
    const controller = new AbortController();
    const pending = loadProjection(request, controller.signal);
    controller.abort();
    events[0].onmessage({ data: {} });
    await assert.rejects(pending, { name: "AbortError" });
    const failure = loadProjection(request, new AbortController().signal);
    events[1].onmessage({ data: null });
    await assert.rejects(failure, /reconstruct/);
    const retry = loadProjection(request, new AbortController().signal);
    events[2].onmessage({ data: projectMastery(request) });
    assert.equal((await retry).profiles[id].practiced, false);
    assert.equal(terminated, 3);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "Worker", descriptor);
    else Reflect.deleteProperty(globalThis, "Worker");
  }
});
