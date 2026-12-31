import assert from "node:assert/strict";
import test from "node:test";
import { Chess, validateFen } from "chess.js";
import { checkedAttempt } from "../src/lib/training/validation.ts";
import { curatedMoves } from "../src/lib/training/notation/fixtures.ts";
import { classifyMove, type Category, type Difficulty } from "../src/lib/training/notation/moves.ts";
import { evaluateExecution, evaluateSan } from "../src/lib/training/notation/evaluation.ts";
import { explainSan } from "../src/lib/training/notation/explanations.ts";

function fixture(san: string) {
  const move = curatedMoves.find(candidate => candidate.san === san);
  assert.ok(move, san);
  return move;
}

test("curated moves are canonical and round-trip through strict SAN and execution", () => {
  for (const move of curatedMoves) {
    const game = new Chess(move.fenBefore);
    assert.ok(validateFen(move.fenBefore).ok && validateFen(move.fenAfter).ok);
    assert.equal(game.isGameOver(), false);
    assert.deepEqual(classifyMove(game.move(move.san, { strict: true })), move);
    assert.equal(game.fen(), move.fenAfter);
    assert.equal(evaluateExecution(move, move), "correct");
    assert.equal(evaluateSan(move, move.san), true);
    assert.equal(game.isCheckmate(), move.categories.includes("checkmate"));
    assert.equal(game.isCheck(), move.categories.includes("checkmate") || move.categories.includes("check"));
  }
});

test("notation complexity uses independent complications and precise categories", () => {
  const cases: [string, Difficulty, Category[]][] = [
    ["e4", "beginner", ["quiet"]],
    ["Nf6", "beginner", ["quiet"]],
    ["exd5", "intermediate", ["capture", "pawnCapture"]],
    ["Bb5+", "intermediate", ["check"]],
    ["Qxf7#", "intermediate", ["capture", "checkmate"]],
    ["Bxf7+", "intermediate", ["capture", "check"]],
    ["O-O", "advanced", ["kingsideCastle"]],
    ["O-O-O", "advanced", ["queensideCastle"]],
    ["exd3", "advanced", ["capture", "pawnCapture", "enPassant"]],
    ["exd6+", "master", ["capture", "pawnCapture", "enPassant", "check"]],
    ["a8=Q", "advanced", ["promotion"]],
    ["axb8=Q+", "master", ["capture", "pawnCapture", "promotion", "check"]],
    ["a1=B", "master", ["promotion", "underpromotion"]],
    ["Nbd2", "advanced", ["quiet", "fileDisambiguation"]],
    ["N8d7", "advanced", ["quiet", "rankDisambiguation"]],
    ["Nb3d2", "master", ["quiet", "squareDisambiguation"]],
  ];
  for (const [san, level, tags] of cases) {
    assert.equal(fixture(san).difficulty, level, san);
    assert.deepEqual(new Set(fixture(san).categories), new Set(tags), san);
  }
  assert.equal(fixture("O-O").uci, "e1g1");
  assert.equal(fixture("exd3").uci, "e4d3");
  assert.equal(fixture("Qh4#").sideToMove, "b");
  assert.equal(fixture("Nb3d2").piece, "n");
});

test("a legal alternative from a different square cannot pass, even at the right destination", () => {
  const expected = fixture("Nb3d2");
  const before = { ...expected };
  assert.equal(evaluateExecution(expected, { from: "b1", to: "d2" }), "incorrectLegal");
  assert.equal(evaluateExecution(expected, { from: "b3", to: "b4" }), "illegal");
  assert.equal(evaluateExecution(expected, { from: "b3", to: "d2" }), "correct");
  assert.deepEqual(expected, before);
});

test("all promotion choices are distinct, including black and capturing promotions", () => {
  for (const prefix of ["a8", "axb8", "a1", "axb1"]) {
    for (const choice of ["q", "r", "b", "n"] as const) {
      const expected = fixture(prefix + "=" + choice.toUpperCase());
      const { from, to } = expected;
      assert.equal(expected.uci, from + to + choice);
      assert.equal(expected.categories.includes("underpromotion"), choice !== "q");
      assert.equal(evaluateExecution(expected, { from, to }), "illegal");
      for (const promotion of ["q", "r", "b", "n"] as const) {
        assert.equal(evaluateExecution(expected, { from, to, promotion }),
          choice === promotion ? "correct" : "incorrectPromotion");
      }
    }
  }
});

test("strict writing accepts outer whitespace and zero castles only", () => {
  assert.ok(evaluateSan(fixture("O-O-O"), " 0-0-0\n"));
  assert.ok(evaluateSan(fixture("O-O"), "0-0"));
  assert.ok(evaluateSan(fixture("Qxf7#"), "\tQxf7# "));
  for (const [san, wrong] of [
    ["O-O", "O-0"], ["O-O", "0-0+"], ["O-O", "o-o"], ["e4", "e 4"],
    ["exd5", "ed5"], ["Qxf7#", "Qf7#"], ["Qxf7#", "Qxf7+"], ["Qxf7#", "Qxf7"],
    ["Bb5+", "Bb5"], ["Bb5+", "Bb5#"], ["Nbd2", "Nd2"], ["N1d2", "Nd2"],
    ["Nb3d2", "Nbd2"], ["Nb3d2", "N3d2"], ["a8=N", "a8=Q"], ["e4", "e4!"],
  ]) assert.equal(evaluateSan(fixture(san), wrong), false, wrong);
});

test("explanations identify SAN symbols, including the implicit pawn and special moves", () => {
  for (const move of curatedMoves) {
    const parts = explainSan(move);
    assert.deepEqual(explainSan(move), parts);
    assert.equal(parts.map(part => part.symbol).join(""), move.san);
    assert.ok(parts.every(part => part.description.length > 0));
  }
  assert.deepEqual(explainSan(fixture("axb8=R+")).map(part => part.concept),
    ["piece", "pawnFile", "capture", "destination", "promotion", "underpromotion", "check"]);
  assert.match(explainSan(fixture("Nb3d2"))[1].description, /knight on b3/);
  assert.match(explainSan(fixture("O-O-O"))[0].description, /queenside/);
  assert.ok(explainSan(fixture("exd6")).some(part => part.concept === "enPassant"));
  assert.equal(explainSan(fixture("Qxf7#")).at(-1)?.concept, "checkmate");
});

test("read and execute fits the existing validator independently of board orientation", () => {
  const expected = fixture("a8=N");
  for (const promotion of ["n", "q"] as const) {
    const played = { from: expected.from, to: expected.to, promotion };
    const answer = checkedAttempt({
      id: "answer", sessionId: "session", mode: "notation", orientation: "black",
      target: expected.to, fenBefore: expected.fenBefore, targetSan: expected.san,
      played, correct: evaluateExecution(expected, played) === "correct",
      responseMs: 500, attemptedAt: "2026-01-01T00:00:00.000Z",
    });
    assert.equal(answer.correct, promotion === "n");
  }
});
