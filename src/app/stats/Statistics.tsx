"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import { trainingStorage, type TrainingAttempt } from "@/lib/storage";
import { formats } from "@/lib/training/coordinate";
import { exercises, indexHistory, overview, type Exercise, type Overview, type Period } from "@/lib/training/overview";
import styles from "./stats.module.css";
import { Coordinates } from "./Coordinates";
import { Notation } from "./Notation";
import type { Metric, Scope } from "@/lib/training/coordinateStats";
import type { DirectionScope, ViewScope } from "@/lib/training/notationStats";

const Mastery = dynamic(() => import("./Mastery"), { loading: () => <p role="status">Loading mastery…</p> });
const percent = (n: number | null) => n === null ? "—" : (n * 100).toLocaleString(undefined, { maximumFractionDigits: 1 }) + "%";
const speed = (ms: number | null) => ms === null ? "—" : (ms / 1000).toFixed(2) + " s";
const dates = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
const stamp = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const exerciseKeys = Object.keys(exercises) as Exercise[];

function duration(ms: number | null) {
  if (ms === null) return "—";
  const seconds = Math.floor(ms / 1000);
  const h = Math.floor(seconds / 3600), m = Math.floor(seconds / 60) % 60;
  return h ? `${h}h ${m}m ${seconds % 60}s` : `${m}m ${seconds % 60}s`;
}

function Trends({ series }: Pick<Overview, "series">) {
  const peak = Math.max(...series.map(p => p.attempts));
  const enough = series.filter(p => p.attempts).length > 1;
  const date = (n: number) => new Date(n).toLocaleDateString(undefined, {
    month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
  });
  return (
    <section>
      <div className={styles.trends}>
        {(["attempts", "accuracy"] as const).map(metric => {
          const activity = metric === "attempts";
          return <figure key={metric}>
            <figcaption>{activity ? "Training activity" : "Accuracy progression"}</figcaption>
            <small>{activity ? "Attempts · peak " + peak : "Correct answers · 0–100%"}</small>
            <div className={styles.plot} aria-hidden="true">
              {series.map(p => {
                const fraction = activity ? p.attempts / peak : p.accuracy;
                return <div key={p.start} title={date(p.start) + " · " + (activity ? p.attempts : percent(p.accuracy))}>
                  {fraction !== null && (activity
                    ? p.attempts > 0 && <i style={{ height: fraction * 100 + "%" }} />
                    : <span style={{ bottom: fraction * 100 + "%" }} />)}
                </div>;
              })}
            </div>
            <div className={styles.axis}>
              <small>{dates.format(series[0].start)}</small>
              {series.length > 1 && <small>{dates.format(series[series.length - 1].end)}</small>}
            </div>
          </figure>;
        })}
      </div>
      {!enough && <p>Answers in at least two periods are needed to compare accuracy.</p>}
      <details>
        <summary>View chart data</summary>
        <table>
          <thead><tr><th>Period</th><th>Attempts</th><th>Accuracy</th></tr></thead>
          <tbody>{series.map(p => <tr key={p.start}>
            <th scope="row">{date(p.start)}{p.end !== p.start && " – " + date(p.end)}</th>
            <td>{p.attempts}</td><td>{percent(p.accuracy)}</td>
          </tr>)}</tbody>
        </table>
      </details>
    </section>
  );
}

function answerText(a: TrainingAttempt) {
  if (a.mode === "coordinate") return [a.target, a.selected];
  if ("writing" in a) return [a.targetSan, a.writing.submittedSan];
  return [a.targetSan, a.execution?.actualSan ?? a.played.from + a.played.to + (a.played.promotion ?? "")];
}

