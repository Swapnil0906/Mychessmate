"use client";

import { useRef, useState } from "react";
import { ChessBoard } from "@/components/board/ChessBoard";
import { explainSan } from "@/lib/training/notation/explanations";
import type { ClassifiedMove } from "@/lib/training/notation/moves";
import { expectedMove, type NotationRun } from "@/lib/training/notation/trainer";
import { PracticeSession, type SessionProps } from "./PracticeSession";
import { ObserveWrite, ReplayReview } from "./ObserveWrite";
import { writingHint } from "@/lib/training/notation/writing";
import styles from "./Training.module.css";

function Explanation({ move }: { move: ClassifiedMove }) {
  return <ul className={styles.explanation}>{explainSan(move).map(part => (
    <li key={part.concept}>
      {part.symbol && !part.description.startsWith(part.symbol + " ") && <strong>{part.symbol} · </strong>}
      {part.description}
    </li>
  ))}</ul>;
}

function Exercise({ run }: { run: NotationRun }) {
  const { config, phase } = run;
  const feedback = run.feedback && "played" in run.feedback ? run.feedback : undefined;
  const q = run.question!;
  const [illegal, setIllegal] = useState(false);
  const details = useRef<HTMLDialogElement>(null);
  const inspection = phase === "inspect" && <div className={styles.inspect}>
    <button type="button" onClick={() => details.current?.showModal()}>Explain</button>
    <button type="button" onClick={run.advance}>Next question</button>
    <dialog className={styles.dialog} aria-label="Notation explanation" ref={details}>
      <h2>{q.san} · {q.from} → {q.to}</h2>
      <Explanation move={q} />
      <button type="button" onClick={() => details.current?.close()}>Close</button>
      <button type="button" className="action" onClick={run.advance}>Next question</button>
    </dialog>
  </div>;
  if (config.direction === "observeWrite") return <ObserveWrite run={run} inspection={inspection} />;
  const side = q.sideToMove === "w" ? "White" : "Black";
  const hold = config.format === "free" && config.explanations;
  const message = !feedback ? (illegal ? "Illegal move. Try again." : "Play the move") :
    feedback.correct ? "Correct · " + q.from + " → " + q.to :
      `Incorrect · ${feedback.execution?.actualSan} played · ${q.san} from ${q.from} → ${q.to}`;
  return (
    <>
      <div className={`${styles.prompt} ${styles.san}`} aria-live="polite">
        <h1>{q.san}</h1>
        <div>{side} to move<span>{config.difficulty === "mixed" ? "Mixed · " : ""}{q.difficulty}</span></div>
      </div>
      <div className={styles.board} aria-disabled={phase !== "active"}
        data-wrong-promotion={feedback && !feedback.correct && feedback.played.from === q.from &&
          feedback.played.to === q.to || undefined}>
        <ChessBoard mode="move" position={feedback?.correct ? q.fenAfter : q.fenBefore}
          orientation={q.orientation} coordinates={config.labels} indicators={config.indicators}
          disabled={phase !== "active"} showCheck={false}
          highlights={feedback && {
            [feedback.played.from]: "incorrect", [feedback.played.to]: "incorrect",
            [q.from]: "correct", [q.to]: "correct",
          }}
          onMoveAttempt={move => {
            if (document.hidden) run.pause();
            else if (!move.legal) setIllegal(true);
            else run.answer(q, move);
          }} />
      </div>
      <div className={styles.response} data-hold={hold || undefined}>
        <p role="status" className={styles.message} data-correct={feedback?.correct}>{message}</p>
        {inspection}
      </div>
    </>
  );
}

function Review({ run }: { run: NotationRun }) {
  const { answers, byCategory, incorrect } = run.results!;
  const [errorsOnly, setErrorsOnly] = useState(incorrect > 0);
  const [index, setIndex] = useState(0);
  const [after, setAfter] = useState(false);
  const rows = errorsOnly ? answers.filter(answer => !answer.correct) : answers;
  const answer = rows[index];
  if (!answer) return null;
  const move = expectedMove(answer);
  function go(next: number) {
    setIndex(next);
    setAfter(false);
  }
  return (
    <>
      <details className={styles.categories}>
        <summary>Performance by category</summary>
        <dl>{Array.from(byCategory, ([tag, summary]) => (
          <div key={tag}><dt>{tag.replace(/[A-Z]/g, letter => " " + letter.toLowerCase())}</dt>
            <dd>{summary.correct} / {summary.attempts} · {Math.round(summary.accuracy! * 100)}%</dd></div>
        ))}</dl>
      </details>
      <section className={styles.review} aria-label="Move review">
        <h2>{errorsOnly ? "Mistake review" : "Move review"}</h2>
        {incorrect > 0 && incorrect < answers.length && <label className={styles.labels}>Mistakes only
          <input type="checkbox" checked={errorsOnly} onChange={() => { setErrorsOnly(!errorsOnly); go(0); }} />
        </label>}
        <div className={styles.controls}>
          <button disabled={!index} onClick={() => go(index - 1)}>Previous</button>
          <span>{index + 1} / {rows.length}</span>
          <button disabled={index + 1 === rows.length} onClick={() => go(index + 1)}>Next</button>
        </div>
        {"writing" in answer ? <>
          <p aria-live="polite" className={styles.comparison}>
            Expected <strong>{move.san}</strong> · You wrote <strong>{answer.writing.submittedSan}</strong>
          </p>
          {!answer.correct && <p>{writingHint(move, answer.writing.submittedSan)}</p>}
          <ReplayReview key={answer.id} move={move} orientation={answer.orientation} />
        </> : <>
        <p aria-live="polite">Expected <strong>{move.san}</strong> · You played <strong>{answer.execution?.actualSan ??
          answer.played.from + answer.played.to + (answer.played.promotion ?? "")}</strong></p>
        <div className={styles.diagram}>
          <ChessBoard mode="preview" position={after ? move.fenAfter : move.fenBefore}
            coordinates orientation={answer.orientation} lastMove={move}
            label={`${after ? "After" : "Before"} ${move.san}, ${move.from} to ${move.to}`} />
        </div>
        <button className={styles.toggle} onClick={() => setAfter(!after)}>
          {after ? "Show starting position" : "Show expected move"}
        </button>
        </>}
        {run.config.explanations && <Explanation move={move} />}
      </section>
    </>
  );
}

export function NotationSession(props: SessionProps<NotationRun>) {
  const { run } = props;
  return (
    <PracticeSession {...props} label={run.config.direction === "observeWrite" ? "Observe & Write" : "Read & Execute"} review={() => <Review run={run} />}>
      {() => <Exercise key={run.question!.id} run={run} />}
    </PracticeSession>
  );
}
