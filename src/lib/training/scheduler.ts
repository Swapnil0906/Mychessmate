import { assessSkill, masteryV1, type MasteryAssessment } from "./mastery.ts";
import { collectSkills, type ProfileState } from "./skillProfiles.ts";
import { skillIds, type SkillId } from "./skills.ts";
import { checkTime } from "./validation.ts";

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
type Classification = MasteryAssessment["classification"];

export const schedulerV1 = Object.freeze({
  version: "1.0.0",
  mastery: masteryV1,
  baseMs: Object.freeze({
    Unexplored: 0, Learning: 10 * minute, Weak: 30 * minute, Developing: 6 * hour,
    Proficient: day, Strong: 3 * day, Mastered: 7 * day,
  } satisfies Record<Classification, number>),
  growth: 1.5, maximumMs: 30 * day,
  mistakeFactor: 0.25, mistakeMinimumMs: 10 * minute, mistakeMaximumMs: day,
});

export function reviewIntervalMs(level: Classification, correct: boolean, streak: number): number {
  if (!Number.isSafeInteger(streak) || streak < 0) throw new RangeError("Invalid review streak");
  const m = schedulerV1;
  const base = m.baseMs[level];
  if (level === "Unexplored") return 0;
  if (!correct) return Math.max(m.mistakeMinimumMs, Math.min(m.mistakeMaximumMs, base * m.mistakeFactor));
  return Math.ceil(Math.min(m.maximumMs, base * m.growth ** streak));
}

interface Review {
  readonly lastAttemptAt: string;
  readonly lastScheduledReviewAt: string | null;
  readonly successfulReviewStreak: number;
  readonly intervalMs: number;
  readonly nextReviewMs: number;
  readonly limitations: MasteryAssessment["limitations"];
}

export interface ScheduleState {
  readonly history: ProfileState;
  readonly reviews: ReadonlyMap<SkillId, Review>;
}

export interface ReviewSchedule {
  id: SkillId;
  modelVersion: string;
  lastAttemptAt: string | null;
  lastScheduledReviewAt: string | null;
  successfulReviewStreak: number;
  intervalMs: number;
  nextReviewAt: string | null;
  status: "unexplored" | "upcoming" | "due" | "overdue";
  overdueMs: number;
  limitations: MasteryAssessment["limitations"];
}

function advance(previous: Review | undefined, at: string, correct: boolean, assessment: MasteryAssessment): Review {
  const time = Date.parse(at);
  const scheduled = previous !== undefined && time >= previous.nextReviewMs;
  const successfulReviewStreak = correct ? (previous?.successfulReviewStreak ?? 0) + Number(scheduled) : 0;
  const intervalMs = reviewIntervalMs(assessment.classification, correct, successfulReviewStreak);
  const nextReviewMs = time + intervalMs;
  const { limitations } = assessment;
  // Early hits keep the appointment. An early miss may only pull it forward.
  if (previous && !scheduled && (correct || nextReviewMs >= previous.nextReviewMs)) {
    return { ...previous, lastAttemptAt: at, successfulReviewStreak, limitations };
  }
  return {
    lastAttemptAt: at, lastScheduledReviewAt: scheduled ? at : previous?.lastScheduledReviewAt ?? null,
    successfulReviewStreak, intervalMs, nextReviewMs, limitations,
  };
}

/** Replay committed attempts once, or append a chronological batch to an in-memory state. */
export function collectReviews(rows: Iterable<unknown>, previous?: ScheduleState,
  visit?: (assessment: MasteryAssessment, sessionId: string, reviewed: boolean, correct: boolean, attemptId: string) => void,
): ScheduleState {
  const reviews = new Map(previous?.reviews);
  const history = collectSkills(rows, previous?.history, (profile, at, correct, sessionId) => {
    const assessment = assessSkill(profile, schedulerV1.mastery);
    const prior = reviews.get(profile.id);
    reviews.set(profile.id, advance(prior, at, correct, assessment));
    visit?.(assessment, sessionId, !!prior && Date.parse(at) >= prior.nextReviewMs, correct, profile.recent.at(-1)!.id);
  });
  return { history, reviews };
}

/** Evaluate time only against a history prefix ending at or before asOf. */
export function reviewSchedules(state: Pick<ScheduleState, "reviews"> & { history: Pick<ProfileState, "last"> },
  asOf: string): Readonly<Record<SkillId, ReviewSchedule>> {
  checkTime(asOf);
  if (state.history.last && state.history.last.attemptedAt > asOf) {
    throw new RangeError("Rebuild from attempts through the requested timestamp");
  }
  const now = Date.parse(asOf);
  const schedules = {} as Record<SkillId, ReviewSchedule>;
  for (const id of skillIds) {
    const review = state.reviews.get(id);
    const elapsed = review ? now - review.nextReviewMs : 0;
    schedules[id] = {
      id, modelVersion: schedulerV1.version,
      lastAttemptAt: review?.lastAttemptAt ?? null,
      lastScheduledReviewAt: review?.lastScheduledReviewAt ?? null,
      successfulReviewStreak: review?.successfulReviewStreak ?? 0,
      intervalMs: review?.intervalMs ?? 0,
      nextReviewAt: review ? new Date(review.nextReviewMs).toISOString() : null,
      status: !review ? "unexplored" : elapsed < 0 ? "upcoming" : elapsed === 0 ? "due" : "overdue",
      overdueMs: Math.max(0, elapsed),
      limitations: review?.limitations ?? [],
    };
  }
  return schedules;
}
