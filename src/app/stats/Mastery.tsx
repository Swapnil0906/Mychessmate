import Link from "next/link";
import { Activity, useEffect, useMemo, useState } from "react";
import type { Square } from "chess.js";
import { loadProjection } from "@/lib/training/adaptiveClient";
import { selectable } from "@/lib/training/adaptive";
import { currentSnapshot, progression, type Projection } from "@/lib/training/masteryProjection";
import { catalog, dimension, label, squareSkill, type Scope } from "@/lib/training/masteryStats";
import { exercises, type Overview, type Period, type indexHistory } from "@/lib/training/overview";
import type { Scope as View } from "@/lib/training/coordinateStats";
import { priority, selectionV1, type SelectionSnapshot } from "@/lib/training/selection";
import type { SkillId } from "@/lib/training/skills";
import { SquareGrid } from "./Coordinates";
import { StrategyInsights } from "./StrategyInsights";
import board from "./coordinates.module.css";
import styles from "./stats.module.css";

type Props = { history: ReturnType<typeof indexHistory>; now: Date; active: boolean;
  period: Period; sessions: Overview["sessions"] };
const format = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "medium" });
const date = (s: string | null) => s ? format.format(new Date(s)) : "—";
const score = (n: number | null) => n === null ? "—" : Number(n.toFixed(1));
const pct = (n: number | null) => n === null ? "—" : score(n * 100) + "%";

export default function Mastery({ history, now, active, period, sessions }: Props) {
  const [report, setReport] = useState<Projection | "error">();
  useEffect(() => {
    if (!active || report) return;
    const controller = new AbortController();
    const { signal } = controller;
    loadProjection({ rows: history.flatMap(s => s.answers), now: now.getTime() }, signal)
      .then(data => { if (!signal.aborted) setReport(data); })
      .catch(() => { if (!signal.aborted) setReport("error"); });
    return () => controller.abort();
  }, [active, history, now, report]);
  return <Activity mode={active ? "visible" : "hidden"}>
    {!report ? <p role="status">Reconstructing mastery from your full history…</p> : report === "error" ?
      <div role="alert">Unable to reconstruct mastery. <button onClick={() => setReport(undefined)}>Retry mastery</button></div> :
      <Dashboard report={report} period={period} sessions={sessions} />}
  </Activity>;
}

