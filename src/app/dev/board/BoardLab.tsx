"use client";

import { useState } from "react";
import { DEFAULT_POSITION, type Square } from "chess.js";
import { ChessBoard, type ChessBoardProps } from "@/components/board/ChessBoard";
import { boardStatus, readPosition, type MoveAttempt } from "@/lib/board";
import { themeIds, themes, type ThemeId } from "@/lib/themes";

const positions = {
  Standard: DEFAULT_POSITION,
  Empty: null,
  Castling: "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1",
  "En passant": "4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2",
  Promotion: "7k/P7/8/8/8/8/8/7K w - - 0 1",
  Checkmate: "7k/6Q1/6K1/8/8/8/8/8 b - - 0 1",
  Stalemate: "7k/5Q2/6K1/8/8/8/8/8 b - - 0 1",
};
type Preset = keyof typeof positions;
type Mode = ChessBoardProps["mode"];
type Accepted = Extract<MoveAttempt, { legal: true }>;

export function BoardLab() {
  const [preset, setPreset] = useState<Preset>("Standard");
  const [mode, setMode] = useState<Mode>("move");
  const [black, setBlack] = useState(false);
  const [coordinates, setCoordinates] = useState(true);
  const [indicators, setIndicators] = useState(true);
  const [disabled, setDisabled] = useState(false);
  const [palette, setPalette] = useState<ThemeId | "">("");
  const [selected, setSelected] = useState<Square>();
  const [history, setHistory] = useState<Accepted[]>([]);
  const [resetId, setResetId] = useState(0);
  const [illegal, setIllegal] = useState(false);
  const last = history.at(-1);
  const position = last?.after ?? positions[preset];
  const game = readPosition(position);

  function reset(next: Preset) {
    setPreset(next);
    setHistory([]);
    setIllegal(false);
    setSelected(undefined);
    setResetId(id => id + 1);
  }

  function record(move: MoveAttempt) {
    setIllegal(!move.legal);
    if (move.legal) setHistory([...history, move]);
  }

  const interaction: ChessBoardProps = mode === "move"
    ? { mode, onMoveAttempt: record, onSquareSelect: setSelected }
    : mode === "select"
      ? { mode, onSquareSelect: setSelected, highlights: selected ? { [selected]: "selected" } : {} }
      : { mode };

  return (
    <>
      <h1>Board lab</h1>
      <div className="mt-6 grid gap-6 min-[1050px]:grid-cols-[minmax(0,1fr)_16rem]">
        <section className="min-w-0 max-w-xl">
          <div style={palette ? {
            "--board-light": themes[palette].board[0], "--board-dark": themes[palette].board[1],
          } as React.CSSProperties : undefined}>
            <ChessBoard {...interaction} key={resetId} position={position} disabled={disabled}
              orientation={black ? "black" : "white"} coordinates={coordinates}
              indicators={indicators} lastMove={last} />
          </div>
          <p className="mt-3" role="status">{illegal ? "Illegal move" : boardStatus(game)}
            {game && !game.isGameOver() && (game.turn() === "w" ? " · White to move" : " · Black to move")}</p>
          <p>Last selected square · <output>{selected ?? "—"}</output></p>
          <p>Last move · <output>{last ? `${last.san} / ${last.uci}` : "—"}</output></p>
          <p className="mt-3 break-all font-mono text-sm">FEN · <code>{position ?? "8/8/8/8/8/8/8/8 w - - 0 1"}</code></p>
          <p className="mt-3">History · <output>{history.map(m => m.san).join(" ") || "—"}</output></p>
        </section>
        <section className="min-w-0 space-y-2">
          <label className="block">Mode
            <select aria-label="Mode" value={mode} onChange={e => { setMode(e.target.value as Mode); setSelected(undefined); setIllegal(false); }}>
              <option value="preview">Preview</option><option value="select">Square selection</option>
              <option value="move">Legal moves</option>
            </select>
          </label>
          <label className="block">Position
            <select aria-label="Position" value={preset} onChange={e => reset(e.target.value as Preset)}>
              {Object.keys(positions).map(id => <option key={id}>{id}</option>)}
            </select>
          </label>
          <label className="block">Palette
            <select aria-label="Palette" value={palette} onChange={e => setPalette(e.target.value as ThemeId | "")}>
              <option value="">Use settings</option>
              {themeIds.map(id => <option key={id} value={id}>{themes[id].name}</option>)}
            </select>
          </label>
          <label><input type="checkbox" checked={black} onChange={() => setBlack(!black)} />Black orientation</label>
          <label><input type="checkbox" checked={coordinates} onChange={() => setCoordinates(!coordinates)} />Coordinates</label>
          <label><input type="checkbox" checked={indicators} onChange={() => setIndicators(!indicators)} />Legal indicators</label>
          <label><input type="checkbox" checked={disabled} onChange={() => setDisabled(!disabled)} />Disable interaction</label>
          <button type="button" className="action" onClick={() => reset(preset)}>Reset position</button>
        </section>
      </div>
    </>
  );
}
