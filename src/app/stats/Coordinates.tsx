import { useMemo, useState, type KeyboardEvent } from "react";
import type { Square } from "chess.js";
import type { Overview } from "@/lib/training/overview";
import {
  coordinateStats, files, ranks, heatBand, orderFor, scales, type CoordinateStats, type Metric, type Scope,
} from "@/lib/training/coordinateStats";
import shared from "./stats.module.css";
import styles from "./coordinates.module.css";

type Summary = CoordinateStats["combined"]["overall"];
const percent = (value: number | null) => value === null ? "—" : Number((value * 100).toFixed(1)) + "%";
const time = (ms: number | null) => ms === null ? "—" : (ms / 1000).toFixed(2) + " s";
const scopes = { combined: "Combined", white: "White", black: "Black" };

function cellValue(summary: Summary, metric: Metric) {
  if (!summary.attempts) return "—";
  if (metric === "accuracy") return Math.round(summary.accuracy! * 100) + "%";
  if (metric === "attempts") return summary.attempts > 999 ? "999+" : summary.attempts;
  const ms = summary.averageCorrectMs;
  return ms === null ? "n/a" : ms >= 10000 ? "10+" : (ms / 1000).toFixed(1);
}

function Heatmap({ stats, scope, metric, selected, select }: {
  stats: CoordinateStats; scope: Scope; metric: Metric; selected: Square; select: (s: Square) => void;
}) {
  const scale = scales[metric];
  const timing = metric === "averageCorrectMs";
  return <div className={styles.map}>
    <SquareGrid {...{ scope, selected, select }} label={scale.label} cell={square => {
      const s = stats[scope].squares[square];
      const description = !s.attempts ? "Unpracticed" : s.attempts + " attempts, " +
        percent(s.accuracy) + " accuracy, " + (s.averageCorrectMs === null ? "no correct time" : time(s.averageCorrectMs) + " average correct time");
      return { description, band: heatBand(s, metric), value: cellValue(s, metric) };
    }} />
    <ul className={styles.legend} aria-label={scale.label + " legend"}>
      {scale.labels.map((label, i) => <li key={label}><i data-band={timing ? 3 - i : i} />{label}</li>)}
      <li>— Unpracticed</li>{timing && <li>n/a No correct time</li>}
    </ul>
    <p id="map-help">Select a square to inspect it. Use arrow keys to move and Enter to select.</p>
  </div>;
}

export function SquareGrid({ scope, selected, select, label, cell }: {
  scope: Scope; selected?: Square; select: (s: Square) => void; label: string;
  cell: (s: Square) => { description: string; band: string | number; value: string | number };
}) {
  const order = orderFor(scope);
  const [focus, setFocus] = useState<Square>(selected ?? order[0]);
  function move(event: KeyboardEvent<HTMLButtonElement>, i: number) {
    const row = i - i % 8;
    const keys: Record<string, number> = {
      ArrowUp: i - 8, ArrowDown: i + 8, ArrowRight: Math.min(row + 7, i + 1),
      ArrowLeft: Math.max(row, i - 1), Home: row, End: row + 7,
    };
    if (!Object.hasOwn(keys, event.key)) return;
    event.preventDefault();
    const next = event.currentTarget.parentElement?.children.item(keys[event.key]);
    if (next instanceof HTMLButtonElement) next.focus();
  }
  return <div className={styles.board} role="group" aria-label={label + " by square"} aria-describedby="map-help">
      {order.map((square, i) => {
        const { description, band, value } = cell(square);
        return <button key={square} type="button" data-square={square} data-band={band}
          aria-pressed={square === selected} aria-label={square + ", " + description}
          tabIndex={focus === square ? 0 : -1} onFocus={() => setFocus(square)}
          onKeyDown={event => move(event, i)} onClick={() => { setFocus(square); select(square); }}>
          <span>{square}</span><strong>{value}</strong>
        </button>;
      })}
  </div>;
}

function PerformanceTable({ label, rows }: { label: string; rows: [string, Summary][] }) {
  return <table aria-label={label}>
    <thead><tr><th>{label}</th><th>Attempts</th><th>Accuracy</th><th>Avg. correct</th></tr></thead>
    <tbody>{rows.map(([name, s]) => <tr key={name}>
      <th scope="row">{name}</th><td>{s.attempts}</td><td>{percent(s.accuracy)}</td><td>{time(s.averageCorrectMs)}</td>
    </tr>)}</tbody>
  </table>;
}

