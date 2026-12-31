import { Chess, SQUARES, validateFen } from "chess.js";
import type { SessionStart, TrainingAttempt, TrainingSession } from "../storage.ts";

export function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new TypeError(message);
}

export function checkId(id: string) {
  check(typeof id === "string" && id.trim(), "Missing training ID");
}

export function checkTime(value: string) {
  check(typeof value === "string" && value.length === 24 && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString() === value, "Expected a UTC ISO timestamp with milliseconds");
}

function checkContext(value: Pick<SessionStart, "id" | "mode" | "orientation">, session = false) {
  check(value && typeof value === "object", "Missing training record");
  checkId(value.id);
  check(value.mode === "coordinate" || value.mode === "notation", "Invalid training mode");
  check(value.orientation === "white" || value.orientation === "black" ||
    (session && value.mode === "coordinate" && value.orientation === "mixed"), "Invalid orientation");
}

export function checkStart(value: SessionStart) {
  checkContext(value, true);
  checkTime(value.startedAt);
}

export function checkedSession(session: TrainingSession): TrainingSession {
  checkStart(session);
  const { attempts, correct, incorrect, accuracy, averageResponseMs, totalResponseMs,
    lastAttemptAt, startedAt, endedAt, status } = session;
  check([attempts, correct, incorrect].every(n => Number.isSafeInteger(n) && n >= 0)
    && correct + incorrect === attempts && accuracy === (attempts ? correct / attempts : null)
    && Number.isFinite(totalResponseMs) && totalResponseMs >= 0 && totalResponseMs <= Number.MAX_SAFE_INTEGER
    && averageResponseMs === (attempts ? totalResponseMs / attempts : null), "Invalid session totals");
  if (attempts) {
    check(lastAttemptAt, "Missing last attempt time");
    checkTime(lastAttemptAt);
    check(lastAttemptAt >= startedAt, "Attempt predates session");
  } else {
    check(lastAttemptAt === undefined && totalResponseMs === 0, "Invalid empty session");
  }
  if (status === "active") {
    check(endedAt === null, "Active session has an end time");
  } else {
    check(status === "completed" || status === "abandoned", "Invalid session status");
    checkTime(endedAt);
    check(endedAt >= (lastAttemptAt ?? startedAt), "Invalid session end time");
  }
  return session;
}

export function checkedAttempt(answer: TrainingAttempt): TrainingAttempt {
  checkContext(answer);
  checkId(answer.sessionId);
  checkTime(answer.attemptedAt);
  check(typeof answer.correct === "boolean" && SQUARES.includes(answer.target), "Invalid answer");
  check(Number.isFinite(answer.responseMs) && answer.responseMs >= 0
    && answer.responseMs <= Number.MAX_SAFE_INTEGER, "Invalid response time");
  if (answer.mode === "coordinate") {
    check(SQUARES.includes(answer.selected) && answer.correct === (answer.selected === answer.target),
      "Inconsistent coordinate answer");
  } else {
    const { fenBefore, targetSan, played } = answer;
    check(typeof fenBefore === "string" && validateFen(fenBefore).ok, "Invalid starting FEN");
    check(typeof targetSan === "string" && targetSan.trim() && played
      && SQUARES.includes(played.from) && SQUARES.includes(played.to)
      && (played.promotion === undefined || ["q", "r", "b", "n"].includes(played.promotion)),
      "Invalid notation answer");
    const expected = new Chess(fenBefore).move(targetSan, { strict: true });
    // A wrong submission may itself be illegal. Keep the submitted squares for analysis.
    const matches = expected.from === played.from && expected.to === played.to
      && expected.promotion === played.promotion;
    check(expected.san === targetSan && expected.to === answer.target && matches === answer.correct,
      "Inconsistent notation answer");
  }
  return answer;
}