function Attempts({ answers }: { answers: TrainingAttempt[] }) {
  const [limit, setLimit] = useState(10);
  if (!answers.length) return <p>No answers recorded.</p>;
  return <>
    <table>
      <thead><tr><th>Target</th><th>Answer</th><th>Result</th><th>Time</th></tr></thead>
      <tbody>{answers.slice(0, limit).map(a => {
        const [target, submitted] = answerText(a);
        return <tr key={a.id}>
          <th scope="row">{target}</th><td className={styles.submitted}>{submitted}</td>
          <td>{a.correct ? "Correct" : "Incorrect"}</td><td>{speed(a.responseMs)}</td>
        </tr>;
      })}</tbody>
    </table>
    {limit < answers.length && <button onClick={() => setLimit(limit + 10)}>Show more answers</button>}
  </>;
}

function History({ sessions }: Pick<Overview, "sessions">) {
  const [limit, setLimit] = useState(8);
  return <section>
    <h2>Session history</h2>
    <p>Newest first · Select a session to view recorded answers.</p>
    {sessions.slice(0, limit).map(({ session, exercise, answers, summary, durationMs, strategy, observedLevels, included }) => (
      <details key={session.id} className={styles.session}>
        <summary>
          <span className={styles.row}>
            <strong>{exercise ? exercises[exercise] : "Notation · multiple directions"}</strong>
            <span className={styles.status}>{session.status}</span>
          </span>
          <span className={styles.row}>
            <time dateTime={session.startedAt}>{stamp.format(new Date(session.startedAt))}</time>
            <span>{duration(durationMs)}</span>
          </span>
          <span>{summary.correct} correct · {summary.incorrect} incorrect · {percent(summary.accuracy)}</span>
        </summary>
        <p>{session.practice ? formats[session.practice.format] : "Format unknown"} · {strategy ?? "Strategy unknown"} · {session.orientation} view</p>
        {session.mode === "notation" && <p>{session.practice?.difficulty
          ? "Difficulty · " + session.practice.difficulty : "Observed levels · " + (observedLevels.join(", ") || "unknown")}</p>}
        {!included && <p>Only matching answers are included. This session is outside the session totals.</p>}
        <p>Average correct time · {speed(summary.averageCorrectMs)}</p>
        <Attempts answers={answers} />
      </details>
    ))}
    {limit < sessions.length && <button onClick={() => setLimit(limit + 8)}>Show more sessions</button>}
  </section>;
}

