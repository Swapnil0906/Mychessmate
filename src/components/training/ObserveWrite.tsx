"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChessBoard } from "@/components/board/ChessBoard";
import type { BoardOrientation } from "@/lib/storage";
import type { ClassifiedMove } from "@/lib/training/notation/moves";
import type { NotationRun } from "@/lib/training/notation/trainer";
import { demonstrationMs, editSan, keyRows, sanLimit, writingHint } from "@/lib/training/notation/writing";
import styles from "./Training.module.css";

function useReplay() {
  const [stage, setStage] = useState<"initial" | "replay" | "before" | "after">("initial");
  const playing = stage === "initial" || stage === "replay";
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => setStage("after"), demonstrationMs);
    return () => clearTimeout(timer);
  }, [stage, playing]);
  return {
    initial: stage === "initial",
    after: stage === "after",
    controls: <div className={styles.replay}>
      <button type="button" disabled={playing} onClick={() => setStage("replay")}>Replay move</button>
      <button type="button" disabled={playing} onClick={() => setStage(stage === "after" ? "before" : "after")}>
        {stage === "before" ? "Show result" : "Show original"}
      </button>
    </div>,
  };
}

function Demonstration({ move, orientation, labels, after }: {
  move: ClassifiedMove; orientation: BoardOrientation; labels: boolean; after: boolean;
}) {
  const side = move.sideToMove === "w" ? "White" : "Black";
  const promotion = { q: "queen", r: "rook", b: "bishop", n: "knight" };
  const description = after ? `${side} moved from ${move.from} to ${move.to}` +
    (move.promotion ? " and promoted to " + promotion[move.promotion] : "") : `${side} to move, original position`;
  return <div aria-live="polite" className={styles.demo}>
    <ChessBoard mode="preview" showCheck={false} label={description}
      coordinates={labels} orientation={orientation} position={after ? move.fenAfter : move.fenBefore}
      lastMove={after ? move : undefined} highlights={after ? undefined : { [move.from]: "selected" }} />
  </div>;
}

export function ReplayReview({ move, orientation }: { move: ClassifiedMove; orientation: BoardOrientation }) {
  const replay = useReplay();
  return <div className={styles.diagram}>
    <Demonstration move={move} orientation={orientation} labels after={replay.after} />
    {replay.controls}
  </div>;
}

export function ObserveWrite({ run, inspection }: { run: NotationRun; inspection: ReactNode }) {
  const { config, feedback, phase } = run;
  const q = run.question!;
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState("");
  const replay = useReplay();
  const enabled = !replay.initial && phase === "active";
  const keyboard = config.keyboard ?? true;
  const submitted = feedback && "writing" in feedback ? feedback.writing.submittedSan : undefined;

  useLayoutEffect(() => {
    if (!enabled || document.hidden) return;
    run.ready(q);
    if (window.matchMedia("(pointer: fine)").matches && !document.querySelector("dialog[open]")) {
      input.current?.focus({ preventScroll: true });
    }
  }, [enabled, run, q]);

  function press(key: string) {
    const field = input.current;
    if (!enabled || !field) return;
    const edit = editSan(value, key, field.selectionStart ?? value.length, field.selectionEnd ?? value.length);
    setValue(edit.text);
    field.focus({ preventScroll: true });
    // Set the caret after React commits the controlled value.
    requestAnimationFrame(() => {
      if (field.isConnected && field.value === edit.text) field.setSelectionRange(edit.caret, edit.caret);
    });
  }

  return <>
    <div className={styles.writingTitle}>
      <h1>{q.sideToMove === "w" ? "White" : "Black"} moves</h1>
      <span>{q.difficulty}</span>
    </div>
    <div className={styles.board}>
      <Demonstration move={q} orientation={q.orientation} labels={config.labels} after={replay.after} />
    </div>
    <form className={styles.writing} data-keyboard={keyboard} onSubmit={event => {
      event.preventDefault();
      if (document.hidden) run.pause();
      else if (enabled && value.trim()) run.answer(q, value);
    }}>
      {replay.controls}
      {submitted !== undefined ? <div className={styles.writtenFeedback}>
        <p role="status" data-correct={feedback?.correct}>
          {feedback?.correct ? <>Correct · {q.san}</> : <>
            You wrote <strong>{submitted}</strong> · Expected <strong>{q.san}</strong>
            <br />{writingHint(q, submitted)}
          </>}
        </p>
        {inspection}
      </div> : <>
        <div className={styles.sanInput}>
          <input type="text" ref={input} aria-label="Your SAN" value={value} disabled={!enabled}
            placeholder={replay.initial ? "Watch the move…" : "Enter SAN"} maxLength={sanLimit}
            inputMode={keyboard ? "none" : "text"} autoCapitalize="none" autoComplete="off"
            autoCorrect="off" spellCheck={false} enterKeyHint="done" onChange={event => setValue(event.target.value)} />
          <button type="submit" disabled={!enabled || !value.trim()}>Submit</button>
        </div>
        {keyboard && <fieldset aria-label="Notation keyboard" disabled={!enabled} className={styles.keypad}>
          {keyRows.map(row => <div key={row[0]}>{row.map(key =>
            <button type="button" key={key} onPointerDown={event => event.preventDefault()}
              onClick={() => press(key)}>{key}</button>)}</div>)}
        </fieldset>}
      </>}
    </form>
  </>;
}
