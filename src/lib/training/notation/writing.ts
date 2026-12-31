import { normalizeSan } from "./evaluation.ts";
import type { ClassifiedMove } from "./moves.ts";

export const demonstrationMs = 850;
export const sanLimit = 64;
export const keyRows = [
  ["K", "Q", "R", "B", "N", "x", "+", "#"],
  ["a", "b", "c", "d", "e", "f", "g", "h"],
  ["1", "2", "3", "4", "5", "6", "7", "8"],
  ["=", "O-O", "O-O-O", "Backspace", "Clear"],
];

export function editSan(value: string, key: string, start: number, end: number) {
  if (key === "Clear") return { text: "", caret: 0 };
  const erase = key === "Backspace";
  const left = erase && start === end ? Math.max(0, start - 1) : start;
  const prefix = value.slice(0, left) + (erase ? "" : key);
  const text = prefix + value.slice(end);
  return text.length > sanLimit ? { text: value, caret: start } : { text, caret: prefix.length };
}

// Diagnostic hints only. Correctness always comes from evaluateSan.
export function writingHint(move: ClassifiedMove, submitted: string) {
  const actual = normalizeSan(submitted);
  const expected = move.san;
  if (actual === expected) return "Correct";
  if (/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(actual)) return "Use SAN instead of move coordinates.";
  if (/\s/.test(actual)) return "Remove spaces inside the move.";
  if (expected.startsWith("O") && actual.replace(/[+#]$/, "") !== expected.replace(/[+#]$/, "")) {
    return "Use O-O kingside or O-O-O queenside.";
  }
  if (expected.includes("x") !== actual.includes("x")) {
    return expected.includes("x") ? "Include x for the capture." : "This move has no capture.";
  }
  if (move.promotion && !actual.includes("=" + move.promotion.toUpperCase())) return "Check the promotion after =.";
  if (!expected.startsWith("O")) {
    if (move.piece !== "p" && actual[0] !== expected[0]) return "Check the uppercase piece letter.";
    if (!actual.includes(move.to)) return "Check the destination square.";
    if (move.piece === "p" && move.categories.includes("capture") && actual[0] !== move.from[0]) {
      return "Start with the pawn’s original file.";
    }
    const qualifier = move.categories.find(tag => tag.endsWith("Disambiguation"));
    if (qualifier && actual.split(move.to)[0] !== expected.split(move.to)[0]) {
      if (qualifier === "fileDisambiguation") return "Include the starting file.";
      if (qualifier === "rankDisambiguation") return "Include the starting rank.";
      return "Include the full starting square.";
    }
  }
  if (expected.endsWith("#") && !actual.endsWith("#")) return "Use # for checkmate.";
  if (expected.endsWith("+") && !actual.endsWith("+")) return "Use + for check.";
  if (/[+#]$/.test(actual) && !/[+#]$/.test(expected)) return "This move gives no check.";
  return "Check the spelling, case and symbols.";
}
