"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ChessBoard } from "@/components/board/ChessBoard";
import { useCoordinateTraining } from "@/hooks/useCoordinateTraining";
import { feedbackMs, formats, formatTime } from "@/lib/training/coordinate";
import type { CoordinateRun } from "@/lib/training/coordinateRun";
import styles from "./Training.module.css";

const percent = (value: number | null) => value === null ? "—" : Math.round(value * 100) + "%";

interface Props {
  run: CoordinateRun;
  again: () => void;
  change: () => void;
  busy: boolean;
  error: string;
}

function SessionResults({ run, again, change, busy, error }: Props) {
  const result = run.results!;
  const metrics = [
    ["Attempts", result.attempts], ["Accuracy", percent(result.accuracy)],
    ["Correct", result.correct], ["Incorrect", result.incorrect],
    ["Avg. correct time", result.averageCorrectResponseMs === null ? "—" : (result.averageCorrectResponseMs / 1000).toFixed(2) + " s"],
    ["Duration", formatTime(Math.round(run.duration() / 1000))],
  ];
  return (
    <section className={styles.panel}>
      <p className="eyebrow">{formats[run.config.format]} · {run.config.orientation}</p>
      <h1>{run.ending === "abandoned" ? "Session ended" : "Practice complete"}</h1>
      <dl className={styles.results}>
        {metrics.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      {result.missed.length > 0 && <p>Most missed · {result.missed.map(m => m.square + " × " + m.count).join(", ")}</p>}
      {error && <p role="alert">{error}</p>}
      <button className="action" disabled={busy} onClick={again}>Train again</button>
      <div className={styles.links}>
        <button disabled={busy} onClick={change}>Change configuration</button>
        <Link href="/train" onNavigate={change}>Training menu</Link>
      </div>
    </section>
  );
}

function LeaveDialog({ cancel, confirm, timed }: { cancel: () => void; confirm: () => void; timed: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="leave-title" aria-describedby="leave-info"
      onCancel={cancel}>
      <h2 id="leave-title">Leave training?</h2>
      <p id="leave-info">Leaving ends this session and keeps your answers.{timed && " The clock is still running."}</p>
      <button className="action" onClick={cancel}>Continue training</button>
      <button onClick={confirm}>End and leave</button>
    </dialog>
  );
}

export function CoordinateSession(props: Props) {
  const { run } = props;
  const router = useRouter();
  const [destination, setDestination] = useState("");
  const [leaving, setLeaving] = useState(false);
  const seconds = useCoordinateTraining(run);
  const { phase, question, feedback, summary, config } = run;
  useEffect(() => {
    if (phase === "completed") {
      if (leaving && destination) router.push(destination);
      return;
    }
    // Guard same-tab app links only. Reload and page lifecycle events are recovery paths.
    function intercept(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey ||
          event.altKey || event.shiftKey || !(event.target instanceof Element)) return;
      const link = event.target.closest("a");
      if (!link || link.target === "_blank" || link.origin !== location.origin ||
          link.pathname === location.pathname || link.hasAttribute("download")) return;
      event.preventDefault();
      setDestination(link.pathname + link.search + link.hash);
    }
    document.addEventListener("click", intercept, true);
    return () => document.removeEventListener("click", intercept, true);
  }, [phase, leaving, destination, router]);

  const dialog = destination && !leaving && <LeaveDialog timed={config.format === "timed"}
    cancel={() => setDestination("")} confirm={() => {
      setLeaving(true);
      if (phase === "error") run.retry();
      run.end();
    }} />;
  if (phase === "completed") return <SessionResults {...props} />;
  if (phase === "error") return (
    <section className={styles.panel}>
      <h1>Save interrupted</h1>
      <p role="alert">Saving failed. Keep this page open and check browser storage. Retry to save your progress.</p>
      <button className="action" onClick={run.retry}>Retry save</button>
      {dialog}
    </section>
  );
  if (!question || phase === "completing") return <p role="status">{phase === "paused" ? "Paused" : "Saving session…"}</p>;

  const progress = config.format === "timed" ? formatTime(seconds) :
    config.format === "fixed" ? `${summary.attempts} / ${config.questions}` : "Free";
  const message = !feedback ? "Find the square" : feedback.correct ? "Correct" : `You chose ${feedback.selected}. Correct square: ${feedback.target}.`;
  return (
    <section className={styles.practice} aria-label="Coordinate Recognition" style={{
      "--visual": feedbackMs.transition + "ms",
      "--feedback": (feedback?.correct ? feedbackMs.correct : feedbackMs.incorrect) + "ms",
    } as CSSProperties}>
      {dialog}
      <div className={styles.controls}>
        <Link href="/train">‹ Train</Link>
        <strong>{progress}</strong>
        <button onClick={run.end}>End session</button>
      </div>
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
      <dl className={styles.score}>
        <div><dt>Correct</dt><dd key={summary.correct}>{summary.correct}</dd></div>
        <div><dt>Incorrect</dt><dd key={summary.incorrect}>{summary.incorrect}</dd></div>
        <div><dt>Accuracy</dt><dd key={summary.attempts}>{percent(summary.accuracy)}</dd></div>
      </dl>
    </section>
  );
}
