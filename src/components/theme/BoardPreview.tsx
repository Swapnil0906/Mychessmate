"use client";

import { defaultPieces } from "react-chessboard";

const ranks = ["rnbqkbnr", "pppppppp", "        ", "        ", "        ", "        ", "PPPPPPPP", "RNBQKBNR"];

// Render the library's local SVGs directly, with no drag sensors or game state.
export function BoardPreview() {
  return (
    <div className="board" role="img" aria-label="Standard starting position, White at the bottom">
      <svg width="0" height="0" className="absolute" aria-hidden="true">
        <filter id="piece-edge" x="-15%" y="-15%" width="130%" height="130%">
          <feMorphology in="SourceAlpha" operator="dilate" radius="1.3" result="edge" />
          <feFlood floodColor="white" />
          <feComposite in2="edge" operator="in" />
          <feMerge><feMergeNode /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
      </svg>
      {ranks.flatMap((rank, row) => Array.from(rank, (piece, col) => {
        const side = piece === piece.toLowerCase() ? "b" : "w";
        const render = defaultPieces[side + piece.toUpperCase()];
        return (
          <div key={row * 8 + col} className={(row + col) % 2 ? "dark-square" : "light-square"}>
            {/* The white king also has a black cross outside its filled body. */}
            {render?.({ svgStyle: side === "b" || piece === "K" ? { filter: "url(#piece-edge)" } : {} })}
          </div>
        );
      }))}
    </div>
  );
}
