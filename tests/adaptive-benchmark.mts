// Run in isolation with node tests/adaptive-benchmark.mts. No storage or rendering.
import assert from "node:assert/strict";
import { SQUARES } from "chess.js";
import { reconstruct, selectionSnapshot } from "../src/lib/training/adaptive.ts";
import { curatedMoves } from "../src/lib/training/notation/fixtures.ts";
import { gradeNotation, gradeWriting, notationDefaults, type Prompt } from "../src/lib/training/notation/trainer.ts";
import { selectCoordinate, selectNotation } from "../src/lib/training/selection.ts";
import { defaultConfig } from "../src/lib/training/coordinate.ts";
import { currentSnapshot, projectMastery, progression } from "../src/lib/training/masteryProjection.ts";
import { candidates, catalog, diagnostics } from "../src/lib/training/masteryStats.ts";
import type { TrainingAttempt } from "../src/lib/storage.ts";

const templates = curatedMoves.map(move => {
  const q: Prompt = { ...move, id: "q", orientation: "white", source: "curated" };
  return [gradeNotation(q, q, 3200)!, gradeWriting(q, q.san, 4100)!, gradeWriting(q, "?", 6000)!];
});
const start = Date.UTC(2025, 0, 1);
const history = Array.from({ length: 50000 }, (_, i) => {
  const common = { id: String(i), sessionId: "history", attemptedAt: new Date(start + i * 5000).toISOString(),
    orientation: i % 2 ? "white" : "black" };
  const group = Math.floor(i / 6);
  if (i % 6 >= 4) return { ...templates[group % templates.length][i % 6 === 4 ? 0 : group % 5 ? 1 : 2], ...common };
  const target = SQUARES[(group * 4 + i % 6) % 64];
  const correct = i % 5 !== 0;
  return { ...common, mode: "coordinate", target, correct, responseMs: 800 + i % 500,
    selected: correct ? target : target === "a1" ? "a2" : "a1" };
});
for (const size of [1000, 12000, 50000]) {
  const rows = history.slice(0, size);
  const wall = start + size * 5000;
  const t = performance.now();
  if (process.argv.includes("--stats")) {
    const report = projectMastery({ rows: rows as TrainingAttempt[], now: wall });
    const replay = performance.now() - t;
    assert.equal(report.mastery.overall.attempts, size);
    const samples = Array.from({ length: 100 }, (_, i) => {
      const before = performance.now();
      const snap = currentSnapshot(report, wall + i);
      catalog(snap, "overall");
      diagnostics(snap, candidates("coordinate", "white", "beginner"));
      progression(report, "coordinate:square:e4", "all");
      return performance.now() - before;
    }).sort((a, b) => a - b);
    console.log(size, "projection ms", replay, "refresh median/p95 ms", samples[49], samples[94]);
    continue;
  }
  const state = reconstruct(rows, "current");
  const snapshot = selectionSnapshot(state, wall);
  console.log(size, "reconstruction ms", performance.now() - t);
  assert.equal(snapshot.mastery.overall.attempts, size);
  assert.equal(state.schedule.history.invalidRows, 0);
  if (size !== 50000) continue;
  let seed = 75;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const options = { strategy: "adaptive", snapshot } as const;
  const empty = { balance: 0, remaining: [] };
  const measure = (name: string, count: number, work: (i: number) => void) => {
    const times = Array.from({ length: count }, (_, i) => {
      const before = performance.now();
      work(i);
      return performance.now() - before;
    }).sort((a, b) => a - b);
    console.log(name, count, "mean / p95 ms", times.reduce((a, b) => a + b) / count, times[count * 0.95 - 1]);
  };
  measure("coordinate", 1000, () => selectCoordinate(empty, defaultConfig, options, random));
  measure("notation", 100, i => selectNotation(empty, { ...notationDefaults, difficulty: "mixed" }, options, random, String(i)));
  measure("append + snapshot", 40, i => {
    const row = { ...rows[i], attemptedAt: new Date(wall).toISOString(), id: "next", sessionId: "current" };
    selectionSnapshot(reconstruct([row], "current", state), wall);
  });
}
