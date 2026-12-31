import type {
  FileLetter, PerformanceMetrics, Rank, TrainingAttempt, TrainingMetrics,
  TrainingReport, TrainingSummary,
} from "../storage.ts";

export function emptySummary(): TrainingSummary {
  return {
    attempts: 0, correct: 0, incorrect: 0, accuracy: null,
    totalResponseMs: 0, averageResponseMs: null,
  };
}

export function addAnswer(summary: TrainingSummary, answer: TrainingAttempt): TrainingSummary {
  const attempts = summary.attempts + 1;
  const correct = summary.correct + Number(answer.correct);
  const totalResponseMs = summary.totalResponseMs + answer.responseMs;
  if (!Number.isFinite(answer.responseMs) || answer.responseMs < 0 ||
      totalResponseMs > Number.MAX_SAFE_INTEGER) {
    throw new RangeError("Invalid response time or total");
  }
  return {
    attempts, correct, incorrect: attempts - correct, accuracy: correct / attempts,
    totalResponseMs, averageResponseMs: totalResponseMs / attempts,
    lastAttemptAt: summary.lastAttemptAt && summary.lastAttemptAt > answer.attemptedAt
      ? summary.lastAttemptAt : answer.attemptedAt,
  };
}

function emptyMetrics(): PerformanceMetrics {
  return {
    ...emptySummary(), totalCorrectResponseMs: 0, averageCorrectResponseMs: null,
    consecutiveCorrect: 0, recent: [],
  };
}

function emptyGroup(): TrainingMetrics {
  return { ...emptyMetrics(), bySquare: {}, byFile: {}, byRank: {} };
}

export function emptyReport(): TrainingReport {
  return {
    overall: emptyMetrics(),
    byMode: { coordinate: emptyMetrics(), notation: emptyMetrics() },
    byOrientation: { white: emptyMetrics(), black: emptyMetrics() },
    statistics: {
      coordinate: { white: emptyGroup(), black: emptyGroup() },
      notation: { white: emptyGroup(), black: emptyGroup() },
    },
  };
}

const recentLimit = 10;

function update(previous: PerformanceMetrics = emptyMetrics(), answer: TrainingAttempt): PerformanceMetrics {
  const summary = addAnswer(previous, answer);
  const { correct, responseMs, attemptedAt, id } = answer;
  const total = previous.totalCorrectResponseMs + (correct ? responseMs : 0);
  return {
    ...summary,
    totalCorrectResponseMs: total,
    averageCorrectResponseMs: summary.correct ? total / summary.correct : null,
    consecutiveCorrect: correct ? previous.consecutiveCorrect + 1 : 0,
    recent: [{ id, attemptedAt, correct, responseMs }, ...previous.recent.slice(0, recentLimit - 1)],
  };
}

// Pure reducer for distinct attempts in ascending (attemptedAt, id) order.
// The time index supplies this order without loading the entire history into memory.
export function addToReport(report: TrainingReport, answer: TrainingAttempt): TrainingReport {
  const { mode, orientation, target } = answer;
  const file = target[0] as FileLetter;
  const rank = Number(target[1]) as Rank;
  const groups = report.statistics[mode];
  const group = groups[orientation];
  const { bySquare, byFile, byRank } = group;
  const next: TrainingMetrics = {
    ...update(group, answer),
    bySquare: { ...bySquare, [target]: update(bySquare[target], answer) },
    byFile: { ...byFile, [file]: update(byFile[file], answer) },
    byRank: { ...byRank, [rank]: update(byRank[rank], answer) },
  };
  return {
    overall: update(report.overall, answer),
    byMode: { ...report.byMode, [mode]: update(report.byMode[mode], answer) },
    byOrientation: { ...report.byOrientation, [orientation]: update(report.byOrientation[orientation], answer) },
    statistics: { ...report.statistics, [mode]: { ...groups, [orientation]: next } },
  };
}
