import { Chess } from "chess.js";
import { classifyMove, type ClassifiedMove } from "./moves.ts";

// Locally constructed legal lines from the initial position. Each target is
// an alternative next move, not a continuation of the preceding target.
const lines: [string, string[]][] = [
  ["", ["e4", "Nf3"]],
  ["e4", ["e5", "Nf6"]],
  ["e4 d5", ["exd5", "Bb5+"]],
  ["e4 d5 exd5", ["Qxd5"]],
  ["e4 e5 Nf3 Nc6 Bc4 Bc5", ["O-O", "Bxf7+", "Nxe5"]],
  ["e4 e5 Nf3 Nc6 Bc4 Bc5 d3 Nf6 Nc3", ["O-O", "Bxf2+"]],
  ["d4 d5 Nc3 Nc6 Bf4 Bf5 Qd2 Qd7", ["O-O-O"]],
  ["d4 d5 Nc3 Nc6 Bf4 Bf5 Qd2 Qd7 e3", ["O-O-O"]],
  ["e4 a6 e5 d5", ["exd6"]],
  ["a3 e5 a4 e4 d4", ["exd3"]],
  ["e4 e6 e5 Ke7 Nf3 d5", ["exd6+"]],
  ["a4 b5 axb5 a6 bxa6 Nc6 a7 Rb8", ["a8=Q", "a8=N", "a8=R", "a8=B", "axb8=Q", "axb8=N", "axb8=R", "axb8=B"]],
  ["h3 a5 b4 axb4 a3 bxa3 Nc3 a2 Rb1", ["a1=Q", "a1=N", "a1=R", "a1=B", "axb1=Q", "axb1=N", "axb1=R", "axb1=B"]],
  ["a4 b5 axb5 a6 bxa6 Nc6 a7 Rb8 d3 d6 e3 Bg4 Nf3 Qd7", ["axb8=Q+", "axb8=R+", "Nfd2", "Nbd2"]],
  ["f3 e5 g4", ["Qh4#"]],
  ["e4 f6 d4 g5", ["Qh5#"]],
  ["e4 e5 Bc4 Nc6 Qh5 Nf6", ["Qxf7#"]],
  ["Nf3 d5 d4 Nf6", ["Nbd2", "Nfd2"]],
  // The extra knight shares a file with one knight and a rank with another.
  ["a4 b5 axb5 c6 bxc6 d5 c7 Qd6 cxb8=N h6 Na6 h5 Nc5 h4 Nb3 h3 Nf3 g6 d4 g5",
    ["Nb3d2", "N1d2", "Nfd2"]],
  ["e3 a5 b4 axb4 c3 bxc3 d4 c2 Qd3 cxb1=N h3 Na3 h4 Nc4 h5 Nb6 h6 Nf6 g3 d5 g4",
    ["Nb6d7", "N8d7", "Nfd7"]],
];

export const curatedMoves: readonly ClassifiedMove[] = Object.freeze(lines.flatMap(([line, targets]) => {
  const game = new Chess();
  for (const san of line.split(" ").filter(Boolean)) {
    if (game.isGameOver() || game.move(san, { strict: true }).san !== san) {
      throw new Error(`Invalid fixture at ${san} in ${line}`);
    }
  }
  if (game.isGameOver()) throw new Error(`Terminal fixture: ${line}`);
  const legal = game.moves({ verbose: true });
  return targets.map(san => {
    const move = legal.find(candidate => candidate.san === san);
    if (!move) throw new Error(`Missing legal target ${san} after ${line}`);
    const classified = classifyMove(move);
    Object.freeze(classified.categories);
    return Object.freeze(classified);
  });
}));
