import { useMemo } from "react";
import { defaultPieces } from "react-chessboard";
import { exercises, type Overview } from "@/lib/training/overview";
import { notationStats, type DirectionScope, type ViewScope, type Performance } from "@/lib/training/notationStats";
import styles from "./stats.module.css";

const names = { k: "King", q: "Queen", r: "Rook", b: "Bishop", n: "Knight", p: "Pawn" };
const title = (key: string) => key[0].toUpperCase() + key.slice(1).replace(/[A-Z]/g, c => " " + c.toLowerCase());
const percent = (value: number | null) => value === null ? "—" : Number((value * 100).toFixed(1)) + "%";
const time = (ms: number | null) => ms === null ? "—" : (ms / 1000).toFixed(2) + " s";
const evidence = (g: Performance) => !g.attempts ? "Unpracticed" : g.attempts < 5 ? "Limited evidence" : "";
const count = (g: Performance) => g.attempts === 1 ? "1 attempt" : g.attempts + " attempts";
type Detail = ReturnType<typeof notationStats>["overall"];

function Timing({ data }: { data: Performance }) {
  return <>Average {time(data.averageCorrectMs)} · Median {time(data.medianCorrectMs)}</>;
}

function Line({ data }: { data: Performance }) {
  return <><p>{count(data)} · {percent(data.accuracy)} {evidence(data)}</p>
    <p><Timing data={data} /></p></>;
}

function Recent({ data }: { data: Detail }) {
  return <p>Recent performance · {data.recentCount ? data.recentCorrect + " correct in the latest " + data.recentCount : "No answers"}</p>;
}

function Mistakes({ data }: { data: Detail }) {
  return data.mistakes.length ? <ol className={styles.mistakes}>
    {data.mistakes.map(({ exercise, expected, submitted, count }, i) =>
      <li key={i}>{exercises[exercise]} · {count}×<br />
        Expected <strong>{expected}</strong> · {exercise === "observeWrite" ? "Submitted" : "Played"}{" "}
        <bdi className={styles.submitted}>{submitted}</bdi>
      </li>)}
  </ol> : <p>No recorded mistakes in this view.</p>;
}

export function Notation({ sessions, direction, setDirection, orientation, setOrientation }: Pick<Overview, "sessions"> & {
  direction: DirectionScope; setDirection: (d: DirectionScope) => void;
  orientation: ViewScope; setOrientation: (v: ViewScope) => void;
}) {
  const stats = useMemo(() => notationStats(sessions.flatMap(s => s.answers), direction, orientation),
    [sessions, direction, orientation]);
  const g = stats.overall;
  const metrics = [
    ["Attempts", g.attempts], ["Accuracy", percent(g.accuracy)], ["Correct", g.correct], ["Incorrect", g.incorrect],
    ["Average correct", time(g.averageCorrectMs)], ["Median correct", time(g.medianCorrectMs)],
    ["Categories seen", stats.coverage + " / " + stats.categories.length],
    ["Coverage", percent(stats.coverage / stats.categories.length)],
  ];
  return <>
    <div className={styles.filters}>
      <label>Notation exercise
        <select value={direction} onChange={e => setDirection(e.target.value as DirectionScope)}>
          <option value="combined">Combined</option>
          {stats.exercises.map(({key}) => <option key={key} value={key}>{exercises[key]}</option>)}
        </select>
      </label>
      <label>Board orientation
        <select value={orientation} onChange={e => setOrientation(e.target.value as ViewScope)}>
          <option value="combined">Combined</option><option value="white">White</option><option value="black">Black</option>
        </select>
      </label>
    </div>
    <dl className={styles.metrics} aria-label="Notation summary">
      {metrics.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
    </dl>
    {!g.attempts ? <p role="status">No notation answers in this view.</p> :
      <><Recent data={g} />{g.attempts < 5 && <p>Limited evidence</p>}</>}
    {!!stats.unknown && <p>Legacy answers missing exercise, category, piece and difficulty details · {stats.unknown}. Coverage counts recorded categories only.</p>}
    <p>Times include correct answers only. A dash means unavailable. Limited evidence means 1–4 attempts.</p>
    <section>
      <h2>Exercise comparison</h2>
      <p>Both exercises for the selected board orientation. Executing a move and writing SAN take different kinds of effort. Compare times within each exercise.</p>
      <div className={styles.comparison}>{stats.exercises.map(row =>
        <div key={row.key}><strong>{exercises[row.key]}</strong><Line data={row} /></div>)}</div>
    </section>
    <section>
      <h2>Board orientation</h2>
      <p>Both board views for the selected exercise, regardless of whose turn it was.</p>
      <div className={styles.comparison}>{stats.orientations.map(row =>
        <div key={row.key}><strong>{title(row.key)}</strong><Line data={row} /></div>)}</div>
    </section>
    <section>
      <h2>Recorded mistakes</h2>
      <p>Up to five most frequent answer pairs per view. Equivalent written forms share a count with one recorded example.</p>
      <Mistakes data={g} />
    </section>
    <section aria-label="Notation categories">
      <h2>Notation categories</h2>
      <p>A move can appear in several categories. Each answer counts once overall. Open a category for recent results and mistakes.</p>
      {stats.categories.map(row => <details className={styles.analysis} key={row.key}>
        <summary><strong>{title(row.key)}</strong>
          <span>{count(row)} · {percent(row.accuracy)} {evidence(row)}</span>
          <small>{row.correct} correct · {row.incorrect} incorrect · <Timing data={row} /></small>
        </summary>
        <Recent data={row} /><Mistakes data={row} />
      </details>)}
    </section>
    <div className={styles.trends}>
      <section aria-label="Piece type">
        <h2>Piece type</h2>
        {stats.pieces.map(row => <div className={styles.analysis} key={row.key}>
          <strong><span aria-hidden="true" className={styles.piece}>
            {defaultPieces["w" + row.key.toUpperCase()]({ svgStyle: {} })}
          </span>{names[row.key]}</strong>
          <Line data={row} />
        </div>)}
      </section>
      <section aria-label="Question difficulty">
        <h2>Question difficulty</h2>
        {stats.levels.map(row => <div className={styles.analysis} key={row.key}>
          <strong>{title(row.key)}</strong><Line data={row} />
        </div>)}
      </section>
    </div>
  </>;
}
