import { SQUARES, type PieceSymbol, type Square } from "chess.js";
import type { BoardOrientation, FileLetter, Rank, TrainingAttempt } from "../storage.ts";
import { categories, levels, type Category, type Difficulty } from "./notation/moves.ts";

const orientations = ["white", "black"] as const;
const directions = ["readExecute", "observeWrite"] as const;
const pieces = ["p", "n", "b", "r", "q", "k"] as const;
type Direction = typeof directions[number];

export type SkillId =
  | "overall" | "coordinate" | "notation"
  | `coordinate:square:${Square}`
  | `coordinate:file:${FileLetter}`
  | `coordinate:rank:${Rank}`
  | `coordinate:orientation:${BoardOrientation}`
  | `coordinate:square:${Square}:orientation:${BoardOrientation}`
  | `notation:direction:${Direction}`
  | `notation:piece:${PieceSymbol}`
  | `notation:category:${Category}`
  | `notation:difficulty:${Difficulty}`
  | `notation:orientation:${BoardOrientation}`
  | `notation:direction:${Direction}:piece:${PieceSymbol}`
  | `notation:direction:${Direction}:category:${Category}`;

// Enumerate only supported dimensions, including those with no observations.
function catalog(): SkillId[] {
  const ids: SkillId[] = ["overall", "coordinate", "notation"];
  for (const side of orientations) {
    ids.push(`coordinate:orientation:${side}`, `notation:orientation:${side}`);
  }
  for (const square of SQUARES) {
    ids.push(`coordinate:square:${square}`);
    for (const side of orientations) ids.push(`coordinate:square:${square}:orientation:${side}`);
  }
  for (const file of ["a", "b", "c", "d", "e", "f", "g", "h"] as const) ids.push(`coordinate:file:${file}`);
  for (const rank of [1, 2, 3, 4, 5, 6, 7, 8] as const) ids.push(`coordinate:rank:${rank}`);
  for (const level of levels) ids.push(`notation:difficulty:${level}`);
  for (const piece of pieces) ids.push(`notation:piece:${piece}`);
  for (const tag of categories) ids.push(`notation:category:${tag}`);
  for (const direction of directions) {
    ids.push(`notation:direction:${direction}`);
    for (const piece of pieces) ids.push(`notation:direction:${direction}:piece:${piece}`);
    for (const tag of categories) ids.push(`notation:direction:${direction}:category:${tag}`);
  }
  return ids;
}

export const skillIds = Object.freeze(catalog());

/** Map one validated row to distinct skills. No historical labels are inferred. */
export function skillsFor(row: TrainingAttempt): SkillId[] {
  const { target, orientation } = row;
  if (row.mode === "coordinate") {
    return [
      "overall", "coordinate", `coordinate:orientation:${orientation}`,
      `coordinate:square:${target}`, `coordinate:file:${target[0] as FileLetter}`,
      `coordinate:rank:${Number(target[1]) as Rank}`,
      `coordinate:square:${target}:orientation:${orientation}`,
    ];
  }
  const ids: SkillId[] = ["overall", "notation", `notation:orientation:${orientation}`];
  const meta = "writing" in row ? row.writing : row.execution;
  if (meta) {
    const { direction, piece, difficulty } = meta;
    ids.push(`notation:direction:${direction}`, `notation:piece:${piece}`,
      `notation:difficulty:${difficulty}`, `notation:direction:${direction}:piece:${piece}`);
    for (const tag of new Set(meta.categories)) {
      ids.push(`notation:category:${tag}`, `notation:direction:${direction}:category:${tag}`);
    }
  }
  return ids;
}

export type Mistake =
  | { kind: "coordinate"; target: Square; selected: Square }
  | { kind: "played"; fenBefore: string; targetSan: string; played: string; direction: "readExecute" | null }
  | { kind: "written"; fenBefore: string; targetSan: string; submittedSan: string };

export function mistakeFor(row: TrainingAttempt): Mistake | null {
  if (row.correct) return null;
  if (row.mode === "coordinate") return { kind: "coordinate", target: row.target, selected: row.selected };
  const { fenBefore, targetSan } = row;
  if ("writing" in row) return { kind: "written", fenBefore, targetSan, submittedSan: row.writing.submittedSan };
  const { from, to, promotion } = row.played;
  return { kind: "played", fenBefore, targetSan, played: from + to + (promotion ?? ""),
    direction: row.execution?.direction ?? null };
}
