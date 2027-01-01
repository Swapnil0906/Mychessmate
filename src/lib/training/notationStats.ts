import { KING, QUEEN, ROOK, BISHOP, KNIGHT, PAWN } from "chess.js";
import type { BoardOrientation, NotationAnswer, TrainingAttempt } from "../storage.ts";
import { normalizeSan } from "./notation/evaluation.ts";
import { categories, levels } from "./notation/moves.ts";
import { exerciseOf, include, totals } from "./overview.ts";
import { median } from "./skillProfiles.ts";

export const pieces = [KING, QUEEN, ROOK, BISHOP, KNIGHT, PAWN] as const;
export const directions = ["readExecute", "observeWrite"] as const;
export type DirectionScope = "combined" | typeof directions[number];
export type ViewScope = "combined" | BoardOrientation;

function group() {
  return { ...totals(), times: [] as number[] };
}
type Group = ReturnType<typeof group>;
function add(g: Group, a: NotationAnswer) {
  include(g, a);
  if (a.correct) g.times.push(a.responseMs);
}
function summarize({ times, ...counts }: Group) {
  return { ...counts, medianCorrectMs: median(times) };
}
export type Performance = ReturnType<typeof summarize>;

type Mistake = { exercise: ReturnType<typeof exerciseOf>; expected: string; submitted: string; count: number };
function inspection() {
  return { ...group(), recent: [] as NotationAnswer[], errors: new Map<string, Mistake>() };
}

function observe(g: ReturnType<typeof inspection>, a: NotationAnswer) {
  add(g, a);
  // Session order can differ from answer order. Keep only the newest ten.
  const recent = g.recent;
  const index = recent.findIndex(b => b.attemptedAt < a.attemptedAt ||
    (b.attemptedAt === a.attemptedAt && b.id < a.id));
  recent.splice(index < 0 ? recent.length : index, 0, a);
  if (recent.length > 10) recent.pop();
  if (a.correct) return;
  const exercise = exerciseOf(a);
  const expected = a.execution ? a.targetSan + " (" + a.execution.expectedUci + ")" : a.targetSan;
  let submitted: string;
  if ("writing" in a) submitted = a.writing.submittedSan;
  else {
    const move = a.played.from + a.played.to + (a.played.promotion ?? "");
    submitted = a.execution ? a.execution.actualSan + " (" + move + ")" : move;
  }
  const key = JSON.stringify([exercise, expected, "writing" in a ? normalizeSan(submitted) : submitted]);
  const mistake = g.errors.get(key);
  if (mistake) mistake.count++;
  else g.errors.set(key, { exercise, expected, submitted, count: 1 });
}

function inspect({ recent, errors, ...g }: ReturnType<typeof inspection>) {
  return {
    ...summarize(g), recentCount: recent.length, recentCorrect: recent.filter(a => a.correct).length,
    mistakes: [...errors.values()].sort((a, b) => b.count - a.count).slice(0, 5),
  };
}

// Input is the validated, ID-deduplicated, date-filtered overview snapshot.
export function notationStats(answers: Iterable<TrainingAttempt>, direction: DirectionScope = "combined",
  orientation: ViewScope = "combined") {
  const overall = inspection();
  const byExercise = { readExecute: group(), observeWrite: group() };
  const byOrientation = { white: group(), black: group() };
  const byCategory = new Map(categories.map(key => [key, inspection()]));
  const byPiece = new Map(pieces.map(key => [key, group()]));
  const byLevel = new Map(levels.map(key => [key, group()]));
  let unknown = 0;
  for (const a of answers) {
    if (a.mode !== "notation") continue;
    const meta = "writing" in a ? a.writing : a.execution;
    const matchDirection = direction === "combined" || direction === meta?.direction;
    const matchView = orientation === "combined" || orientation === a.orientation;
    if (matchView && meta) add(byExercise[meta.direction], a);
    if (matchDirection) add(byOrientation[a.orientation], a);
    if (!matchDirection || !matchView) continue;
    observe(overall, a);
    if (!meta) { unknown++; continue; }
    add(byPiece.get(meta.piece)!, a);
    add(byLevel.get(meta.difficulty)!, a);
    for (const tag of new Set(meta.categories)) observe(byCategory.get(tag)!, a);
  }
  return {
    overall: inspect(overall), unknown,
    coverage: [...byCategory.values()].filter(g => g.attempts).length,
    exercises: directions.map(key => ({ key, ...summarize(byExercise[key]) })),
    orientations: (["white", "black"] as const).map(key => ({ key, ...summarize(byOrientation[key]) })),
    categories: [...byCategory].map(([key, g]) => ({ key, ...inspect(g) })),
    pieces: [...byPiece].map(([key, g]) => ({ key, ...summarize(g) })),
    levels: [...byLevel].map(([key, g]) => ({ key, ...summarize(g) })),
  };
}
