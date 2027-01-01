import type { TrainingAttempt, TrainingSession } from "../storage.ts";
import { addAnswer, emptySummary } from "./statistics.ts";
import { strategies, strategyNames } from "./coordinate.ts";

export const exercises = {
  coordinate: "Coordinate Recognition",
  readExecute: "Read & Execute",
  observeWrite: "Observe & Write",
  unknown: "Notation · direction unknown",
};
export type Exercise = keyof typeof exercises;
export type Period = 7 | 30 | "all";
const dayMs = 86400000;

// Local calendar dates represented by UTC day numbers, independent of DST.
export function day(time: Date) {
  return Date.UTC(time.getFullYear(), time.getMonth(), time.getDate()) / dayMs;
}

export function exerciseOf(answer: TrainingAttempt): Exercise {
  if (answer.mode === "coordinate") return "coordinate";
  return "writing" in answer ? answer.writing.direction : answer.execution?.direction ?? "unknown";
}

function timeOrder(a: TrainingAttempt, b: TrainingAttempt) {
  return a.attemptedAt.localeCompare(b.attemptedAt) || a.id.localeCompare(b.id);
}

export function indexHistory({ sessions, attempts }: { sessions: TrainingSession[]; attempts: TrainingAttempt[] }) {
  const grouped = new Map<string, TrainingAttempt[]>();
  const seen = new Set<string>();
  for (const a of attempts) {
    if (seen.has(a.id)) continue;
    seen.add(a.id);
    const group = grouped.get(a.sessionId) ?? [];
    group.push(a);
    grouped.set(a.sessionId, group);
  }
  const unique = new Map(sessions.map(s => [s.id, s]));
  for (const id of grouped.keys()) if (!unique.has(id)) throw new Error("Missing session");
  return [...unique.values()].sort((a, b) =>
    b.startedAt.localeCompare(a.startedAt) || b.id.localeCompare(a.id)).map(session => {
    const answers = (grouped.get(session.id) ?? []).sort(timeOrder);
    const first = answers[0];
    const exercise = session.mode === "coordinate" ? "coordinate" : session.practice?.direction ??
      (first ? exerciseOf(first) : "unknown");
    const uniform = answers.every(a => exerciseOf(a) === exercise);
    const observed = first?.selection?.strategy;
    const strategy = session.practice?.strategy ??
      (observed && strategies.includes(observed) && answers.every(a => a.selection?.strategy === observed) ? observed : null);
    const levels = new Set(answers.flatMap(a => {
      const meta = a.mode === "notation" && ("writing" in a ? a.writing : a.execution);
      return meta ? [meta.difficulty] : [];
    }));
    return {
      session, answers, exercise: uniform ? exercise : null,
      strategy: strategy ? strategyNames[strategy] : null,
      observedLevels: [...levels],
      durationMs: session.endedAt ? Date.parse(session.endedAt) - Date.parse(session.startedAt) : null,
    };
  });
}

export function totals() {
  return { ...emptySummary(), correctMs: 0, averageCorrectMs: null as number | null };
}

export function include(summary: ReturnType<typeof totals>, answer: TrainingAttempt) {
  Object.assign(summary, addAnswer(summary, answer));
  if (answer.correct) {
    summary.correctMs += answer.responseMs;
    summary.averageCorrectMs = summary.correctMs / summary.correct;
  }
}

export function overview(history: ReturnType<typeof indexHistory>, period: Period, exercise: Exercise | "all", now: Date) {
  const today = day(now);
  const from = period === "all" ? -Infinity : today - period + 1;
  const until = now.toISOString();
  const overall = totals();
  const byExercise = { coordinate: totals(), readExecute: totals(), observeWrite: totals(), unknown: totals() };
  const daily = new Map<number, { attempts: number; correct: number }>();
  let earliest = today;
  let completed = 0, abandoned = 0, active = 0;
  let durationMs: number | null = null;
  const sessions = [];
  for (const item of history) {
    const { session } = item;
    if (session.startedAt > until) continue;
    const included = day(new Date(session.startedAt)) >= from && (exercise === "all" || exercise === item.exercise);
    if (included) {
      if (session.status === "completed") completed++;
      else if (session.status === "abandoned") abandoned++;
      else active++;
      if (item.durationMs !== null) durationMs = (durationMs ?? 0) + item.durationMs;
    }
    const summary = totals();
    const answers = [];
    for (const answer of item.answers) {
      const key = exerciseOf(answer);
      if (answer.attemptedAt > until || (exercise !== "all" && exercise !== key)) continue;
      const date = day(new Date(answer.attemptedAt));
      if (date < from) continue;
      answers.push(answer);
      include(summary, answer);
      include(overall, answer);
      include(byExercise[key], answer);
      const point = daily.get(date) ?? { attempts: 0, correct: 0 };
      point.attempts++;
      point.correct += Number(answer.correct);
      daily.set(date, point);
      earliest = Math.min(earliest, date);
    }
    if (included || answers.length) sessions.push({ ...item, answers, summary, included });
  }

  const start = period === "all" ? earliest : from;
  const width = Math.ceil((today - start + 1) / 30);
  const points = Array.from({ length: Math.ceil((today - start + 1) / width) }, (_, i) => ({
    start: (start + i * width) * dayMs, end: Math.min(today, start + (i + 1) * width - 1) * dayMs,
    attempts: 0, correct: 0,
  }));
  for (const [date, counts] of daily) {
    const point = points[Math.floor((date - start) / width)];
    point.attempts += counts.attempts;
    point.correct += counts.correct;
  }
  const series = points.map(p => ({ ...p, accuracy: p.attempts ? p.correct / p.attempts : null }));
  return { overall, completed, abandoned, active, durationMs, sessions, byExercise, series };
}

export type Overview = ReturnType<typeof overview>;
