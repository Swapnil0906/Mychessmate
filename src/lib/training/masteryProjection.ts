import type { TrainingAttempt } from "../storage.ts";
import { selectable } from "./adaptive.ts";
import { assessSkills, type MasteryAssessment } from "./mastery.ts";
import { day, type Period } from "./overview.ts";
import { collectReviews, reviewSchedules } from "./scheduler.ts";
import type { SelectionSnapshot } from "./selection.ts";
import { buildSkillProfiles } from "./skillProfiles.ts";
import { skillIds, type SkillId } from "./skills.ts";

export interface ProjectionRequest { rows: TrainingAttempt[]; now: number }
type Point = Pick<MasteryAssessment, "attempts" | "lastAttemptAt" | "rawAccuracy" | "mastery">;
type Trace = { daily: Map<number, Point>; lifetime: Map<number, Point> };

// Use the scheduler's post-answer assessments. Retain only the last observation
// per time bin, plus a small projection of the final profile and schedule.
export function projectMastery({ rows, now }: ProjectionRequest) {
  const today = day(new Date(now));
  const until = new Date(now).toISOString();
  const accepted = rows.filter(a => a.attemptedAt <= until);
  const first = accepted.reduce((earliest, a) => a.attemptedAt < earliest ? a.attemptedAt : earliest, until);
  const start = day(new Date(first));
  const width = Math.ceil((today - start + 1) / 30);
  const mastery = { ...assessSkills(buildSkillProfiles([])) };
  const traces = new Map<SkillId, Trace>();
  const reviewsByAnswer = new Map<string, number>();
  const { history, reviews } = collectReviews(accepted, undefined, (m, _, reviewed, __, attemptId) => {
    mastery[m.id] = m;
    if (reviewed && selectable(m.id)) reviewsByAnswer.set(attemptId, (reviewsByAnswer.get(attemptId) ?? 0) + 1);
    const date = day(new Date(m.lastAttemptAt!));
    const trace = traces.get(m.id) ?? { daily: new Map(), lifetime: new Map() };
    const point = { attempts: m.attempts, lastAttemptAt: m.lastAttemptAt, rawAccuracy: m.rawAccuracy, mastery: m.mastery };
    trace.lifetime.set(Math.floor((date - start) / width), point);
    if (date >= today - 29) trace.daily.set(date, point);
    traces.set(m.id, trace);
  });
  if (history.invalidRows || history.duplicateRows) throw new Error("Inconsistent statistics snapshot");
  const profiles = {} as Record<SkillId, {
    correct: number; recent: boolean[]; practiced: boolean; lastAttemptAt: string | null;
  }>;
  for (const id of skillIds) {
    const bucket = history.buckets.get(id);
    profiles[id] = {
      practiced: !!bucket, correct: bucket?.correctTimes.length ?? 0,
      recent: bucket?.recent.map(a => a.correct) ?? [], lastAttemptAt: mastery[id].lastAttemptAt,
    };
  }
  return { profiles, mastery, traces, today, reviewsByAnswer, schedule: { reviews, history: { last: history.last } } };
}
export type Projection = ReturnType<typeof projectMastery>;

export function progression(report: Projection, id: SkillId, period: Period): Point[] {
  const t = report.traces.get(id);
  if (!t) return [];
  if (period === "all") return [...t.lifetime.values()];
  return [...t.daily].filter(([date]) => date > report.today - period).map(([, point]) => point);
}

export function currentSnapshot(report: Projection, now: number): SelectionSnapshot {
  const asOfMs = Math.max(now, Date.parse(report.schedule.history.last?.attemptedAt ?? "") || 0);
  return { asOfMs, mastery: report.mastery, profiles: report.profiles,
    schedules: reviewSchedules(report.schedule, new Date(asOfMs).toISOString()) };
}
