import type { Category, ClassifiedMove } from "./moves.ts";

const names = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };

export interface Explanation {
  concept: Category | "piece" | "destination" | "pawnFile";
  symbol: string;
  description: string;
}

export function explainSan(move: ClassifiedMove): Explanation[] {
  const has = (tag: Category) => move.categories.includes(tag);
  const parts: Explanation[] = [];
  function add(concept: Explanation["concept"], symbol: string, description: string) {
    parts.push({ concept, symbol, description });
  }

  if (has("kingsideCastle") || has("queensideCastle")) {
    const kingside = has("kingsideCastle");
    add(kingside ? "kingsideCastle" : "queensideCastle", move.san.replace(/[+#]$/, ""),
      `Castle ${kingside ? "kingside" : "queenside"}. The king moves to ${move.to} and the rook crosses it.`);
  } else {
    if (move.piece === "p") add("piece", "", "Pawns have no piece letter.");
    else add("piece", move.san[0], `${move.san[0]} stands for the ${names[move.piece]}.`);

    const [file, rank] = move.from;
    if (has("pawnCapture")) add("pawnFile", file, `The pawn captures from the ${file}-file.`);
    if (has("fileDisambiguation")) add("fileDisambiguation", file, `Use the ${names[move.piece]} on the ${file}-file.`);
    if (has("rankDisambiguation")) add("rankDisambiguation", rank, `Use the ${names[move.piece]} on rank ${rank}.`);
    if (has("squareDisambiguation")) add("squareDisambiguation", move.from,
      `File or rank alone is ambiguous. Use the ${names[move.piece]} on ${move.from}.`);
    if (has("capture")) add("capture", "x", "This move captures an opposing piece.");
    if (has("enPassant")) add("enPassant", "", "En passant removes the pawn beside the moving pawn.");
    add("destination", move.to, `The ${names[move.piece]} lands on ${move.to}.`);
    if (move.promotion) {
      const index = move.san.indexOf("=");
      add("promotion", move.san.slice(index, index + 2), `The pawn becomes a ${names[move.promotion]}.`);
      if (has("underpromotion")) add("underpromotion", "", "Choosing a rook, bishop or knight is an underpromotion.");
    }
  }
  if (has("check")) add("check", "+", "The opposing king is in check.");
  if (has("checkmate")) add("checkmate", "#", "The opposing king is in check and has no legal escape.");
  return parts;
}
