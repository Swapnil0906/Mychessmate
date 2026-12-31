import { SQUARES } from "chess.js";
import type { CoordinateAttempt, TrainingStorage } from "../storage.ts";
import { defaultConfig, validConfig, type CoordinateConfig, type Pool } from "./coordinate.ts";
import { check, checkedAttempt } from "./validation.ts";

const configKey = "mychessmate.coordinates.v1";
const key = (id: string) => `mychessmate.coordinates.pending.v1.${id}`;
const currentKey = "mychessmate.coordinates.active.v1";

export const coordinatePreferences = {
  async load(): Promise<CoordinateConfig> {
    const raw = localStorage.getItem(configKey);
    if (!raw) return defaultConfig;
    try {
      const value: unknown = JSON.parse(raw);
      return validConfig(value) ? value : defaultConfig;
    } catch {
      return defaultConfig;
    }
  },
  async save(config: CoordinateConfig) {
    check(validConfig(config), "Invalid coordinate configuration");
    localStorage.setItem(configKey, JSON.stringify(config));
  },
};

export interface Checkpoint {
  config: CoordinateConfig;
  elapsed: number;
  deadline?: number;
  pool: Pool;
  pending?: CoordinateAttempt;
  ending?: "completed" | "abandoned";
}

// One bounded checkpoint per open session. Write before awaiting IndexedDB so a
// reload between submitting and transaction completion can replay the same ID.
export const coordinateRecovery = {
  async current() {
    return sessionStorage.getItem(currentKey);
  },
  async select(id: string) {
    sessionStorage.setItem(currentKey, id);
  },
  async forget(id: string) {
    if (sessionStorage.getItem(currentKey) === id) sessionStorage.removeItem(currentKey);
  },
  async save(id: string, checkpoint: Checkpoint) {
    localStorage.setItem(key(id), JSON.stringify(checkpoint));
  },
  async load(id: string): Promise<Checkpoint | null> {
    const raw = localStorage.getItem(key(id));
    if (!raw) return null;
    const data: Checkpoint = JSON.parse(raw);
    check(data && validConfig(data.config) && Number.isFinite(data.elapsed) && data.elapsed >= 0 &&
      (data.deadline === undefined || (data.config.format === "timed" && Number.isSafeInteger(data.deadline))) &&
      (data.ending === undefined || data.ending === "completed" || data.ending === "abandoned"), "Invalid checkpoint");
    const pool = data.pool;
    check(pool && Array.isArray(pool.remaining) && pool.remaining.every(s => SQUARES.includes(s)) &&
      new Set(pool.remaining).size === pool.remaining.length &&
      (pool.previous === undefined || (SQUARES.includes(pool.previous) && !pool.remaining.includes(pool.previous))) &&
      [-1, 0, 1].includes(pool.balance), "Invalid coordinate pool");
    if (data.pending) {
      const answer = checkedAttempt(data.pending);
      check(answer.mode === "coordinate" && answer.sessionId === id, "Invalid pending answer");
    }
    return data;
  },
  async remove(id: string) {
    await this.forget(id);
    localStorage.removeItem(key(id));
  },
};

export function sameAnswer(answer: CoordinateAttempt, row: CoordinateAttempt) {
  return (Object.keys(answer) as (keyof CoordinateAttempt)[]).every(k => row[k] === answer[k]);
}

export async function saveAnswer(store: TrainingStorage, answer: CoordinateAttempt) {
  try {
    await store.recordAttempt(answer);
  } catch (error) {
    if (!(error instanceof Error) || error.name !== "ConstraintError") throw error;
    const saved = (await store.sessionAttempts(answer.sessionId)).find(row => row.id === answer.id);
    if (!saved || saved.mode !== "coordinate" || !sameAnswer(answer, saved)) throw error;
  }
}
