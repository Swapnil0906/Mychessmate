import { Chess } from "chess.js";
import { selectNotation } from "../selection.ts";
import type { BoardOrientation, NotationAnswer } from "../../storage.ts";
import { defaultConfig, validConfig, type CoordinateConfig } from "../coordinate.ts";
import { createPractice } from "../practiceRun.ts";
import { practiceStorage } from "../practiceStorage.ts";
import { addAnswer, addToReport, emptyReport, emptySummary } from "../statistics.ts";
import { check } from "../validation.ts";
import { evaluateExecution, evaluateSan } from "./evaluation.ts";
import { createNotationGenerator, questionKey } from "./generator.ts";
import {
  classifyMove, levels, type Category, type Difficulty, type DifficultyChoice,
  type MoveIdentity, type NotationQuestion,
} from "./moves.ts";

export interface NotationConfig extends CoordinateConfig {
  direction?: "readExecute" | "observeWrite";
  keyboard?: boolean;
  difficulty: DifficultyChoice;
  indicators: boolean;
  explanations: boolean;
}

export const notationDefaults: NotationConfig = {
  ...defaultConfig, labels: true, difficulty: "beginner", indicators: false, explanations: true,
};

export function validNotation(value: unknown): value is NotationConfig {
  if (!validConfig(value)) return false;
  const config = value as NotationConfig;
  return (config.direction === undefined || config.direction === "readExecute" || config.direction === "observeWrite") &&
    (config.keyboard === undefined || typeof config.keyboard === "boolean") &&
    (config.difficulty === "mixed" || levels.includes(config.difficulty)) &&
    typeof config.indicators === "boolean" && typeof config.explanations === "boolean";
}

export interface NotationPool {
  balance: number;
  remaining: Difficulty[];
  previous?: string;
}
export interface Prompt extends NotationQuestion {
  orientation: BoardOrientation;
}

export const { preferences: notationPreferences, recovery: notationRecovery } =
  practiceStorage<NotationConfig, NotationPool, NotationAnswer>("notation", "notation", notationDefaults,
    validNotation, pool => {
      check(pool && [-1, 0, 1].includes(pool.balance) && Array.isArray(pool.remaining) &&
        pool.remaining.every(level => levels.includes(level)) &&
        new Set(pool.remaining).size === pool.remaining.length &&
        (pool.previous === undefined || typeof pool.previous === "string"), "Invalid notation pool");
    });

export function drawNotation(pool: NotationPool, config: NotationConfig, clock: { random(): number; id(): string }) {
  const remaining = pool.remaining.length ? [...pool.remaining] : [...levels];
  const difficulty = config.difficulty === "mixed"
    ? remaining.splice(Math.floor(clock.random() * remaining.length), 1)[0] : config.difficulty;
  const next = createNotationGenerator({
    namespace: clock.id(), random: clock.random, previousKey: pool.previous,
  });
  const move = next({ difficulty });
  check(move, "No legal notation question");
  const orientation = config.orientation !== "mixed" ? config.orientation :
    pool.balance > 0 ? "black" : pool.balance < 0 ? "white" : clock.random() < .5 ? "white" : "black";
  return {
    question: { ...move, orientation } satisfies Prompt,
    pool: { ...pool, remaining, previous: questionKey(move) },
  };
}

export function gradeNotation(question: Prompt, input: MoveIdentity, responseMs: number) {
  const { from, to, promotion } = input;
  const played = { from, to, ...(promotion && { promotion }) };
  const outcome = evaluateExecution(question, played);
  if (outcome === "illegal") return null;
  const { orientation, fenBefore, san, piece, categories, difficulty, sideToMove, uci } = question;
  return {
    mode: "notation", orientation, fenBefore, targetSan: san, target: question.to, played,
    correct: outcome === "correct", responseMs,
    execution: {
      direction: "readExecute", expectedUci: uci, actualSan: new Chess(fenBefore).move(played).san,
      piece, categories, difficulty, sideToMove,
    },
  } as const;
}

export function gradeWriting(question: Prompt, submittedSan: string, responseMs: number) {
  if (!submittedSan.trim()) return null;
  const { orientation, fenBefore, san, piece, categories, difficulty, sideToMove, uci } = question;
  return {
    mode: "notation", orientation, fenBefore, targetSan: san, target: question.to,
    correct: evaluateSan(question, submittedSan), responseMs,
    writing: { direction: "observeWrite", submittedSan, expectedUci: uci, piece, categories, difficulty, sideToMove },
  } as const;
}

export function expectedMove(answer: NotationAnswer) {
  return classifyMove(new Chess(answer.fenBefore).move(answer.targetSan, { strict: true }));
}

export function notationResults(answers: NotationAnswer[]) {
  const byCategory = new Map<Category, ReturnType<typeof emptySummary>>();
  for (const answer of answers) {
    const meta = "writing" in answer ? answer.writing : answer.execution;
    for (const tag of meta?.categories ?? expectedMove(answer).categories) {
      byCategory.set(tag, addAnswer(byCategory.get(tag) ?? emptySummary(), answer));
    }
  }
  return { ...answers.reduce(addToReport, emptyReport()).overall, byCategory, answers };
}

export const { Run: NotationRun, start: startNotationRun, restore: restoreNotationRun } =
  createPractice<NotationConfig, NotationPool, Prompt, MoveIdentity | string, NotationAnswer, ReturnType<typeof notationResults>>({
    mode: "notation",
    notationSettings: config => ({ direction: config.direction ?? "readExecute", difficulty: config.difficulty }),
    valid: validNotation,
    recovery: notationRecovery,
    initial: () => ({ remaining: [], balance: 0 }),
    draw: drawNotation,
    adaptiveDraw: (pool, config, options, clock) => selectNotation(pool, config, options, clock.random, clock.id()),
    waitForDemo: config => config.direction === "observeWrite",
    accepts: (config, answer) => (config.direction === "observeWrite") === ("writing" in answer),
    grade(question, input, ms, config) {
      if (typeof input === "string") return config.direction === "observeWrite" ? gradeWriting(question, input, ms) : null;
      return config.direction === "observeWrite" ? null : gradeNotation(question, input, ms);
    },
    results: notationResults,
    prefetch: true,
    inspect: config => config.format === "free" && config.explanations,
  });

export type NotationRun = InstanceType<typeof NotationRun>;
