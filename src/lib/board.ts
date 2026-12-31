import { Chess, DEFAULT_POSITION, validateFen, type Move, type Square } from "chess.js";
import { generateBoard } from "react-chessboard";
import type { BoardOrientation } from "./storage.ts";

export type BoardPosition = string | Chess | null;
export type Promotion = "q" | "r" | "b" | "n";
export type MoveAttempt = {
  from: Square;
  to: Square;
  promotion?: Promotion;
} & ({ legal: false } | { legal: true; san: string; uci: string; after: string });

export function readPosition(position: BoardPosition = DEFAULT_POSITION) {
  if (position === null || position instanceof Chess) return position;
  if (!validateFen(position).ok) throw new Error("Invalid FEN");
  return new Chess(position);
}

export function boardStatus(game: Chess | null) {
  if (!game) return "Empty";
  if (game.isCheckmate()) return "Checkmate";
  if (game.isStalemate()) return "Stalemate";
  if (game.isThreefoldRepetition()) return "Threefold repetition";
  if (game.isInsufficientMaterial()) return "Insufficient material";
  if (game.isDrawByFiftyMoves()) return "Fifty-move draw";
  return game.isCheck() ? "Check" : "In progress";
}

export function squares(orientation: BoardOrientation) {
  return generateBoard(8, 8, orientation).flat().map(({ squareId, isLightSquare }) => ({
    square: squareId as Square, light: isLightSquare,
  }));
}

export function legalMoves(game: Chess | null, from: Square): Move[] {
  if (!game || game.isGameOver() || game.get(from)?.color !== game.turn()) return [];
  return game.moves({ square: from, verbose: true });
}

// A promotion request is intermediate. Only a completed attempt reaches the caller.
export function resolveMove(game: Chess, from: Square, to: Square, promotion?: Promotion):
  MoveAttempt | "promote" {
  const candidates = legalMoves(game, from).filter(move => move.to === to);
  if (!promotion && candidates.some(move => move.isPromotion())) return "promote";
  const move = candidates.find(candidate => candidate.promotion === promotion);
  const input = promotion ? { from, to, promotion } : { from, to };
  return move
    ? { ...input, legal: true, san: move.san, uci: move.lan, after: move.after }
    : { ...input, legal: false };
}

export interface Gesture {
  pointerId: number;
  from: Square;
  x: number;
  y: number;
  dragging: boolean;
}

// Consume a captured pointer exactly once, even when a drop is followed by a click.
export function finishGesture(active: { current: Gesture | null }, pointerId: number) {
  const gesture = active.current;
  if (gesture?.pointerId !== pointerId) return null;
  active.current = null;
  return gesture;
}

export function interactionKey(game: Chess | null, mode: string, orientation: BoardOrientation, disabled: boolean) {
  return [game?.fen(), mode, orientation, disabled].join("|");
}
