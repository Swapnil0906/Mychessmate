import test from "node:test";
import assert from "node:assert/strict";
import { Chess, DEFAULT_POSITION, type Square } from "chess.js";
import {
  boardStatus, finishGesture, interactionKey, legalMoves, readPosition, resolveMove, squares,
  type Gesture, type Promotion,
} from "../src/lib/board.ts";

function accepted(game: Chess, from: Square, to: Square, promotion?: Promotion) {
  const before = game.fen();
  const result = resolveMove(game, from, to, promotion);
  assert(result !== "promote" && result.legal);
  assert.equal(game.fen(), before);
  return result;
}

test("starting position, explicit empty board and validated FEN", () => {
  assert.equal(readPosition()?.fen(), DEFAULT_POSITION);
  assert.equal(readPosition(null), null);
  const fen = "8/1k6/8/8/8/3P4/8/4K3 b - - 0 17";
  assert.equal(readPosition(fen)?.fen(), fen);
  for (const invalid of ["", "garbage", "8/8/8/8/8/8/8/8 w - - 0 1"]) {
    assert.throws(() => readPosition(invalid), /Invalid FEN/);
  }
});

test("only side to move can move and invalid attempts never mutate the input", () => {
  const game = new Chess();
  assert.deepEqual(legalMoves(game, "e7"), []);
  assert.deepEqual(legalMoves(game, "e2").map(m => m.to), ["e3", "e4"]);
  for (const [from, to] of [["e7", "e5"], ["e2", "e5"], ["a1", "a3"]] as const) {
    assert.deepEqual(resolveMove(game, from, to), { from, to, legal: false });
  }
  assert.equal(game.fen(), DEFAULT_POSITION);
  const move = accepted(game, "e2", "e4");
  assert.equal(move.san, "e4");
  assert.equal(move.uci, "e2e4");
  assert.equal(new Chess(move.after).turn(), "b");
});

test("capture, SAN and UCI", () => {
  const game = new Chess();
  game.move("e4");
  game.move("d5");
  const result = accepted(game, "e4", "d5");
  assert.equal(result.san, "exd5");
  assert.equal(result.uci, "e4d5");
  assert.equal(new Chess(result.after).get("d5")?.color, "w");
});

test("castling moves both the king and rook", () => {
  const game = new Chess("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1");
  const castle = accepted(game, "e1", "g1");
  assert.equal(castle.san, "O-O");
  assert.equal(castle.uci, "e1g1");
  const next = new Chess(castle.after);
  assert.equal(next.get("f1")?.type, "r");
  assert.equal(next.get("g1")?.type, "k");
  assert.equal(accepted(game, "e1", "c1").san, "O-O-O");
});

test("en passant removes the bypassed pawn", () => {
  const game = new Chess("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2");
  const result = accepted(game, "e5", "d6");
  assert.equal(result.san, "exd6");
  assert.equal(new Chess(result.after).get("d5"), undefined);
});

test("promotion waits for a choice and supports all four pieces", () => {
  const game = new Chess("7k/P7/8/8/8/8/8/7K w - - 0 1");
  assert.equal(resolveMove(game, "a7", "a8"), "promote");
  for (const choice of ["q", "r", "b", "n"] as const) {
    const move = accepted(game, "a7", "a8", choice);
    assert.equal(move.uci, "a7a8" + choice);
    assert.equal(new Chess(move.after).get("a8")?.type, choice);
    assert(move.san.startsWith("a8=" + choice.toUpperCase()));
  }
});

test("check and terminal positions are distinguished, including history-based draws", () => {
  const game = new Chess();
  for (const san of ["Nf3", "Nf6", "Ng1", "Ng8", "Nf3", "Nf6", "Ng1", "Ng8"]) game.move(san);
  assert.equal(boardStatus(readPosition(game)), "Threefold repetition");
  assert.deepEqual(legalMoves(game, "e2"), []);
  assert.equal(boardStatus(readPosition("7k/6Q1/6K1/8/8/8/8/8 b - - 0 1")), "Checkmate");
  assert.equal(boardStatus(readPosition("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1")), "Stalemate");
  assert.equal(boardStatus(readPosition("7k/8/8/8/8/8/8/K6R b - - 0 1")), "Check");
  assert.equal(boardStatus(readPosition("7k/8/8/8/8/8/8/K7 b - - 0 1")), "Insufficient material");
  assert.equal(boardStatus(readPosition("7k/8/8/8/8/8/8/K5R1 b - - 100 1")), "Fifty-move draw");
});

test("both orientations map all 64 algebraic squares and colors", () => {
  const white = squares("white");
  const black = squares("black");
  assert.deepEqual(black, [...white].reverse());
  for (let i = 0; i < 64; i++) {
    assert.equal(white[i].square, "abcdefgh"[i % 8] + (8 - Math.floor(i / 8)));
    assert.equal(white[i].light, (i % 8 + Math.floor(i / 8)) % 2 === 0);
  }
});

test("selection subtree is re-keyed after position, mode, orientation or lock changes", () => {
  const game = new Chess();
  const key = interactionKey(game, "move", "white", false);
  assert.notEqual(key, interactionKey(game, "move", "black", false));
  assert.notEqual(key, interactionKey(game, "select", "white", false));
  assert.notEqual(key, interactionKey(game, "move", "white", true));
  game.move("e4");
  assert.notEqual(key, interactionKey(game, "move", "white", false));
});

test("pointer completion cannot consume the same drag twice", () => {
  const active: { current: Gesture | null } = {
    current: { from: "e2", pointerId: 9, x: 10, y: 12, dragging: true },
  };
  assert.equal(finishGesture(active, 10), null);
  assert.equal(finishGesture(active, 9)?.from, "e2");
  assert.equal(finishGesture(active, 9), null);
});
