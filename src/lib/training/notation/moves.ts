import type { Color, Move, PieceSymbol } from "chess.js";
import type { NotationAttempt } from "../../storage.ts";

export type MoveIdentity = NotationAttempt["played"];
export const levels = ["beginner", "intermediate", "advanced", "master"] as const;
export type Difficulty = (typeof levels)[number];
export type DifficultyChoice = Difficulty | "mixed";
export const categories = [
  "quiet", "capture", "pawnCapture", "check", "checkmate", "kingsideCastle",
  "queensideCastle", "enPassant", "promotion", "underpromotion",
  "fileDisambiguation", "rankDisambiguation", "squareDisambiguation",
] as const;
export type Category = (typeof categories)[number];

export interface ClassifiedMove extends MoveIdentity {
  fenBefore: string;
  fenAfter: string;
  sideToMove: Color;
  piece: PieceSymbol;
  san: string;
  uci: string;
  categories: readonly Category[];
  difficulty: Difficulty;
}

export interface NotationQuestion extends ClassifiedMove {
  id: string;
  source: "procedural" | "curated";
}

// Inspect the qualifier that chess.js actually printed. Geometry alone would
// incorrectly count pinned alternatives and a capturing pawn's source file.
function disambiguation(move: Move): Category | undefined {
  if (move.piece === "p" || move.isKingsideCastle() || move.isQueensideCastle()) return;
  const body = move.san.replace(/[+#]$/, "");
  const qualifier = body.slice(1, move.isCapture() ? -3 : -2);
  if (!qualifier) return;
  if (qualifier === move.from) return "squareDisambiguation";
  return qualifier === move.from[0] ? "fileDisambiguation" : "rankDisambiguation";
}

function complexity(tags: readonly Category[]): Difficulty {
  const has = (tag: Category) => tags.includes(tag);
  if (has("underpromotion") || has("squareDisambiguation")) return "master";
  const advanced = has("kingsideCastle") || has("queensideCastle") || has("enPassant") ||
    has("promotion") || has("fileDisambiguation") || has("rankDisambiguation");
  const check = has("check") || has("checkmate");
  if (advanced) {
    // En passant already implies capture. Count only independent complications.
    return check || (has("capture") && !has("enPassant")) ? "master" : "advanced";
  }
  return check || has("capture") ? "intermediate" : "beginner";
}

/** Accept a verbose legal move from chess.js. No SAN is synthesized here. */
export function classifyMove(move: Move): ClassifiedMove {
  const tags: Category[] = [];
  const capture = move.isCapture() || move.isEnPassant();
  const castle = move.isKingsideCastle() || move.isQueensideCastle();
  if (capture) {
    tags.push("capture");
    if (move.piece === "p") tags.push("pawnCapture");
  }
  if (move.isEnPassant()) tags.push("enPassant");
  if (move.isKingsideCastle()) tags.push("kingsideCastle");
  if (move.isQueensideCastle()) tags.push("queensideCastle");
  if (move.san.endsWith("#")) tags.push("checkmate");
  else if (move.san.endsWith("+")) tags.push("check");
  else if (!capture && !castle && !move.isPromotion()) tags.push("quiet");
  const qualifier = disambiguation(move);
  if (qualifier) tags.push(qualifier);
  const promotion = move.promotion;
  if (promotion === "p" || promotion === "k") throw new Error("Invalid promotion");
  if (promotion) {
    tags.push("promotion");
    if (promotion !== "q") tags.push("underpromotion");
  }
  return {
    fenBefore: move.before, fenAfter: move.after, sideToMove: move.color, piece: move.piece,
    from: move.from, to: move.to, ...(promotion && { promotion }),
    san: move.san, uci: move.lan, categories: tags, difficulty: complexity(tags),
  };
}
