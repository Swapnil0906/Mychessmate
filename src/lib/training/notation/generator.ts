import { Chess, DEFAULT_POSITION, type PieceSymbol } from "chess.js";
import { curatedMoves } from "./fixtures.ts";
import {
  classifyMove, levels, type Category, type ClassifiedMove, type DifficultyChoice,
  type NotationQuestion,
} from "./moves.ts";

interface GeneratorOptions {
  namespace: string;
  random?: () => number;
  maxAttempts?: number;
  maxPlies?: number;
  previousKey?: string;
}

interface QuestionRequest {
  difficulty?: DifficultyChoice;
  category?: Category;
  piece?: PieceSymbol;
}

// Ignore move counters, but retain the turn, castling rights and en passant.
export function questionKey(move: ClassifiedMove): string {
  return move.fenBefore.split(" ", 4).join(" ") + " " + move.uci;
}

const starts = [...new Set(curatedMoves.map(move => move.fenBefore))];

export function createNotationGenerator({
  namespace, random = Math.random, maxAttempts = 2, maxPlies = 6, previousKey,
}: GeneratorOptions) {
  if (!namespace.trim()) throw new Error("A unique question namespace is required");
  if (!Number.isInteger(maxAttempts) || maxAttempts < 0 || maxAttempts > 8 ||
      !Number.isInteger(maxPlies) || maxPlies < 1 || maxPlies > 32) {
    throw new RangeError("Expected 0–8 attempts and 1–32 plies");
  }
  function index(size: number): number {
    const value = random();
    if (!(value >= 0 && value < 1)) throw new RangeError("Expected random value in [0, 1)");
    return Math.floor(value * size);
  }
  function pick<T>(items: readonly T[]): T {
    return items[index(items.length)];
  }

  let previous = previousKey;
  let serial = 0;
  function issue(move: ClassifiedMove, source: NotationQuestion["source"]): NotationQuestion {
    previous = questionKey(move);
    return { ...move, id: `${namespace}:${++serial}`, source };
  }

  return function next({ difficulty = "mixed", category, piece }: QuestionRequest = {}): NotationQuestion | null {
    const level = difficulty === "mixed" && !category && !piece ? pick(levels) : difficulty;
    const matches = (move: ClassifiedMove) =>
      (level === "mixed" || move.difficulty === level) &&
      (!piece || move.piece === piece) &&
      (!category || move.categories.includes(category)) && questionKey(move) !== previous;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const game = new Chess(level === "beginner" ? DEFAULT_POSITION : pick(starts));
      const length = 1 + index(maxPlies);
      for (let i = 0; i < length && !game.isGameOver(); i++) {
        game.move(pick(game.moves()), { strict: true });
      }
      if (game.isGameOver()) continue;
      const candidates = game.moves({ verbose: true }).map(classifyMove).filter(matches);
      if (candidates.length) return issue(pick(candidates), "procedural");
    }

    const fallback = curatedMoves.filter(matches);
    return fallback.length ? issue(pick(fallback), "curated") : null;
  };
}
