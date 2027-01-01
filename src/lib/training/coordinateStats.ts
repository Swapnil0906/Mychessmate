import { SQUARES, type Square } from "chess.js";
import type { BoardOrientation, CoordinateAttempt, TrainingAttempt } from "../storage.ts";
import { include, totals } from "./overview.ts";
import { median } from "./skillProfiles.ts";
import { checkedAttempt } from "./validation.ts";

export type Scope = "combined" | BoardOrientation;
export const files = [..."abcdefgh"];
export const ranks = [..."12345678"];
export const orderFor = (scope: Scope) => scope === "black" ? [...SQUARES].reverse() : [...SQUARES];

function squareStats() {
  return {
    ...totals(), medianCorrectMs: null as number | null, recent: [] as boolean[],
    confusions: new Map<Square, number>(),
  };
}

function group() {
  return {
    overall: totals(),
    squares: Object.fromEntries(SQUARES.map(s => [s, squareStats()])) as Record<Square, ReturnType<typeof squareStats>>,
    files: Object.fromEntries(files.map(f => [f, totals()])),
    ranks: Object.fromEntries(ranks.map(r => [r, totals()])),
    times: new Map<Square, number[]>(),
  };
}

function record(g: ReturnType<typeof group>, a: CoordinateAttempt) {
  const s = g.squares[a.target];
  include(g.overall, a);
  include(g.files[a.target[0]], a);
  include(g.ranks[a.target[1]], a);
  include(s, a);
  s.recent.push(a.correct);
  if (s.recent.length > 10) s.recent.shift();
  if (a.correct) {
    const values = g.times.get(a.target) ?? [];
    values.push(a.responseMs);
    g.times.set(a.target, values);
  } else {
    s.confusions.set(a.selected, (s.confusions.get(a.selected) ?? 0) + 1);
  }
}

function finish({ overall, squares, files, ranks, times }: ReturnType<typeof group>) {
  for (const [target, values] of times) squares[target].medianCorrectMs = median(values);
  const practiced = SQUARES.filter(s => squares[s].attempts > 0).length;
  const missed = SQUARES.filter(s => squares[s].incorrect > 0)
    .sort((a, b) => squares[b].incorrect - squares[a].incorrect || a.localeCompare(b));
  const confusions = missed.flatMap(target =>
    [...squares[target].confusions].map(([selected, count]) => ({ target, selected, count })))
    .sort((a, b) => b.count - a.count || a.target.localeCompare(b.target) || a.selected.localeCompare(b.selected));
  return { overall, squares, files, ranks, practiced, missed, confusions };
}

// The overview has already applied its date boundaries. Sessions can overlap,
// so order the actual answers globally before retaining recent outcomes.
export function coordinateStats(answers: Iterable<TrainingAttempt>) {
  const rows: CoordinateAttempt[] = [];
  const seen = new Set<string>();
  for (const answer of answers) {
    if (answer?.mode !== "coordinate" || seen.has(answer.id)) continue;
    try {
      checkedAttempt(answer);
    } catch {
      continue;
    }
    seen.add(answer.id);
    rows.push(answer);
  }
  rows.sort((a, b) => a.attemptedAt.localeCompare(b.attemptedAt) || a.id.localeCompare(b.id));
  const combined = group(), white = group(), black = group();
  for (const row of rows) {
    record(combined, row);
    record(row.orientation === "white" ? white : black, row);
  }
  return { combined: finish(combined), white: finish(white), black: finish(black) };
}

export type CoordinateStats = ReturnType<typeof coordinateStats>;

export const scales = {
  accuracy: { label: "Accuracy", breaks: [0.5, 0.75, 0.9], labels: ["<50%", "50–<75%", "75–<90%", "≥90%"] },
  averageCorrectMs: { label: "Average correct time", breaks: [1000, 2000, 3000],
    labels: ["<1 s", "1–<2 s", "2–<3 s", "≥3 s"] },
  attempts: { label: "Attempt count", breaks: [5, 10, 20], labels: ["1–4", "5–9", "10–19", "20+"] },
};
export type Metric = keyof typeof scales;

export function heatBand(s: ReturnType<typeof totals>, metric: Metric) {
  if (!s.attempts) return "empty";
  const value = s[metric];
  if (value === null) return "missing";
  const band = scales[metric].breaks.filter(t => value >= t).length;
  return metric === "averageCorrectMs" ? 3 - band : band;
}
