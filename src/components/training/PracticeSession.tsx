"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { NotationRun } from "@/lib/training/notation/trainer";
import { usePracticeTraining } from "@/hooks/usePracticeTraining";
import { feedbackMs, formats, formatTime, strategyNames } from "@/lib/training/coordinate";
import type { CoordinateRun } from "@/lib/training/coordinateRun";
import styles from "./Training.module.css";

const percent = (value: number | null) => value === null ? "—" : Math.round(value * 100) + "%";

type Run = CoordinateRun | NotationRun;

export interface SessionProps<T extends Run> {
  run: T;
  again: () => void;
  change: () => void;
  busy: boolean;
  error: string;
}

function AdaptiveResults({ run }: { run: Run }) {
  if (!run.adaptation || !run.config.strategy) return null;
  const { distribution: d, explanations, skills, reviewed, correct } = run.adaptation;
  const score = (n: number | null) => n === null ? "new" : n.toFixed(1);
  return (
    <section className={styles.categories} aria-label="Adaptive summary">
      <h2>{strategyNames[run.config.strategy]} · {skills.length} skills practiced</h2>
      <p>Weakness {d.weakness} · Review {d.review} · Exploration {d.exploration} · Maintenance {d.maintenance}</p>
      {d.substitution > 0 && <p>Same-level substitutions · {d.substitution}</p>}
      {d.unknown > 0 && <p>Selection unavailable · {d.unknown}</p>}
      {reviewed > 0 && <p>Due skills answered correctly · {correct} / {reviewed}</p>}
      {skills.length > 0 && <details>
        <summary>Skills and mastery estimates</summary>
        <p>Session estimates can change quickly. One answer can practice several skills.</p>
        {skills.map(skill => <p key={skill.name}>{skill.name} · {score(skill.before)} → {score(skill.after)}</p>)}
      </details>}
      {explanations.length > 0 && <details>
        <summary>Why these questions?</summary>
        {explanations.map((reason, i) => <p key={i}>{i + 1}. {reason}</p>)}
      </details>}
    </section>
  );
}

function SessionResults({ run, again, change, busy, error, review }: SessionProps<Run> & { review?: ReactNode }) {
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
      <AdaptiveResults run={run} />
      {review}
      {busy && <p role="status">Preparing practice…</p>}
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

export function PracticeSession(props: SessionProps<Run> & {
  label: string; children: () => ReactNode; review: () => ReactNode;
}) {
  const { run } = props;
  const router = useRouter();
  const [destination, setDestination] = useState("");
  const [leaving, setLeaving] = useState(false);
  const seconds = usePracticeTraining(run);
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
  if (phase === "completed") return <SessionResults {...props} review={props.review()} />;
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
  return (
    <section className={styles.practice} aria-label={props.label} data-inspect={phase === "inspect" || undefined} style={{
      "--visual": feedbackMs.transition + "ms",
      "--feedback": (feedback?.correct ? feedbackMs.correct : feedbackMs.incorrect) + "ms",
    } as CSSProperties}>
      {dialog}
      <div className={styles.controls}>
        <Link href="/train">‹ Train</Link>
        <strong>{progress}</strong>
        <button onClick={run.end}>End session</button>
      </div>
      {props.children()}
      <dl className={styles.score}>
        <div><dt>Correct</dt><dd key={summary.correct}>{summary.correct}</dd></div>
        <div><dt>Incorrect</dt><dd key={summary.incorrect}>{summary.incorrect}</dd></div>
        <div><dt>Accuracy</dt><dd key={summary.attempts}>{percent(summary.accuracy)}</dd></div>
      </dl>
    </section>
  );
}
