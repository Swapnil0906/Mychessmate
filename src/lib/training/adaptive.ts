import type { TrainingAttempt } from "../storage.ts";
import { assessSkills, type MasteryAssessment } from "./mastery.ts";
import { collectReviews, reviewSchedules, type ScheduleState } from "./scheduler.ts";
import { buildSkillProfiles } from "./skillProfiles.ts";
import { skillIds, skillsFor, type SkillId } from "./skills.ts";
import type { Bucket, SelectionSnapshot, WeightedStrategy } from "./selection.ts";

export interface SelectionRecord {
  strategy: WeightedStrategy;
  bucket: Bucket;
  targetSkill: SkillId;
  version: string;
}

interface Change {
  before: number | null;
  after: number | null;
  reviews: number;
  correct: number;
}

export interface AdaptiveState {
  schedule: ScheduleState;
  mastery: Record<SkillId, MasteryAssessment>;
  changes: Map<SkillId, Change>;
}

export function selectable(id: SkillId) {
  return id.startsWith("coordinate:square:") && id.includes(":orientation:") ||
    id.startsWith("notation:direction:") && (id.includes(":category:") || id.includes(":piece:"));
}

// Keep each assessment as it is produced by the chronological scheduler.
// This avoids re-sorting lifetime timing samples just to refresh the selector.
export function reconstruct(rows: Iterable<unknown>, session: string, previous?: AdaptiveState): AdaptiveState {
  const mastery = { ...previous?.mastery ?? assessSkills(buildSkillProfiles([])) };
  const changes = new Map(previous?.changes);
  const schedule = collectReviews(rows, previous?.schedule, (assessment, sessionId, reviewed, correct) => {
    const { id } = assessment;
    if (sessionId === session && selectable(id)) {
      const old = changes.get(id);
      changes.set(id, {
        before: old ? old.before : mastery[id].mastery, after: assessment.mastery,
        reviews: (old?.reviews ?? 0) + Number(reviewed),
        correct: (old?.correct ?? 0) + Number(reviewed && correct),
      });
    }
    mastery[id] = assessment;
  });
  return { schedule, mastery, changes };
}

export function selectionSnapshot(state: AdaptiveState, wall: number): SelectionSnapshot {
  const profiles = {} as Record<SkillId, { practiced: boolean; lastAttemptAt: string | null }>;
  for (const id of skillIds) {
    const m = state.mastery[id];
    profiles[id] = { practiced: m.attempts > 0, lastAttemptAt: m.lastAttemptAt };
  }
  // A backwards clock must not query a schedule before the last accepted row.
  const last = state.schedule.history.last;
  const asOfMs = last ? Math.max(wall, Date.parse(last.attemptedAt)) : wall;
  return { asOfMs, profiles, mastery: state.mastery,
    schedules: reviewSchedules(state.schedule, new Date(asOfMs).toISOString()) };
}

const pieces: Record<string, string> = { k: "king", q: "queen", r: "rook", b: "bishop", n: "knight", p: "pawn" };
function label(id: SkillId) {
  const parts = id.split(":");
  if (parts[0] === "coordinate") return parts[2] + " (" + parts[4] + ")";
  const value = parts[4];
  return pieces[value] ?? value.replace(/[A-Z]/g, c => " " + c.toLowerCase());
}

const reasons: Record<Bucket, string> = {
  weakness: "Weakness practice", review: "Scheduled review",
  exploration: "Gathering evidence", maintenance: "Maintaining variety",
};

export function adaptiveSummary(state: AdaptiveState, rows: TrainingAttempt[], strategy: WeightedStrategy) {
  const distribution = { weakness: 0, review: 0, exploration: 0, maintenance: 0, substitution: 0, unknown: 0 };
  const explanations: string[] = [];
  for (const answer of rows) {
    const selection = answer.selection;
    const actual = skillsFor(answer).filter(selectable);
    if (!selection || selection.strategy !== strategy || !Object.hasOwn(reasons, selection.bucket) ||
        !skillIds.includes(selection.targetSkill) || !selectable(selection.targetSkill)) {
      distribution.unknown++;
      explanations.push("Selection details unavailable.");
      continue;
    }
    const { bucket, targetSkill } = selection;
    const matched = actual.includes(targetSkill);
    distribution[matched ? bucket : "substitution"]++;
    const reason = reasons[bucket] + " · " + label(targetSkill);
    explanations.push(matched ? reason : reason + " requested. Same-level substitute · " + actual.map(label).join(", "));
  }
  const skills = [...state.changes].map(([id, change]) => ({ name: label(id), ...change }));
  return { distribution, explanations, skills,
    reviewed: skills.reduce((sum, s) => sum + s.reviews, 0),
    correct: skills.reduce((sum, s) => sum + s.correct, 0) };
}
