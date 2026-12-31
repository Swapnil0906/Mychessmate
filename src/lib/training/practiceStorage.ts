import type { TrainingAttempt, TrainingStorage } from "../storage.ts";
import type { CoordinateConfig } from "./coordinate.ts";
import { check, checkedAttempt } from "./validation.ts";

export interface PracticeCheckpoint<C, P, A> {
  config: C;
  elapsed: number;
  deadline?: number;
  pool: P;
  pending?: A;
  ending?: "completed" | "abandoned";
}

export function practiceStorage<C extends CoordinateConfig, P, A extends TrainingAttempt>(
  mode: A["mode"], name: string, defaultConfig: C,
  validConfig: (value: unknown) => value is C, checkPool: (pool: P) => void,
) {
  type Checkpoint = PracticeCheckpoint<C, P, A>;
  const configKey = `mychessmate.${name}.v1`;
  const key = (id: string) => `mychessmate.${name}.pending.v1.${id}`;
  const currentKey = `mychessmate.${name}.active.v1`;

  const preferences = {
    async load(): Promise<C> {
      const raw = localStorage.getItem(configKey);
      if (!raw) return defaultConfig;
      try {
        const value: unknown = JSON.parse(raw);
        return validConfig(value) ? value : defaultConfig;
      } catch {
        return defaultConfig;
      }
    },
    async save(config: C) {
      check(validConfig(config), "Invalid practice configuration");
      localStorage.setItem(configKey, JSON.stringify(config));
    },
  };

  // One bounded checkpoint per open session. Write before awaiting IndexedDB so a
  // reload between submitting and transaction completion can replay the same ID.
  const recovery = {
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
      checkPool(data.pool);
      if (data.pending) {
        const answer = checkedAttempt(data.pending);
        check(answer.mode === mode && answer.sessionId === id &&
          (data.config.orientation === "mixed" || answer.orientation === data.config.orientation), "Invalid pending answer");
      }
      return data;
    },
    async remove(id: string) {
      await this.forget(id);
      localStorage.removeItem(key(id));
    },
  };
  return { preferences, recovery };
}

// Checkpoints have passed through JSON, while IndexedDB uses structured clone.
// Compare nested move fields by value, independent of property order.
export function sameAnswer(a: TrainingAttempt, b: TrainingAttempt) {
  const canonical = (answer: TrainingAttempt) => JSON.stringify(answer, (_, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => x.localeCompare(y))) : v);
  return canonical(a) === canonical(b);
}

export async function saveAnswer(store: TrainingStorage, answer: TrainingAttempt) {
  try {
    await store.recordAttempt(answer);
  } catch (error) {
    if (!(error instanceof Error) || error.name !== "ConstraintError") throw error;
    const saved = (await store.sessionAttempts(answer.sessionId)).find(row => row.id === answer.id);
    if (!saved || !sameAnswer(answer, saved)) throw error;
  }
}