function Report({ data, filter }: { data: Overview; filter: Exercise | "all" }) {
  const { overall, byExercise } = data;
  if (!data.sessions.length) return <p role="status">No sessions or answers match these filters.</p>;
  const metrics = [
    ["Attempts", overall.attempts], ["Accuracy", percent(overall.accuracy)],
    ["Correct", overall.correct], ["Incorrect", overall.incorrect],
    ["Avg. correct time", speed(overall.averageCorrectMs)], ["Recorded duration", duration(data.durationMs)],
    ["Completed sessions", data.completed], ["Abandoned sessions", data.abandoned],
  ];
  return <>
    <dl className={styles.metrics} aria-label="Training overview">
      {metrics.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
    </dl>
    <p>Answers use local practice dates. Session counts and elapsed duration use the start date. Duration includes breaks and excludes active sessions ({data.active}).</p>
    {overall.attempts ? <>
      <Trends series={data.series} />
      <section>
        <h2>Exercise breakdown</h2>
        <p>Share of attempts · Accuracy</p>
        {exerciseKeys.filter(k => filter === "all" ? k !== "unknown" || byExercise[k].attempts : k === filter).map(key => {
          const group = byExercise[key];
          return <div className={styles.exercise} key={key}>
            <div className={styles.row}>
              <strong>{exercises[key]}</strong>
              <span>{group.attempts} / {overall.attempts} · {percent(group.accuracy)}</span>
            </div>
            <div aria-hidden="true"><i style={{ width: group.attempts / overall.attempts * 100 + "%" }} /></div>
          </div>;
        })}
      </section>
    </> : <p>No answers recorded for these sessions.</p>}
    <History sessions={data.sessions} />
  </>;
}

type Loaded = { history: ReturnType<typeof indexHistory>; now: Date };
export function Statistics() {
  const [load, setLoad] = useState<Loaded | "error">();
  const [revision, setRevision] = useState(0);
  const [period, setPeriod] = useState<Period>(30);
  const [exercise, setExercise] = useState<Exercise | "all">("all");
  const [section, setSection] = useState("Overview");
  const [opened, setOpened] = useState(false);
  const [scope, setScope] = useState<Scope>("combined");
  const [metric, setMetric] = useState<Metric>("accuracy");
  const [direction, setDirection] = useState<DirectionScope>("combined");
  const [orientation, setOrientation] = useState<ViewScope>("combined");
  useEffect(() => {
    let generation = 0;
    function read() {
      const ticket = ++generation;
      trainingStorage.statisticsSnapshot().then(snapshot => {
        if (ticket !== generation) return;
        const history = indexHistory(snapshot);
        const now = new Date();
        // Attempts are immutable. Preserve the projection on unchanged tab returns.
        setLoad(old => old && old !== "error" && old.now.toDateString() === now.toDateString() &&
          old.history.length === history.length && history.every(({ session, answers }, i) => {
            const prior = old.history[i];
            return session.id === prior.session.id && session.status === prior.session.status &&
              answers.length === prior.answers.length && answers.every((a, j) => a.id === prior.answers[j].id);
          }) ? old : { history, now });
      }).catch(() => { if (ticket === generation) setLoad("error"); });
    }
    const resume = () => { if (!document.hidden) read(); };
    read();
    document.addEventListener("visibilitychange", resume);
    return () => { generation++; document.removeEventListener("visibilitychange", resume); };
  }, [revision]);
  const filter = section === "Coordinates" ? "coordinate" : section === "Overview" ? exercise : "all";
  const data = useMemo(() => load && load !== "error"
    ? overview(load.history, period, filter, load.now) : null, [load, period, filter]);
  return <div className={styles.stats}>
    <div className={styles.row}>
      <h1>Statistics</h1>
      <button disabled={!load} onClick={() => { setLoad(undefined); setRevision(n => n + 1); }}>
        {load === "error" ? "Retry" : "Refresh"}
      </button>
    </div>
    {!load ? <p role="status">Loading training history…</p> : load === "error" ?
      <p role="alert">Could not read local training history. Check browser storage and retry.</p> :
      <>
      <div className={styles.sections} role="group" aria-label="Statistics view">
        {["Overview", "Coordinates", "Notation", "Mastery"].map(name =>
          <button key={name} aria-pressed={section === name} onClick={() => {
            setSection(name);
            if (name === "Mastery") setOpened(true);
          }}>{name}</button>)}
      </div>
      {!load.history.length && section === "Overview" ? <section><h2>No training history yet</h2>
        <p>Practice on this device to see your activity and accuracy here.</p>
        <Link className="action" href="/train">Start training</Link>
      </section> : <>
        <div className={styles.filters}>
          <label>Date range
            <select value={period} onChange={e => setPeriod(e.target.value === "all" ? "all" : e.target.value === "7" ? 7 : 30)}>
              <option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="all">All time</option>
            </select>
          </label>
          {section === "Overview" && <label>Exercise
            <select value={exercise} onChange={e => setExercise(e.target.value as Exercise | "all")}>
              <option value="all">All exercises</option>
              {exerciseKeys.filter(k => k !== "unknown").map(k => <option key={k} value={k}>{exercises[k]}</option>)}
            </select>
          </label>}
        </div>
        {data && (section === "Coordinates" ? <Coordinates sessions={data.sessions} {...{scope, setScope, metric, setMetric}} /> :
          section === "Notation" ? <Notation sessions={data.sessions} {...{direction, setDirection, orientation, setOrientation}} /> :
          section === "Overview" && <Report key={period + exercise} data={data} filter={exercise} />)}
      </>}
      {opened && data && <Mastery key={load.now.getTime()} active={section === "Mastery"}
        history={load.history} now={load.now} period={period} sessions={data.sessions} />}
      </>}
  </div>;
}
