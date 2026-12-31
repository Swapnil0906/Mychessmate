"use client";

import {
  useCallback, useEffect, useId, useMemo, useRef, useState,
  type KeyboardEvent, type PointerEvent, type RefCallback,
} from "react";
import type { Chess, Piece, Square } from "chess.js";
import { defaultPieces } from "react-chessboard";
import {
  finishGesture, interactionKey, legalMoves, readPosition, resolveMove, squares,
  type BoardPosition, type Gesture, type MoveAttempt, type Promotion,
} from "@/lib/board";
import type { BoardOrientation } from "@/lib/storage";
import styles from "./ChessBoard.module.css";

type Highlights = Partial<Record<Square, "selected" | "correct" | "incorrect">>;
export type ChessBoardProps = {
  position?: BoardPosition;
  orientation?: BoardOrientation;
  coordinates?: boolean;
  indicators?: boolean;
  showCheck?: boolean;
  disabled?: boolean;
  highlights?: Highlights;
  lastMove?: { from: Square; to: Square };
  label?: string;
  onSquareSelect?: (square: Square) => void;
} & (
  | { mode: "preview" }
  | { mode: "select"; onSquareSelect: (square: Square) => void }
  | { mode: "move"; onMoveAttempt: (attempt: MoveAttempt) => void }
);

const names = { p: "Pawn", k: "King", q: "Queen", r: "Rook", b: "Bishop", n: "Knight" };

function Artwork({ piece, edge }: { piece: Piece; edge: string }) {
  const renderer = defaultPieces[piece.color + piece.type.toUpperCase()];
  const outlined = piece.color === "b" || piece.type === "k";
  return renderer({ svgStyle: outlined ? { filter: `url(#${edge})` } : {} });
}

function PromotionDialog({ choose, cancel }: { choose: (p: Promotion) => void; cancel: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} className={styles.dialog} aria-label="Promote pawn" onCancel={cancel}>
      <h2>Promote pawn</h2>
      {(["q", "r", "b", "n"] as const).map(type => (
        <button key={type} type="button" onClick={() => choose(type)}>{names[type]}</button>
      ))}
      <button type="button" onClick={cancel}>Cancel</button>
    </dialog>
  );
}

export function ChessBoard(props: ChessBoardProps) {
  const { position, orientation = "white", mode, disabled = false } = props;
  const restoreFocus = useRef<string | null>(null);
  const bindGrid = useCallback((grid: HTMLDivElement | null) => {
    if (!grid) return;
    if (restoreFocus.current) {
      grid.querySelector<HTMLButtonElement>(`button[data-square="${restoreFocus.current}"]`)?.focus({ preventScroll: true });
      restoreFocus.current = null;
    }
    return () => {
      const current = document.activeElement;
      restoreFocus.current = current instanceof HTMLElement && grid.contains(current)
        ? current.dataset.square ?? null : null;
    };
  }, []);
  const game = useMemo(() => {
    try { return readPosition(position); }
    catch { return undefined; }
  }, [position]);
  if (game === undefined) return <div className={styles.invalid} role="alert">Invalid FEN</div>;
  const locked = disabled || (mode === "move" && (!game || game.isGameOver()));
  // Position changes discard all transient gestures, selection and pending promotion.
  return <Surface key={interactionKey(game, mode, orientation, locked)}
    {...props} game={game} orientation={orientation} disabled={locked} bindGrid={bindGrid} />;
}

