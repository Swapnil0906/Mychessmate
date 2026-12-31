import { SQUARES, type Square } from "chess.js";
import type { BoardOrientation, CoordinateAttempt, SessionStart } from "../storage.ts";
import { addToReport, emptyReport } from "./statistics.ts";
import type { Strategy } from "./selection.ts";

export const strategies = ["standard", "adaptive", "weaknessFocus", "scheduledReview"] as const;
export const strategyNames: Record<Strategy, string> = {
  standard: "Standard", adaptive: "Adaptive", weaknessFocus: "Weakness Focus", scheduledReview: "Scheduled Review",
};

export const formats = { free: "Free Practice", timed: "Timed Challenge", fixed: "Fixed Challenge" };
export const durations = [30, 60, 120] as const;
export const counts = [10, 25, 50] as const;
export const feedbackMs = { correct: 400, incorrect: 850, transition: 135 };

export interface CoordinateConfig {
  strategy?: Strategy;
  format: keyof typeof formats;
  seconds: number;
  questions: number;
  customTime?: boolean;
  customCount?: boolean;
  orientation: SessionStart["orientation"];
  labels: boolean;
}

export const defaultConfig: CoordinateConfig = {
  format: "free", orientation: "white", labels: false, seconds: 30, questions: 10,
};

const whole = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max;
const digits = (s: string) => /^\d+$/.test(s) ? Number(s) : NaN;
const validTime = (n: number) => whole(n, 10, 4 * 3600);
const validCount = (n: number) => whole(n, 1, 1000);

export function parseDuration(hours: string, minutes: string, seconds: string) {
  const [h, m, s] = [hours, minutes, seconds].map(digits);
  const total = h * 3600 + m * 60 + s;
  return whole(h, 0, 4) && whole(m, 0, 59) && whole(s, 0, 59) && validTime(total) ? total : null;
}

export function parseCount(input: string) {
  const count = digits(input);
  return validCount(count) ? count : null;
}

export function timeParts(seconds: number) {
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(n => String(n).padStart(2, "0"));
}

export function formatTime(seconds: number) {
  return timeParts(seconds).slice(seconds < 3600 ? 1 : 0).join(":");
}

export function validConfig(value: unknown): value is CoordinateConfig {
  if (!value || typeof value !== "object") return false;
  const c = value as CoordinateConfig;
  return typeof c.format === "string" && Object.hasOwn(formats, c.format) &&
    (c.strategy === undefined || strategies.includes(c.strategy)) &&
    (c.customTime === undefined || typeof c.customTime === "boolean") &&
    (c.customCount === undefined || typeof c.customCount === "boolean") &&
    (c.customTime ? validTime(c.seconds) : durations.some(n => n === c.seconds)) &&
    (c.customCount ? validCount(c.questions) : counts.some(n => n === c.questions)) &&
    ["white", "black", "mixed"].includes(c.orientation) && typeof c.labels === "boolean";
}

export interface Question {
  target: Square;
  orientation: BoardOrientation;
}

export interface Pool {
  recent?: readonly Square[];
  remaining: Square[];
  previous?: Square;
  // Positive means one more White answer, negative means one more Black.
  balance: number;
}

export function nextQuestion(pool: Pool, orientation: CoordinateConfig["orientation"], random: () => number) {
  const remaining = pool.remaining.length ? [...pool.remaining] : [...SQUARES];
  if (!pool.remaining.length) {
    for (let i = remaining.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [remaining[i], remaining[j]] = [remaining[j], remaining[i]];
    }
    const last = remaining.length - 1;
    if (remaining[last] === pool.previous) {
      const j = Math.floor(random() * last);
      [remaining[last], remaining[j]] = [remaining[j], remaining[last]];
    }
  }
  const target = remaining.pop()!;
  const view = orientation !== "mixed" ? orientation :
    pool.balance > 0 ? "black" : pool.balance < 0 ? "white" : random() < 0.5 ? "white" : "black";
  return {
    question: { target, orientation: view } satisfies Question,
    pool: { ...pool, previous: target, remaining },
  };
}

export function evaluate(question: Question, selected: Square, started: number, now: number) {
  return { ...question, selected, correct: selected === question.target, responseMs: Math.max(0, now - started) };
}

export function sessionResults(answers: CoordinateAttempt[]) {
  const report = answers.reduce(addToReport, emptyReport());
  const { white, black } = report.statistics.coordinate;
  const missed = SQUARES.map(square => ({
    square, count: (white.bySquare[square]?.incorrect ?? 0) + (black.bySquare[square]?.incorrect ?? 0),
  })).filter(row => row.count > 0).sort((a, b) => b.count - a.count);
  return { ...report.overall, missed: report.overall.incorrect >= 2 ? missed.slice(0, 3) : [] };
}
