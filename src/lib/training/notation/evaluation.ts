import { Chess } from "chess.js";
import type { ClassifiedMove, MoveIdentity } from "./moves.ts";

export type ExecutionResult = "correct" | "incorrectLegal" | "illegal" | "incorrectPromotion";

export function evaluateExecution(expected: ClassifiedMove, played: MoveIdentity): ExecutionResult {
  const game = new Chess(expected.fenBefore);
  const legal = game.moves({ square: played.from, verbose: true }).some(move =>
    move.from === played.from && move.to === played.to && move.promotion === played.promotion);
  if (!legal) return "illegal";
  if (played.from !== expected.from || played.to !== expected.to) return "incorrectLegal";
  return played.promotion === expected.promotion ? "correct" : "incorrectPromotion";
}

export function normalizeSan(input: string): string {
  const trimmed = input.trim();
  return /^0-0(-0)?[+#]?$/.test(trimmed) ? trimmed.replaceAll("0", "O") : trimmed;
}

// chess.js accepts some optional decorations and omitted suffixes when parsing.
// Writing practice instead compares the answer against its canonical output.
export function evaluateSan(expected: ClassifiedMove, input: string): boolean {
  return normalizeSan(input) === expected.san;
}
