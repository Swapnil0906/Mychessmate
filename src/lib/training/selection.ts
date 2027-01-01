import { SQUARES, type PieceSymbol, type Square } from "chess.js";
import { nextQuestion, type CoordinateConfig, type Pool } from "./coordinate.ts";
import { masteryV1, type MasteryAssessment } from "./mastery.ts";
import type { ReviewSchedule } from "./scheduler.ts";
import type { SkillProfile } from "./skillProfiles.ts";
import type { SkillId } from "./skills.ts";
import { createNotationGenerator, questionKey } from "./notation/generator.ts";
import { categories, levels, type Category, type Difficulty } from "./notation/moves.ts";
import { drawNotation, type NotationConfig, type NotationPool } from "./notation/trainer.ts";

const day = 86_400_000;
export const selectionV1 = Object.freeze({
  version: "1.0.0",
  probabilities: Object.freeze({
    adaptive: Object.freeze({ weakness: 50, review: 25, exploration: 15, maintenance: 10 }),
    weaknessFocus: Object.freeze({ weakness: 75, review: 15, exploration: 5, maintenance: 5 }),
    scheduledReview: Object.freeze({ weakness: 15, review: 75, exploration: 5, maintenance: 5 }),
  }),
  minimumConfidence: 50, weaknessCeiling: masteryV1.developing, maxWeight: 5,
  overdueHorizonMs: 7 * day, varietyHorizonMs: 30 * day,
  squareCooldown: 3, maxAttempts: 2, maxPlies: 6,
});

export type WeightedStrategy = keyof typeof selectionV1.probabilities;
export type Strategy = "standard" | WeightedStrategy;
export type Bucket = keyof typeof selectionV1.probabilities.adaptive;
type Random = () => number;

export interface SelectionSnapshot {
  profiles: Readonly<Record<SkillId, Pick<SkillProfile, "practiced" | "lastAttemptAt">>>;
  mastery: Readonly<Record<SkillId, MasteryAssessment>>;
  schedules: Readonly<Record<SkillId, ReviewSchedule>>;
  asOfMs: number;
}

type Options = { strategy: "standard" } | { strategy: WeightedStrategy; snapshot: SelectionSnapshot };
interface Candidate<T> { id: SkillId; target: T }
interface Weighted<T> { item: T; weight: number }

function unit(value: number) {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
}

function pick<T>(entries: Weighted<T>[], random: Random): T {
  const total = entries.reduce((sum, entry) => sum + entry.weight, 0);
  let roll = random() * total;
  for (const { item, weight } of entries) {
    roll -= weight;
    if (roll < 0) return item;
  }
  return entries[entries.length - 1].item;
}

export function priority(id: SkillId, snapshot: SelectionSnapshot): [Bucket, number] {
  const profile = snapshot.profiles[id];
  const m = snapshot.mastery[id];
  const review = snapshot.schedules[id];
  const model = selectionV1;
  if (!profile.practiced) return ["exploration", 1];
  if (review.status === "due" || review.status === "overdue") {
    return ["review", unit(review.overdueMs / model.overdueHorizonMs)];
  }
  if (!(m.confidence >= model.minimumConfidence) || m.mastery === null || m.classification === "Learning") {
    return ["exploration", unit(1 - m.confidence / model.minimumConfidence)];
  }
  if (m.classification === "Weak") return ["weakness", unit(1 - m.mastery / model.weaknessCeiling)];
  const age = profile.lastAttemptAt ? snapshot.asOfMs - Date.parse(profile.lastAttemptAt) : 0;
  return ["maintenance", unit(age / model.varietyHorizonMs)];
}

const reasons = {
  weakness: "Established weakness",
  review: "Scheduled review ready",
  exploration: "Collect more evidence",
  maintenance: "Varied practice of established skills",
};

function choose<T>(candidates: Candidate<T>[], strategy: WeightedStrategy, snapshot: SelectionSnapshot, random: Random) {
  const groups: Record<Bucket, Weighted<Candidate<T>>[]> = {
    weakness: [], review: [], exploration: [], maintenance: [],
  };
  for (const candidate of candidates) {
    const [bucket, factor] = priority(candidate.id, snapshot);
    groups[bucket].push({ item: candidate, weight: 1 + factor * (selectionV1.maxWeight - 1) });
  }
  const weights = selectionV1.probabilities[strategy];
  const available = (Object.keys(groups) as Bucket[]).filter(key => groups[key].length);
  const bucket = pick(available.map(item => ({ item, weight: weights[item] })), random);
  const { id, target } = pick(groups[bucket], random);
  return {
    target, metadata: {
      version: selectionV1.version, strategy, bucket, targetSkill: id,
      reason: !snapshot.profiles[id].practiced ? "Unpracticed skill" : reasons[bucket],
      mastery: snapshot.mastery[id], review: snapshot.schedules[id],
    },
  };
}

