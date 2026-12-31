"use client";

import { ChessBoard } from "@/components/board/ChessBoard";
import type { CoordinateRun } from "@/lib/training/coordinateRun";
import { PracticeSession, type SessionProps } from "./PracticeSession";
import styles from "./Training.module.css";

function Exercise({ run }: { run: CoordinateRun }) {
  const { phase, feedback, config } = run;
  const question = run.question!;
  const message = !feedback ? "Find the square" : feedback.correct ? "Correct" : `You chose ${feedback.selected}. Correct square: ${feedback.target}.`;
  return (
    <>
      <div className={styles.prompt} aria-live="polite">
        <h1 key={question.target}>{question.target}</h1>
        <span>{question.orientation === "white" ? "White" : "Black"} at bottom</span>
      </div>
      <div className={styles.board} aria-disabled={phase !== "active"}>
        <ChessBoard mode="select" position={null} orientation={question.orientation} coordinates={config.labels}
          disabled={phase !== "active"} onSquareSelect={square => {
            if (document.hidden) run.pause();
            else run.answer(question, square);
          }}
          highlights={feedback ? { [feedback.selected]: "incorrect", [feedback.target]: "correct" } : {}} />
      </div>
      <p role="status" className={styles.message} data-correct={feedback?.correct}>{message}</p>
    </>
  );
}

export function CoordinateSession(props: SessionProps<CoordinateRun>) {
  return (
    <PracticeSession {...props} label="Coordinate Recognition" review={() => {
      const { missed } = props.run.results!;
      return missed.length > 0 && <p>Most missed · {missed.map(m => m.square + " × " + m.count).join(", ")}</p>;
    }}>
      {() => <Exercise run={props.run} />}
    </PracticeSession>
  );
}
