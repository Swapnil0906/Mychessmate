import type { PerformanceMetrics, TrainingAttempt } from "../storage.ts";
import { mistakeFor, skillIds, skillsFor, type Mistake, type SkillId } from "./skills.ts";
import { checkedAttempt } from "./validation.ts";

type Sample = PerformanceMetrics["recent"][number];
type Streak = { correct: boolean; length: number };
type Recurrence = { mistake: Mistake; count: number };

export const observationCapacity = 100;
export interface SkillObservation {
  readonly correct: boolean;
  readonly responseMs: number | null;
  readonly exercise: "coordinate" | "readExecute" | "observeWrite" | null;
}

export interface SkillProfile {
  id: SkillId;
  practiced: boolean;
  attempts: number;
  correct: number;
  incorrect: number;
  accuracy: number | null;
  averageCorrectResponseMs: number | null;
  medianCorrectResponseMs: number | null;
  firstAttemptAt: string | null;
  lastAttemptAt: string | null;
  streak: Streak | null;
  recent: readonly Sample[];
  observations?: readonly SkillObservation[];
  recurringMistakes: readonly Recurrence[];
}

export interface SkillReport {
  profiles: Readonly<Record<SkillId, SkillProfile>>;
  invalidRows: number;
  duplicateRows: number;
  legacyNotationRows: number;
}

interface Bucket {
  attempts: number;
  firstAttemptAt: string;
  correctTimes: number[];
  totalCorrectMs: number;
  recent: Sample[];
  observations: SkillObservation[];
  streak: Streak;
  mistakes: Map<string, Recurrence>;
}

// Internal working history for incremental batches, never serialized to storage.
export interface ProfileState {
  readonly buckets: ReadonlyMap<SkillId, Readonly<Bucket>>;
  readonly seen: ReadonlySet<string>;
  readonly last?: Sample;
  readonly invalidRows: number;
  readonly duplicateRows: number;
  readonly legacyNotationRows: number;
}

function copyBucket(previous: Readonly<Bucket> | undefined, sample: Sample): Bucket {
  if (!previous) return {
    attempts: 0, firstAttemptAt: sample.attemptedAt, correctTimes: [], totalCorrectMs: 0,
    recent: [], observations: [], streak: { correct: sample.correct, length: 0 }, mistakes: new Map(),
  };
  return {
    ...previous, correctTimes: previous.correctTimes.slice(), recent: previous.recent.slice(),
    observations: previous.observations.slice(), mistakes: new Map(previous.mistakes),
  };
}

function compare(a: Sample, b: Sample) {
  if (a.attemptedAt !== b.attemptedAt) return a.attemptedAt < b.attemptedAt ? -1 : 1;
  return a.id === b.id ? 0 : a.id < b.id ? -1 : 1;
}

const recentLimit = 10;

// Mutate only this batch's private buckets. Existing states and caller rows are never modified.
function record(bucket: Bucket, sample: Sample, observation: SkillObservation, mistake: Mistake | null, key: string) {
  bucket.observations[bucket.attempts % observationCapacity] = observation;
  bucket.attempts++;
  bucket.streak = {
    correct: sample.correct,
    length: bucket.streak.correct === sample.correct ? bucket.streak.length + 1 : 1,
  };
  bucket.recent.push(sample);
  if (bucket.recent.length > recentLimit) bucket.recent.shift();
  if (mistake) {
    const count = (bucket.mistakes.get(key)?.count ?? 0) + 1;
    bucket.mistakes.set(key, { mistake, count });
  } else {
    bucket.correctTimes.push(sample.responseMs);
    bucket.totalCorrectMs += sample.responseMs;
  }
}

export type SkillEvidence = Pick<SkillProfile,
  "id" | "attempts" | "accuracy" | "lastAttemptAt" | "recent" | "observations">;

