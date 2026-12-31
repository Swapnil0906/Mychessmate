import { SQUARES } from "chess.js";
import type { CoordinateAttempt } from "../storage.ts";
import { defaultConfig, validConfig, type CoordinateConfig, type Pool } from "./coordinate.ts";
import { practiceStorage, type PracticeCheckpoint } from "./practiceStorage.ts";
import { check } from "./validation.ts";

export type Checkpoint = PracticeCheckpoint<CoordinateConfig, Pool, CoordinateAttempt>;

export const { preferences: coordinatePreferences, recovery: coordinateRecovery } =
  practiceStorage<CoordinateConfig, Pool, CoordinateAttempt>("coordinate", "coordinates", defaultConfig, validConfig, pool => {
    check(pool && Array.isArray(pool.remaining) && pool.remaining.every(s => SQUARES.includes(s)) &&
      (pool.recent === undefined || (Array.isArray(pool.recent) && pool.recent.every(s => SQUARES.includes(s)))) &&
      new Set(pool.remaining).size === pool.remaining.length &&
      (pool.previous === undefined || (SQUARES.includes(pool.previous) && !pool.remaining.includes(pool.previous))) &&
      [-1, 0, 1].includes(pool.balance), "Invalid coordinate pool");
  });
