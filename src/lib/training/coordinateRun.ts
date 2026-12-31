import type { Square } from "chess.js";
import type { CoordinateAttempt } from "../storage.ts";
import { evaluate, nextQuestion, sessionResults, validConfig, type CoordinateConfig, type Pool, type Question } from "./coordinate.ts";
import { coordinateRecovery } from "./coordinateStorage.ts";
import { createPractice } from "./practiceRun.ts";
import { selectCoordinate } from "./selection.ts";

export { trainingId } from "./practiceRun.ts";

export const { Run: CoordinateRun, start: startCoordinateRun, restore: restoreCoordinateRun } =
  createPractice<CoordinateConfig, Pool, Question, Square, CoordinateAttempt, ReturnType<typeof sessionResults>>({
    mode: "coordinate",
    valid: validConfig,
    recovery: coordinateRecovery,
    initial: () => ({ remaining: [], balance: 0 }),
    draw: (pool, config, clock) => nextQuestion(pool, config.orientation, clock.random),
    adaptiveDraw: (pool, config, options, clock) => selectCoordinate(pool, config, options, clock.random),
    grade: (question, selected, ms) => ({ mode: "coordinate", ...evaluate(question, selected, 0, ms) }),
    results: sessionResults,
  });

export type CoordinateRun = InstanceType<typeof CoordinateRun>;