const standard = {
  version: selectionV1.version, strategy: "standard", bucket: null, targetSkill: null,
  reason: "Standard random practice", mastery: null, review: null,
} as const;

function checkedRandom(random: Random) {
  return () => {
    const value = random();
    if (!(value >= 0 && value < 1)) throw new RangeError("Expected random value in [0, 1)");
    return value;
  };
}

function view(orientation: CoordinateConfig["orientation"], balance: number, random: Random) {
  if (orientation !== "mixed") return orientation;
  if (balance) return balance > 0 ? "black" : "white";
  return random() < 0.5 ? "white" : "black";
}

export interface SelectionPool extends Pool { recent?: readonly Square[] }

// The returned pool includes the drawn orientation. Advance it once per accepted draw.
export function selectCoordinate(pool: SelectionPool, config: CoordinateConfig, options: Options, rng: Random) {
  const random = checkedRandom(rng);
  function draw() {
    if (options.strategy === "standard") return { ...nextQuestion(pool, config.orientation, random), metadata: standard };
    const orientation = view(config.orientation, pool.balance, random);
    const recent = pool.recent?.slice(-selectionV1.squareCooldown) ?? [];
    const candidates = SQUARES.filter(s => s !== pool.previous && !recent.includes(s))
      .map(target => ({ target, id: `coordinate:square:${target}:orientation:${orientation}` as const }));
    const { target, metadata } = choose(candidates, options.strategy, options.snapshot, random);
    return { question: { target, orientation }, pool: { remaining: [], previous: target }, metadata };
  }
  const result = draw();
  const { question } = result;
  return {
    question,
    pool: { ...result.pool, balance: pool.balance + (question.orientation === "white" ? 1 : -1),
      recent: [...pool.recent ?? [], question.target].slice(-selectionV1.squareCooldown) },
    metadata: { ...result.metadata, requested: { orientation: config.orientation, target: result.metadata.targetSkill ? question.target : null },
      actual: question, fallbackReason: null },
  };
}

type NotationTarget = { category: Category; piece?: never } | { piece: PieceSymbol; category?: never };
const compatible: Record<Difficulty, readonly Category[]> = {
  beginner: ["quiet"],
  intermediate: ["capture", "pawnCapture", "check", "checkmate"],
  advanced: ["quiet", "capture", "pawnCapture", "kingsideCastle", "queensideCastle", "enPassant",
    "promotion", "fileDisambiguation", "rankDisambiguation"],
  master: categories,
};

export function notationCandidates(direction: NonNullable<NotationConfig["direction"]>, difficulty: Difficulty) {
  const candidates: Candidate<NotationTarget>[] = compatible[difficulty].map(category => ({
    id: `notation:direction:${direction}:category:${category}`, target: { category },
  }));
  for (const piece of ["p", "n", "b", "r", "q", "k"] as const) {
    candidates.push({ id: `notation:direction:${direction}:piece:${piece}`, target: { piece } });
  }
  return candidates;
}

export function selectNotation(pool: NotationPool, config: NotationConfig, options: Options, rng: Random, namespace: string) {
  const random = checkedRandom(rng);
  const direction = config.direction ?? "readExecute";
  function draw() {
    if (options.strategy === "standard") {
      return { ...drawNotation(pool, config, { random, id: () => namespace }),
        metadata: standard, target: null, fallbackReason: null };
    }
    const remaining = pool.remaining.length ? [...pool.remaining] : [...levels];
    const difficulty = config.difficulty === "mixed"
      ? remaining.splice(Math.floor(random() * remaining.length), 1)[0] : config.difficulty;
    const { target, metadata } = choose(notationCandidates(direction, difficulty), options.strategy, options.snapshot, random);
    const settings = { namespace, random, previousKey: pool.previous, maxPlies: selectionV1.maxPlies };
    const match = createNotationGenerator({ ...settings, maxAttempts: selectionV1.maxAttempts })({ difficulty, ...target });
    const move = match ?? createNotationGenerator({ ...settings, maxAttempts: 0 })({ difficulty });
    if (!move) throw new Error("No distinct legal question at the requested difficulty");
    return {
      question: { ...move, orientation: view(config.orientation, pool.balance, random) },
      pool: { remaining, previous: questionKey(move) }, target, metadata,
      fallbackReason: match ? null : "No distinct target match within budget. Used same-level curated move.",
    };
  }
  const { question, pool: next, target, metadata, fallbackReason } = draw();
  return {
    question, pool: { ...next, balance: pool.balance + (question.orientation === "white" ? 1 : -1) },
    metadata: { ...metadata, fallbackReason,
      requested: { direction, difficulty: config.difficulty, orientation: config.orientation, target },
      actual: { direction, difficulty: question.difficulty, orientation: question.orientation,
        piece: question.piece, categories: question.categories, source: question.source } },
  };
}