/** Optionally visit each affected skill immediately after an accepted observation. */
export function collectSkills(
  rows: Iterable<unknown>,
  previous?: ProfileState,
  visit?: (evidence: SkillEvidence, attemptedAt: string, correct: boolean, sessionId: string) => void,
): ProfileState {
  const valid: TrainingAttempt[] = [];
  let invalidRows = previous?.invalidRows ?? 0;
  for (const row of rows) {
    try {
      valid.push(checkedAttempt(row as TrainingAttempt));
    } catch {
      // The same validator used by storage also rejects malformed FEN and inconsistent SAN.
      invalidRows++;
    }
  }
  valid.sort(compare);
  const seen = new Set(previous?.seen);
  const buckets = new Map(previous?.buckets);
  const changed = new Map<SkillId, Bucket>();
  let last = previous?.last;
  let duplicateRows = previous?.duplicateRows ?? 0;
  let legacyNotationRows = previous?.legacyNotationRows ?? 0;
  for (const row of valid) {
    const { id, attemptedAt, correct, responseMs } = row;
    if (seen.has(id)) {
      duplicateRows++;
      continue;
    }
    if (last && compare(row, last) < 0) throw new RangeError("Out-of-order batch. Rebuild from full history.");
    seen.add(id);
    const exercise = row.mode === "coordinate" ? row.mode
      : "writing" in row ? row.writing.direction : row.execution?.direction ?? null;
    if (!exercise) legacyNotationRows++;
    const observation = Object.freeze({ correct, responseMs, exercise });
    last = { id, attemptedAt, correct, responseMs };
    const mistake = mistakeFor(row);
    const key = mistake ? JSON.stringify(mistake) : "";
    for (const skill of skillsFor(row)) {
      let bucket = changed.get(skill);
      if (!bucket) {
        bucket = copyBucket(buckets.get(skill), last);
        changed.set(skill, bucket);
        buckets.set(skill, bucket);
      }
      record(bucket, last, observation, mistake, key);
      if (visit) {
        visit({
          id: skill, attempts: bucket.attempts, accuracy: bucket.correctTimes.length / bucket.attempts,
          lastAttemptAt: attemptedAt, recent: bucket.recent.slice(), observations: chronological(bucket),
        }, attemptedAt, correct, row.sessionId);
      }
    }
  }
  return { buckets, seen, last, invalidRows, duplicateRows, legacyNotationRows };
}

export function median(values: readonly number[]): number | null {
  if (!values.length) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function chronological({ attempts, observations }: Bucket) {
  const start = attempts > observationCapacity ? attempts % observationCapacity : 0;
  return observations.slice(start).concat(observations.slice(0, start));
}

export function summarizeSkills(state: ProfileState): SkillReport {
  const profiles = {} as Record<SkillId, SkillProfile>;
  for (const id of skillIds) {
    const bucket = state.buckets.get(id);
    const attempts = bucket?.attempts ?? 0;
    const correct = bucket?.correctTimes.length ?? 0;
    profiles[id] = {
      id, practiced: attempts > 0, attempts, correct, incorrect: attempts - correct,
      accuracy: attempts ? correct / attempts : null,
      averageCorrectResponseMs: bucket && correct ? bucket.totalCorrectMs / correct : null,
      medianCorrectResponseMs: bucket ? median(bucket.correctTimes) : null,
      firstAttemptAt: bucket?.firstAttemptAt ?? null,
      lastAttemptAt: bucket?.recent.at(-1)?.attemptedAt ?? null,
      streak: bucket ? { ...bucket.streak } : null,
      recent: bucket?.recent.map(sample => ({ ...sample })) ?? [],
      ...(bucket && { observations: chronological(bucket) }),
      recurringMistakes: bucket ? [...bucket.mistakes.values()]
        .filter(entry => entry.count > 1)
        .map(({ mistake, count }) => ({ mistake: { ...mistake }, count })) : [],
    };
  }
  const { invalidRows, duplicateRows, legacyNotationRows } = state;
  return { profiles, invalidRows, duplicateRows, legacyNotationRows };
}

export function buildSkillProfiles(rows: Iterable<unknown>): SkillReport {
  return summarizeSkills(collectSkills(rows));
}
