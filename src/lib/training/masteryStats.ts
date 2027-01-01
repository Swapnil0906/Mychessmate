import type { Square } from "chess.js";
import type { BoardOrientation, TrainingAttempt } from "../storage.ts";
import { selectable } from "./adaptive.ts";
import { strategies } from "./coordinate.ts";
import type { Difficulty } from "./notation/moves.ts";
import { exerciseOf, include, totals, type Exercise, type Overview } from "./overview.ts";
import { notationCandidates, priority, selectionV1, type Bucket, type SelectionSnapshot, type Strategy } from "./selection.ts";
import { skillIds, skillsFor, type SkillId } from "./skills.ts";

export type Trainer = Exclude<Exercise, "unknown">;
export type Scope = "overall" | "coordinate" | "notation";
export const tracked = skillIds.filter(id => id.includes(":"));
const trackedIds = new Set(tracked);
export const buckets = Object.keys(selectionV1.probabilities.adaptive) as Bucket[];
const empty = () => ({ weakness: 0, review: 0, exploration: 0, maintenance: 0 });
const pieces: Record<string, string> = { k: "King", q: "Queen", r: "Rook", b: "Bishop", n: "Knight", p: "Pawn" };
export const title = (s: string) => s[0].toUpperCase() + s.slice(1).replace(/[A-Z]/g, c => " " + c.toLowerCase());
export function dimension(id: SkillId) {
  const [mode, kind, , sub] = id.split(":");
  return [mode, kind, sub].filter(Boolean).map(title).join(" · ");
}
export function label(id: SkillId) {
  const [mode, kind, first, sub, second] = id.split(":");
  const name = (key: string, value: string) => key === "piece" ? pieces[value] :
    key === "square" ? value : key === "direction" ? value === "readExecute" ? "Read & Execute" : "Observe & Write" :
    key === "rank" || key === "file" ? title(key) + " " + value : title(value);
  return (mode === "coordinate" ? "Coordinates" : "Notation") + " · " + name(kind, first) +
    (sub ? " · " + name(sub, second) : "");
}
export function squareSkill(square: Square, view: BoardOrientation | "combined"): SkillId {
  return view === "combined" ? `coordinate:square:${square}` : `coordinate:square:${square}:orientation:${view}`;
}

export function catalog(snapshot: SelectionSnapshot, scope: Scope) {
  const ids = tracked.filter(id => scope === "overall" || id.startsWith(scope + ":"));
  const counts = { Unexplored: 0, Learning: 0, Weak: 0, Developing: 0, Proficient: 0, Strong: 0, Mastered: 0 };
  const targets = new Set<SkillId>();
  for (const id of ids) {
    counts[snapshot.mastery[id].classification]++;
    if (selectable(id) && priority(id, snapshot)[0] === "weakness") targets.add(id);
  }
  return { ids, counts, targets, practiced: ids.length - counts.Unexplored };
}

export function candidates(trainer: Trainer, orientation: BoardOrientation, difficulty: Difficulty) {
  return trainer === "coordinate"
    ? tracked.filter(id => selectable(id) && id.startsWith("coordinate:") && id.endsWith(":" + orientation))
    : notationCandidates(trainer, difficulty).map(c => c.id);
}

export function diagnostics(snapshot: SelectionSnapshot, ids: SkillId[]) {
  const groups = empty();
  let unexplored = 0;
  for (const id of ids) {
    groups[priority(id, snapshot)[0]]++;
    if (!snapshot.profiles[id].practiced) unexplored++;
  }
  const available = buckets.filter(b => groups[b]);
  const weights = Object.entries(selectionV1.probabilities).map(([strategy, configured]) => {
    const total = available.reduce((n, b) => n + configured[b], 0);
    const effective = empty();
    for (const b of available) effective[b] = 100 * configured[b] / total;
    return { strategy: strategy as Strategy, configured, effective };
  });
  return { groups, unexplored, available, weights };
}

type Group = ReturnType<typeof totals> & {
  sessions: number; distribution: ReturnType<typeof empty>; substitutions: number;
  unknown: number; reviewed: number; successful: number;
};
function group(): Group {
  return { ...totals(), sessions: 0, distribution: empty(), substitutions: 0, unknown: 0, reviewed: 0, successful: 0 };
}
function reason(g: Group, a: TrainingAttempt, key: Strategy | "unknown") {
  const selection = a.selection;
  if (!selection || selection.strategy !== key || !buckets.includes(selection.bucket) ||
    !trackedIds.has(selection.targetSkill) || !selectable(selection.targetSkill)) {
    if (key !== "standard") g.unknown++;
    return;
  }
  const actual = skillsFor(a).filter(selectable);
  const matched = actual.includes(selection.targetSkill);
  g.distribution[selection.bucket]++;
  if (!matched && actual.length) g.substitutions++;
  return { id: a.id, bucket: selection.bucket, requested: selection.targetSkill, actual, matched };
}

export function compareStrategies(sessions: Overview["sessions"], reviews: ReadonlyMap<string, number>,
  exercise: Exercise | "all") {
  const keys = [...strategies, "unknown"] as const;
  const groups = new Map(keys.map(key => [key, group()]));
  const details = [];
  for (const session of sessions) {
    const configured = session.session.practice?.strategy;
    const known = configured ?? (session.strategy ? session.answers[0]?.selection?.strategy : undefined);
    const key: Strategy | "unknown" = known && strategies.includes(known) ? known : "unknown";
    const counted = session.included && (exercise === "all" || session.exercise === exercise);
    if (counted) groups.get(key)!.sessions++;
    const local = { distribution: empty(), substitutions: 0, unknown: 0 };
    const examples = [];
    for (const a of session.answers) {
      if (exercise !== "all" && exerciseOf(a) !== exercise) continue;
      const recorded = a.selection?.strategy;
      const strategy = configured ?? (recorded && strategies.includes(recorded) ? recorded : "unknown");
      const g = groups.get(strategy)!;
      include(g, a);
      const n = reviews.get(a.id) ?? 0;
      g.reviewed += n;
      if (a.correct) g.successful += n;
      const example = reason(g, a, strategy);
      if (example) {
        local.distribution[example.bucket]++;
        if (!example.matched && example.actual.length) local.substitutions++;
        examples.push(example);
      } else local.unknown++;
    }
    if (examples.length) details.push({ session: session.session, key, ...local, examples } as const);
  }
  return { groups, details };
}