function Dashboard({ report, period, sessions }: Pick<Props, "period" | "sessions"> & { report: Projection }) {
  const [scope, setScope] = useState<Scope>("overall");
  const [now, setNow] = useState(Date.now);
  const snapshot = useMemo(() => currentSnapshot(report, now), [report, now]);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const next = Math.min(...[...report.schedule.reviews.values()].map(r => r.nextReviewMs).filter(ms => ms >= now));
    const timer = setTimeout(tick, Math.max(1, Math.min(30000, next - Date.now())));
    window.addEventListener("focus", tick);
    return () => { clearTimeout(timer); window.removeEventListener("focus", tick); };
  }, [now, report]);
  const { ids, counts, targets, practiced } = useMemo(() => catalog(snapshot, scope), [snapshot, scope]);
  const [kind, setKind] = useState("all");
  const [chosen, choose] = useState<SkillId>("coordinate:square:e4");
  const [metric, setMetric] = useState("Mastery");
  const [view, setView] = useState<View>("combined");
  const filtered = ids.filter(id => kind === "all" || dimension(id) === kind);
  const id = filtered.includes(chosen) ? chosen : filtered.find(k => report.profiles[k].practiced) ?? filtered[0];
  const square = id.startsWith("coordinate:square:") ? id.split(":")[2] as Square : undefined;
  function inspect(key: SkillId) {
    setKind("all");
    choose(key);
    if (key.startsWith("coordinate:square:")) setView((key.split(":")[4] ?? "combined") as View);
  }
  const metrics = { "Tracked skills": ids.length, Practiced: practiced, Coverage: pct(practiced / ids.length),
    ...counts, "Weakness targets": targets.size };
  const recommendation = ids.filter(selectable).find(k => priority(k, snapshot)[0] === "review") ??
    [...targets][0] ?? ids.find(k => selectable(k) && !report.profiles[k].practiced) ??
    ids.find(k => selectable(k) && priority(k, snapshot)[0] === "exploration");
  return <div className={styles.insights}>
    <h2>Lifetime mastery</h2>
    <p>The date range filters progression and strategy history only. Current estimates and reviews use your full history.</p>
    <div className={styles.filters}><label>Skill scope
      <select value={scope} onChange={e => { setScope(e.target.value as Scope); setKind("all"); }}>
        <option value="overall">All skills</option><option value="coordinate">Coordinates</option><option value="notation">Notation</option>
      </select></label></div>
    {!practiced && <p role="status">No practice recorded in this scope yet.</p>}
    <dl className={styles.metrics} aria-label="Lifetime skills">
      {Object.entries(metrics).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}
    </dl>
    <p>One answer can touch several skills. Coverage measures practice across overlapping profiles, excluding the three aggregate totals. It does not rate your chess ability.</p>
    <p>Weakness targets are directly selectable Weak skills with at least {selectionV1.minimumConfidence}% confidence and no review due. Trainer settings can narrow the list.</p>
    {recommendation && <div className={styles.row}><strong>
      {{ review: "Review", weakness: "Reinforce", exploration: "Explore", maintenance: "Practice" }[priority(recommendation, snapshot)[0]]}
      {" · "}{label(recommendation)}</strong>
      <Link href={recommendation.startsWith("coordinate:") ? "/train/coordinates" : "/train/notation"}>Open trainer setup</Link></div>}
    <section>
      <h2>Skill inspector</h2>
      <div className={styles.filters}>
        <label>Skill dimension<select value={kind} onChange={e => setKind(e.target.value)}>
          <option value="all">All dimensions</option>
          {[...new Set(ids.map(dimension))].map(k => <option key={k}>{k}</option>)}
        </select></label>
        <label>Inspect skill<select id="skill-picker" value={id} onChange={e => {
          const key = e.target.value as SkillId;
          choose(key);
          if (key.startsWith("coordinate:square:")) setView((key.split(":")[4] ?? "combined") as View);
        }}>{filtered.map(k => <option key={k} value={k}>{label(k)}</option>)}</select></label>
      </div>
      <div className={scope === "notation" ? undefined : board.layout}>
        {scope !== "notation" && <div>
          <div className={styles.filters}>
            <label>Square profiles<select value={view} onChange={e => inspect(squareSkill(square ?? "e4", e.target.value as View))}>
              <option value="combined">Combined</option><option value="white">White</option><option value="black">Black</option>
            </select></label>
            <label>Map metric<select value={metric} onChange={e => setMetric(e.target.value)}>
              <option>Mastery</option><option>Confidence</option>
            </select></label>
          </div>
          <div className={board.map}>
            <SquareGrid scope={view} selected={square && squareSkill(square, view) === id ? square : undefined}
              select={s => inspect(squareSkill(s, view))} label={metric} cell={s => {
                const key = squareSkill(s, view);
                const m = report.mastery[key];
                const value = metric === "Mastery" ? m.mastery : m.confidence;
                const mark = targets.has(key) ? "!" : m.confidence < selectionV1.minimumConfidence ? "?" : "";
                return { description: m.classification + ", " + metric + " " + score(value) +
                  (targets.has(key) ? ", weakness target" : mark && m.attempts ? ", limited confidence" : ""),
                  band: !m.attempts ? "empty" : Math.min(3, Math.floor(Math.round(value ?? 0) / 25)),
                  value: !m.attempts ? "—" : Math.round(value ?? 0) + mark };
              }} />
            <ul className={board.legend} aria-label={metric + " legend"}>
              {["0–24", "25–49", "50–74", "75–100"].map((text, i) => <li key={text}><i data-band={i} />{text}</li>)}
            </ul>
            <p id="map-help">— unexplored · ? below {selectionV1.minimumConfidence}% confidence · ! weakness target. Use arrows and Enter or tap to inspect.</p>
            <p>Combined uses the square’s own history across both views. Only orientation-specific squares are direct targets.</p>
          </div>
        </div>}
        <Inspector {...{ id, snapshot, report }} />
      </div>
      <Progress {...{ report, id, period }} />
    </section>
    <Reviews ids={ids} snapshot={snapshot} inspect={inspect} key={scope} />
    <StrategyInsights {...{ sessions, snapshot, report }} />
  </div>;
}

