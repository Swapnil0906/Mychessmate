import { median, observationCapacity, type SkillObservation, type SkillEvidence, type SkillReport } from "./skillProfiles.ts";
import { skillIds, type SkillId } from "./skills.ts";

export interface MasteryModel {
  version: string;
  correctPrior: number;
  incorrectPrior: number;
  halfLife: number;
  accuracyWindow: number;
  timingWindow: number;
  referenceMs: Readonly<Record<NonNullable<SkillObservation["exercise"]>, number>>;
  accuracyShare: number;
  confidenceConstant: number;
  minimumAttempts: number;
  masteredAttempts: number;
  developing: number;
  proficient: number;
  strong: number;
  mastered: number;
}

export const masteryV1: Readonly<MasteryModel> = Object.freeze({
  version: "1.0.0", correctPrior: 2, incorrectPrior: 2, halfLife: 20,
  accuracyWindow: 100, timingWindow: 20,
  referenceMs: Object.freeze({ coordinate: 1000, readExecute: 3000, observeWrite: 4000 }),
  accuracyShare: 0.8, confidenceConstant: 10, minimumAttempts: 5, masteredAttempts: 30,
  developing: 40, proficient: 60, strong: 80, mastered: 90,
});

type Classification = "Unexplored" | "Learning" | "Weak" | "Developing" | "Proficient" | "Strong" | "Mastered";
type Limitation = "bounded-history" | "unknown-exercise" | "invalid-timing" | "no-recent-correct";

export interface MasteryAssessment {
  id: SkillId;
  modelVersion: string;
  rawAccuracy: number | null;
  adjustedAccuracy: number;
  weightedCount: number;
  attempts: number;
  fluency: number | null;
  timingEvidenceCount: number;
  mastery: number | null;
  confidence: number;
  classification: Classification;
  lastAttemptAt: string | null;
  limitations: readonly Limitation[];
}

function validate(m: MasteryModel) {
  const positive = [m.correctPrior, m.incorrectPrior, m.halfLife, m.confidenceConstant,
    m.referenceMs.coordinate, m.referenceMs.readExecute, m.referenceMs.observeWrite];
  const counts = [m.accuracyWindow, m.timingWindow, m.minimumAttempts, m.masteredAttempts];
  if (!m.version.trim() || !positive.every(n => Number.isFinite(n) && n > 0)
    || !Number.isFinite(m.correctPrior + m.incorrectPrior)
    || !counts.every(n => Number.isSafeInteger(n) && n > 0)
    || m.accuracyWindow > observationCapacity || m.timingWindow > m.accuracyWindow
    || m.masteredAttempts < m.minimumAttempts || !(m.accuracyShare >= 0 && m.accuracyShare <= 1)
    || !(0 < m.developing && m.developing < m.proficient && m.proficient < m.strong
      && m.strong < m.mastered && m.mastered <= 100)) {
    throw new RangeError("Invalid mastery model parameters");
  }
}

export function classifyMastery(score: number | null, attempts: number, m = masteryV1): Classification {
  if (!attempts) return "Unexplored";
  if (attempts < m.minimumAttempts || score === null) return "Learning";
  if (score < m.developing) return "Weak";
  if (score < m.proficient) return "Developing";
  if (score < m.strong) return "Proficient";
  return score >= m.mastered && attempts >= m.masteredAttempts ? "Mastered" : "Strong";
}

export function assessSkill(profile: SkillEvidence, model = masteryV1): MasteryAssessment {
  validate(model);
  const { id, attempts, accuracy, lastAttemptAt } = profile;
  // Older in-memory summaries lack an exercise tag. Never guess a notation direction.
  const history = profile.observations ?? profile.recent.map(({ correct, responseMs }) =>
    ({ correct, responseMs, exercise: null }));
  const count = Math.min(history.length, model.accuracyWindow, attempts);
  const limitations = new Set<Limitation>();
  if (count < attempts) limitations.add("bounded-history");
  let weightedCount = 0;
  let weightedCorrect = 0;
  const ratios: number[] = [];
  let recentCorrect = 0;
  for (let age = 0; age < count; age++) {
    const { correct, exercise, responseMs } = history[history.length - 1 - age];
    const weight = 2 ** (-age / model.halfLife);
    weightedCount += weight;
    if (!correct) continue;
    weightedCorrect += weight;
    if (age >= model.timingWindow) continue;
    recentCorrect++;
    if (!exercise) limitations.add("unknown-exercise");
    if (responseMs === null || !Number.isFinite(responseMs) || responseMs <= 0 || responseMs > Number.MAX_SAFE_INTEGER) {
      limitations.add("invalid-timing");
    } else if (exercise) {
      ratios.push(responseMs / model.referenceMs[exercise]);
    }
  }
  if (attempts && !recentCorrect) limitations.add("no-recent-correct");
  // Avoid selecting only the measurable subset of a partially tagged cohort.
  const duration = ratios.length === recentCorrect ? median(ratios) : null;
  const fluency = duration === null ? null : duration <= 1 ? 1 : 1 / duration;
  const adjustedAccuracy = (model.correctPrior + weightedCorrect)
    / (model.correctPrior + model.incorrectPrior + weightedCount);
  const factor = fluency === null ? 1 : model.accuracyShare + (1 - model.accuracyShare) * fluency;
  const mastery = count ? 100 * adjustedAccuracy * factor : null;
  return {
    id, modelVersion: model.version, rawAccuracy: accuracy, adjustedAccuracy, weightedCount,
    attempts, fluency, timingEvidenceCount: ratios.length, mastery, lastAttemptAt,
    confidence: 100 * attempts / (attempts + model.confidenceConstant),
    classification: classifyMastery(mastery, attempts, model), limitations: [...limitations],
  };
}

export function assessSkills(report: SkillReport, model = masteryV1): Readonly<Record<SkillId, MasteryAssessment>> {
  const results = {} as Record<SkillId, MasteryAssessment>;
  for (const id of skillIds) results[id] = assessSkill(report.profiles[id], model);
  return results;
}
