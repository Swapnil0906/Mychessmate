import { useMemo, useState } from "react";
import type { BoardOrientation } from "@/lib/storage";
import { strategies, strategyNames } from "@/lib/training/coordinate";
import type { Projection } from "@/lib/training/masteryProjection";
import { buckets, candidates, compareStrategies, diagnostics, label, title, type Trainer } from "@/lib/training/masteryStats";
import { levels, type Difficulty } from "@/lib/training/notation/moves";
import { exercises, type Exercise, type Overview } from "@/lib/training/overview";
import { selectionV1, type SelectionSnapshot } from "@/lib/training/selection";
import styles from "./stats.module.css";

const trainers = ["coordinate", "readExecute", "observeWrite"] as const;
const percent = (n: number) => Number(n.toFixed(1)) + "%";
const names = { ...strategyNames, unknown: "Unknown strategy" };

export function StrategyInsights({ snapshot, sessions, report }: {
  snapshot: SelectionSnapshot; sessions: Overview["sessions"]; report: Projection;
}) {
  const [trainer, setTrainer] = useState<Trainer>("coordinate");
  const [orientation, setOrientation] = useState<BoardOrientation>("white");
  const [level, setLevel] = useState<Difficulty>("beginner");
  const [exercise, setExercise] = useState<Exercise | "all">("all");
  const [limit, setLimit] = useState(5);
  const options = candidates(trainer, orientation, level);
  const { groups, unexplored, available, weights } = diagnostics(snapshot, options);
  const history = useMemo(() => compareStrategies(sessions, report.reviewsByAnswer, exercise),
    [sessions, report, exercise]);
  return <>
    <section>
      <h2>How strategies choose</h2>
      <p>Standard draws randomly from the original practice pools. Adaptive balances four goals. Weakness Focus favors established difficulties. Scheduled Review favors ready reviews.</p>
      <p>Preview a first draw using lifetime evidence. Mixed resolves to one board view or difficulty at a time. These controls leave your trainer settings unchanged.</p>
      <div className={styles.filters}>
        <label>Preview trainer<select value={trainer} onChange={e => setTrainer(e.target.value as Trainer)}>
          {trainers.map(k => <option key={k} value={k}>{exercises[k]}</option>)}
        </select></label>
        {trainer === "coordinate" ? <label>Preview orientation<select value={orientation} onChange={e => setOrientation(e.target.value as BoardOrientation)}>
          <option value="white">White</option><option value="black">Black</option>
        </select></label> : <label>Preview difficulty<select value={level} onChange={e => setLevel(e.target.value as Difficulty)}>
          {levels.map(k => <option key={k} value={k}>{title(k)}</option>)}
        </select></label>}
      </div>
      <p>{options.length} candidate skills · {unexplored} unexplored. Unavailable groups share their weight among eligible groups in proportion to the configured weights.</p>
      <p>{buckets.map(b => title(b) + " " + groups[b]).join(" · ")}</p>
      {available.length === 1 && <p>Only {available[0]} is available. All three adaptive strategies draw from the same group.</p>}
      {!groups.weakness && <p>No eligible weaknesses here. Weak skills need {selectionV1.minimumConfidence}% confidence. A ready review takes priority even with limited evidence.</p>}
      {!groups.review && <p>No eligible review is due for these settings.</p>}
      <p>Orientation, exercise, difficulty and recent square exclusions can narrow the pool. If a legal notation target cannot be generated, a same-level substitute may appear.</p>
      <table aria-label="Strategy probabilities">
        <thead><tr><th>Goal</th>{weights.map(w => <th key={w.strategy}>{strategyNames[w.strategy]}</th>)}</tr></thead>
        <tbody>{buckets.map(b => <tr key={b}><th scope="row">{title(b)}</th>
          {weights.map(w => <td key={w.strategy}>{percent(w.configured[b])}<br /><strong>→ {percent(w.effective[b])}</strong></td>)}
        </tr>)}</tbody>
      </table>
      <small>Configured → effective for this preview. Each draw is random. The percentages are not quotas or historical probabilities.</small>
    </section>
    <section>
      <h2>Recorded strategy history</h2>
      <p>Selected dates · Sessions count by start date, answers by submission. Weakness practice can lower immediate accuracy by selecting harder questions. These records cannot establish which strategy teaches faster.</p>
      <div className={styles.filters}><label>History exercise<select value={exercise} onChange={e => setExercise(e.target.value as Exercise | "all")}>
        <option value="all">All exercises</option>
        {trainers.map(k => <option key={k} value={k}>{exercises[k]}</option>)}
      </select></label></div>
      <p>Review outcomes count directly selectable skills answered at or after their deadline, regardless of strategy. A single answer can cover several.</p>
      {[...strategies, "unknown" as const].map(key => {
        const g = history.groups.get(key)!;
        if (key === "unknown" && !g.sessions && !g.attempts) return null;
        const recorded = g.attempts - g.unknown;
        return <div className={styles.analysis} key={key}>
          <strong>{names[key]}</strong>
          <p>Sessions {g.sessions} · Attempts {g.attempts} · Accuracy {g.accuracy === null ? "—" : percent(g.accuracy * 100)}
            {" · "}Average correct {g.averageCorrectMs === null ? "—" : (g.averageCorrectMs / 1000).toFixed(2) + " s"}</p>
          {!!g.attempts && g.attempts < 5 && <p>Limited evidence</p>}
          {!!g.reviewed && <p>Successful skill reviews · {g.successful} / {g.reviewed}</p>}
          {!!g.unknown && <p>Missing selection details · {g.unknown}</p>}
          {key !== "standard" && recorded > 0 && <>
            <p>Recorded requests · {recorded} of {g.attempts} answers</p>
            {buckets.map(b => <div key={b} className={styles.row}><span>{title(b)}</span>
              <span>{g.distribution[b]} · {percent(g.distribution[b] * 100 / recorded)}</span></div>)}
            <p>Substitutions within those requests · {g.substitutions}</p>
          </>}
        </div>;
      })}
      <h3>Recorded targets by session</h3>
      <p>Counts describe requests. A mismatch shows a substitution when actual targets are known. Generator retries are unavailable.</p>
      {!history.details.length && <p>No recorded adaptive requests in this period.</p>}
      {history.details.slice(0, limit).map(d => <details key={d.session.id}>
        <summary>{names[d.key]} · {new Date(d.session.startedAt).toLocaleString()} · {d.examples.length} recorded</summary>
        <p>{buckets.map(b => title(b) + " " + d.distribution[b]).join(" · ")}</p>
        <p>Substitutions {d.substitutions} · Missing {d.unknown}</p>
        <Requests examples={d.examples} />
      </details>)}
      {history.details.length > limit && <button onClick={() => setLimit(limit + 5)}>More sessions</button>}
    </section>
  </>;
}

function Requests({ examples }: { examples: ReturnType<typeof compareStrategies>["details"][number]["examples"] }) {
  const [limit, setLimit] = useState(8);
  return <>
    {examples.slice(0, limit).map(e => <div className={styles.analysis} key={e.id}>
      <p>{title(e.bucket)} requested · {label(e.requested)}</p>
      <p>{e.matched ? "Practiced" : e.actual.length ? "Substitute" : "Actual unknown"} · {e.actual.map(label).join(", ")}</p>
    </div>)}
    {limit < examples.length && <button onClick={() => setLimit(limit + 8)}>More requests</button>}
  </>;
}