function Inspector({ id, snapshot, report }: { id: SkillId; snapshot: SelectionSnapshot; report: Projection }) {
  const m = report.mastery[id], p = report.profiles[id], r = snapshot.schedules[id];
  const metrics = {
    Observations: m.attempts, Accuracy: pct(m.rawAccuracy), Correct: p.correct, Incorrect: m.attempts - p.correct,
    Mastery: score(m.mastery), Confidence: score(m.confidence) + "%", Fluency: pct(m.fluency),
    "Recent correct": p.recent.length ? p.recent.filter(Boolean).length + " / " + p.recent.length : "—",
    "Last practiced": date(m.lastAttemptAt), "Next review": date(r.nextReviewAt), Status: r.status,
    "Review streak": p.practiced ? r.successfulReviewStreak : "—",
  };
  return <div role="region" aria-label="Skill profile" aria-live="polite" className={board.inspector}>
    <small>{dimension(id)}</small><h3>{label(id)}</h3>
    <p>{id}</p><strong>{m.classification}</strong>
    {selectable(id) && <p>Current bucket · {priority(id, snapshot)[0]}</p>}
    <dl>{Object.entries(metrics).map(([name, v]) => <div key={name}><dt>{name}</dt><dd>{v}</dd></div>)}</dl>
    <p>Mastery estimates recent accuracy and correct-answer fluency. Confidence measures how much evidence is available. A dash means unavailable.</p>
    <p>Fluency compares recent correct times with exercise reference times. Usable timings · {m.timingEvidenceCount}</p>
    {m.limitations.length > 0 && <p>{m.limitations.map(s => s.replaceAll("-", " ")).join(" · ")}</p>}
  </div>;
}

function Progress({ report, id, period }: { report: Projection; id: SkillId; period: Period }) {
  const points = progression(report, id, period);
  return <>
    <h3>Progression · {label(id)}</h3>
    <p>Selected dates · Lifetime accuracy and reconstructed mastery through each sample. Last observation per {period === "all" ? "calendar interval" : "day"}. Empty periods are skipped.</p>
    {!points.length ? <p>No observations in this period.</p> : <table aria-label="Skill progression">
      <thead><tr><th>Observed</th><th>Answers</th><th>Accuracy</th><th>Mastery</th></tr></thead>
      <tbody>{points.map(p => <tr key={p.attempts}>
        <th scope="row">{new Date(p.lastAttemptAt!).toLocaleDateString()}</th><td>{p.attempts}</td>
        <td>{pct(p.rawAccuracy)}</td><td>{score(p.mastery)}
          <progress aria-label="Reconstructed mastery" max={100} value={p.mastery ?? 0} /></td>
      </tr>)}</tbody></table>}
  </>;
}

function Reviews({ ids, snapshot, inspect }: { ids: SkillId[]; snapshot: SelectionSnapshot; inspect: (k: SkillId) => void }) {
  const [trainer, setTrainer] = useState("all");
  const [kind, setKind] = useState("all");
  const [status, setStatus] = useState("all");
  const [limit, setLimit] = useState(8);
  const rows = ids.filter(id => (kind === "all" || dimension(id) === kind) && (trainer === "all" ||
    (selectable(id) && (trainer === "coordinate" ? id.startsWith("coordinate:") : id.includes(":" + trainer + ":")))))
    .map(id => snapshot.schedules[id]).filter(r => r.nextReviewAt)
    .sort((a, b) => a.nextReviewAt!.localeCompare(b.nextReviewAt!));
  const shown = rows.filter(r => status === "all" || r.status === status);
  return <section>
    <h2>Scheduled reviews</h2>
    <p>One answer can cover multiple reviews. These are suggestions. Time changes review status without reducing mastery. Due means the exact deadline, overdue begins a millisecond later.</p>
    <div className={styles.filters}>
      <label>Direct trainer targets<select value={trainer} onChange={e => setTrainer(e.target.value)}>
        <option value="all">All profiles in scope</option>
        {(["coordinate", "readExecute", "observeWrite"] as const).map(k => <option key={k} value={k}>{exercises[k]}</option>)}
      </select></label>
      <label>Review dimension<select value={kind} onChange={e => setKind(e.target.value)}>
        <option value="all">All dimensions</option>
        {[...new Set(ids.map(dimension))].map(k => <option key={k}>{k}</option>)}
      </select></label>
      <label>Review status<select value={status} onChange={e => setStatus(e.target.value)}>
        <option value="all">All scheduled</option>
        {["due", "overdue", "upcoming"].map(s => <option key={s} value={s}>{s} ({rows.filter(r => r.status === s).length})</option>)}
      </select></label>
    </div>
    <p>{["due", "overdue", "upcoming"].map(s => rows.filter(r => r.status === s).length + " " + s).join(" · ")}</p>
    {!shown.length && <p>No matching reviews.</p>}
    {shown.slice(0, limit).map(r => <div className={styles.row} key={r.id}>
      <button onClick={() => {
        inspect(r.id);
        document.getElementById("skill-picker")?.focus();
      }}>{label(r.id)}</button>
      <span>{r.status} · {date(r.nextReviewAt)} · Streak {r.successfulReviewStreak}</span>
    </div>)}
    {shown.length > limit && <button onClick={() => setLimit(limit + 8)}>More reviews</button>}
  </section>;
}