function Surface(props: ChessBoardProps & {
  game: Chess | null;
  orientation: BoardOrientation;
  bindGrid: RefCallback<HTMLDivElement>;
}) {
  const { game, orientation, mode, disabled, lastMove, highlights, coordinates, indicators = true,
    bindGrid, label } = props;
  const edge = useId();
  const cells = useMemo(() => squares(orientation), [orientation]);
  const gesture = useRef<Gesture | null>(null);
  const suppressClick = useRef(false);
  const [focus, setFocus] = useState(0);
  const [selected, select] = useState<Square | null>(null);
  const [promotion, setPromotion] = useState<{ from: Square; to: Square } | null>(null);
  const [drag, setDrag] = useState<{ from: Square; x: number; y: number } | null>(null);
  const checked = props.showCheck !== false && game?.isCheck() ? game.findPiece({ type: "k", color: game.turn() })[0] : null;
  const targets = useMemo(() => selected && indicators ? legalMoves(game, selected) : [], [selected, indicators, game]);

  function attempt(from: Square, to: Square, choice?: Promotion) {
    if (props.mode !== "move" || !game || disabled) return;
    const result = resolveMove(game, from, to, choice);
    select(null);
    if (result === "promote") {
      setPromotion({ from, to });
      return;
    }
    setPromotion(null);
    props.onMoveAttempt(result);
  }

  function activate(square: Square) {
    if (disabled || promotion || mode === "preview") return;
    props.onSquareSelect?.(square);
    if (mode === "select" || !game) return;
    if (selected === square) select(null);
    else if (game.get(square)?.color === game.turn()) select(square);
    else if (selected) attempt(selected, square);
  }

  function start(event: PointerEvent<HTMLButtonElement>, from: Square, movable: boolean) {
    if (!event.isPrimary || event.button !== 0) return;
    suppressClick.current = false;
    if (!movable) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = { pointerId: event.pointerId, from, x: event.clientX, y: event.clientY, dragging: false };
  }

  function move(event: PointerEvent<HTMLButtonElement>) {
    const current = gesture.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const x = event.clientX - current.x;
    const y = event.clientY - current.y;
    if (!current.dragging && Math.hypot(x, y) < 5) return;
    current.dragging = true;
    suppressClick.current = true;
    select(current.from);
    setDrag({ from: current.from, x, y });
  }

  function end(event: PointerEvent<HTMLButtonElement>) {
    const current = finishGesture(gesture, event.pointerId);
    if (!current?.dragging) return;
    setDrag(null);
    select(null);
    if (event.type !== "pointerup") return;
    const cell = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-square]");
    const to = cell?.dataset.square as Square | undefined;
    if (!cell || cell.parentElement !== event.currentTarget.parentElement || !to || to === current.from) return;
    props.onSquareSelect?.(to);
    attempt(current.from, to);
  }

  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key === "Escape") select(null);
    const offset = { ArrowUp: -8, ArrowDown: 8, ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!offset) return;
    event.preventDefault();
    if ((offset === -1 && index % 8 === 0) || (offset === 1 && index % 8 === 7)) return;
    event.currentTarget.parentElement?.querySelectorAll("button")[index + offset]?.focus();
  }

  return (
    <>
      <div ref={bindGrid} className={`board ${styles.grid}`} role={mode === "preview" ? "img" : "group"}
        aria-label={label ?? `Chessboard, ${orientation} at the bottom`}>
        <svg width="0" height="0" className="absolute" aria-hidden="true">
          <filter id={edge} x="-15%" y="-15%" width="130%" height="130%">
            <feMorphology in="SourceAlpha" operator="dilate" radius="1.3" result="edge" />
            <feFlood floodColor="white" />
            <feComposite in2="edge" operator="in" />
            <feMerge><feMergeNode /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
        </svg>
        {cells.map(({ square, light }, index) => {
          const piece = game?.get(square);
          const movable = mode === "move" && !disabled && !!piece && piece.color === game?.turn();
          const mark = square === selected ? "selected" : highlights?.[square] ??
            (lastMove?.from === square || lastMove?.to === square ? "last" : undefined);
          const target = targets.find(m => m.to === square);
          const floating = drag?.from === square ? drag : null;
          const attrs = {
            className: `${styles.cell} ${light ? "light-square" : "dark-square"}`,
            "data-square": square, "data-mark": mark, "data-check": square === checked || undefined,
          };
          const contents = (
            <>
              {coordinates && index % 8 === 0 && <span className={styles.rank}>{square[1]}</span>}
              {coordinates && index >= 56 && <span className={styles.file}>{square[0]}</span>}
              {piece && <span className={styles.piece} aria-hidden="true"
                style={floating ? { transform: `translate(${floating.x}px, ${floating.y}px)`, zIndex: 5 } : undefined}>
                <Artwork piece={piece} edge={edge} />
              </span>}
              {target && <span className={target.isCapture() || target.isEnPassant() ? styles.capture : styles.dot}
                data-legal="" />}
            </>
          );
          if (mode === "preview") return <div key={square} {...attrs}>{contents}</div>;
          const description = piece ? `${piece.color === "w" ? "White" : "Black"} ${names[piece.type]}` : "empty";
          return (
            <button key={square} {...attrs} type="button" disabled={disabled}
              aria-label={`${square}, ${description}${target ? ", legal destination" : ""}${checked === square ? ", check" : ""}`}
              aria-pressed={mark === "selected"} tabIndex={index === focus ? 0 : -1}
              data-movable={movable || undefined} onFocus={() => setFocus(index)}
              onKeyDown={event => navigate(event, index)}
              onPointerDown={event => start(event, square, movable)} onPointerMove={move}
              onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
              onClick={event => { if (!event.detail || !suppressClick.current) activate(square); }}>
              {contents}
            </button>
          );
        })}
      </div>
      {promotion && <PromotionDialog choose={choice => attempt(promotion.from, promotion.to, choice)}
        cancel={() => setPromotion(null)} />}
    </>
  );
}