function Inspection({ stats, selected, scope }: { stats: CoordinateStats; selected: Square; scope: Scope }) {
  const data = stats[scope];
  const s = data.squares[selected];
  const recent = s.recent.filter(Boolean).length;
  const mistakes = data.confusions.filter(c => c.target === selected).slice(0, 3);
  return <div className={styles.inspector} role="region" aria-label="Square inspection" aria-live="polite">
    <div className={shared.row}>
      <h3>{selected} · {scopes[scope]}</h3>
      <small>{!s.attempts ? "Unpracticed" : s.attempts < 5 ? "Limited evidence" : null}</small>
    </div>
    <dl>
      <div><dt>Attempts</dt><dd>{s.attempts}</dd></div>
      <div><dt>Accuracy</dt><dd>{percent(s.accuracy)}</dd></div>
      <div><dt>Correct</dt><dd>{s.correct}</dd></div>
      <div><dt>Incorrect</dt><dd>{s.incorrect}</dd></div>
      <div><dt>Avg. correct</dt><dd>{time(s.averageCorrectMs)}</dd></div>
      <div><dt>Median correct</dt><dd>{time(s.medianCorrectMs)}</dd></div>
    </dl>
    {s.attempts > 0 && <>
      <p>Recent · {recent} of the last {s.recent.length} correct</p>
      <p>Last practiced · <time dateTime={s.lastAttemptAt}>{new Date(s.lastAttemptAt!).toLocaleString()}</time></p>
      {mistakes.length > 0 && <p>Selected instead · {mistakes.map(m => m.selected + " × " + m.count).join(", ")}</p>}
    </>}
    <h4>Both views · selected dates</h4>
    <PerformanceTable label="View" rows={[["White", stats.white.squares[selected]], ["Black", stats.black.squares[selected]]]} />
  </div>;
}

export function Coordinates({ sessions, scope, setScope, metric, setMetric }: Pick<Overview, "sessions"> & {
  scope: Scope; setScope: (value: Scope) => void; metric: Metric; setMetric: (value: Metric) => void;
}) {
  const stats = useMemo(() => coordinateStats(sessions.flatMap(s => s.answers)), [sessions]);
  const data = stats[scope];
  const [selected, setSelected] = useState<Square>(() => data.missed[0] ??
    orderFor(scope).find(s => data.squares[s].attempts) ?? "a8");
  return <>
    <div className={shared.filters}>
      <label>Orientation
        <select value={scope} onChange={e => setScope(e.target.value as Scope)}>
          {Object.entries(scopes).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
      <label>Heatmap metric
        <select value={metric} onChange={e => setMetric(e.target.value as Metric)}>
          {Object.entries(scales).map(([id, scale]) => <option key={id} value={id}>{scale.label}</option>)}
        </select>
      </label>
    </div>
    <h2>Coordinate Recognition</h2>
    {data.overall.attempts === 0 && <p role="status">No coordinate answers in this view.</p>}
    <p>{data.overall.attempts} attempts · {data.practiced} practiced · {64 - data.practiced} unpracticed</p>
    <div className={styles.coverage}>
      <progress aria-label="Square coverage" value={data.practiced} max={64} />
      <strong>{percent(data.practiced / 64)} coverage</strong>
    </div>
    <div className={styles.layout}>
      <Heatmap {...{ stats, metric, scope, selected }} select={setSelected} />
      <Inspection {...{ stats, scope, selected }} />
    </div>
    <section>
      <h2>Orientation comparison</h2>
      <p>All targets in the selected dates. Small samples can vary widely.</p>
      <PerformanceTable label="Orientation" rows={[["White", stats.white.overall], ["Black", stats.black.overall]]} />
    </section>
    <section>
      <h2>Most frequent mistakes</h2>
      {data.missed.length ? <div className={styles.columns}>
        <table>
          <thead><tr><th>Target</th><th>Misses</th><th>Attempts</th></tr></thead>
          <tbody>{data.missed.slice(0, 5).map(t => <tr key={t}><th scope="row">{t}</th>
            <td>{data.squares[t].incorrect}</td><td>{data.squares[t].attempts}</td></tr>)}</tbody>
        </table>
        <table>
          <thead><tr><th>Target → Selected</th><th>Count</th></tr></thead>
          <tbody>{data.confusions.slice(0, 5).map(c => <tr key={c.target + c.selected}>
            <th scope="row">{c.target} → {c.selected}</th><td>{c.count}</td></tr>)}</tbody>
        </table>
      </div> : <p>No mistakes recorded in this view.</p>}
    </section>
    <section>
      <h2>Files and ranks</h2>
      <p>Average times use correct answers only. A dash means no data.</p>
      <div className={styles.columns}>
        <PerformanceTable label="File" rows={files.map(f => [f, data.files[f]])} />
        <PerformanceTable label="Rank" rows={ranks.map(r => [r, data.ranks[r]])} />
      </div>
    </section>
  </>;
}
