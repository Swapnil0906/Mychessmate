import type { Square } from "chess.js";
import type { ClassifiedMove } from "./training/notation/moves.ts";
import type { SkillReport } from "./training/skillProfiles.ts";
import type { SelectionRecord } from "./training/adaptive.ts";
import type { CoordinateConfig } from "./training/coordinate.ts";
import type { DifficultyChoice } from "./training/notation/moves.ts";
import { defaults, modes, themeIds, type Preferences } from "./themes.ts";

export { trainingStorage } from "./training/indexedDb.ts";
export { coordinatePreferences, coordinateRecovery } from "./training/coordinateStorage.ts";

const appearanceKey = "mychessmate.appearance.v1";
const allowed = { theme: themeIds, mode: modes, board: ["match", ...themeIds] };

// Only this pre-paint read is synchronous. Never interpolate stored strings into CSS.
export const appearanceBootstrap = `(() => {
  try {
    const saved = JSON.parse(localStorage.getItem("${appearanceKey}"));
    const allowed = ${JSON.stringify(allowed)};
    for (const key of Object.keys(allowed)) {
      if (allowed[key].includes(saved?.[key])) document.documentElement.dataset[key] = saved[key];
    }
  } catch {}
})();`;

export interface AppearanceStorage {
  load(): Promise<Preferences>;
  save(value: Preferences): Promise<void>;
}

export const appearanceStorage: AppearanceStorage = {
  async load() {
    try {
      const data = JSON.parse(localStorage.getItem(appearanceKey) ?? "null");
      return {
        theme: allowed.theme.includes(data?.theme) ? data.theme : defaults.theme,
        mode: allowed.mode.includes(data?.mode) ? data.mode : defaults.mode,
        board: allowed.board.includes(data?.board) ? data.board : defaults.board,
      };
    } catch {
      return defaults;
    }
  },
  async save(value) {
    localStorage.setItem(appearanceKey, JSON.stringify(value));
  },
};

export type BoardOrientation = "white" | "black";
export type Rank = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export type FileLetter = "a" | "b" | "c" | "d" | "e" | "f" | "g" | "h";

// All timestamps are UTC ISO 8601 strings. A snapshot belongs to one profile.
type Timestamp = string;

export interface UserProfile {
  id: string;
  displayName: string;
  createdAt: Timestamp;
  preferredOrientation: BoardOrientation;
}

interface Attempt {
  selection?: SelectionRecord;
  id: string;
  sessionId: string;
  target: Square;
  attemptedAt: Timestamp;
  orientation: BoardOrientation;
  correct: boolean;
  responseMs: number;
}

export interface CoordinateAttempt extends Attempt {
  mode: "coordinate";
  selected: Square;
}

interface NotationBase extends Attempt {
  mode: "notation";
  fenBefore: string;
  targetSan: string;
}

type MoveDetails = Pick<ClassifiedMove, "piece" | "sideToMove" | "difficulty" | "categories"> & {
  expectedUci: string;
};

export interface NotationAttempt extends NotationBase {
  /** Absent on legacy records. */
  execution?: MoveDetails & {
    direction: "readExecute";
    actualSan: string;
  };
  played: { from: Square; to: Square; promotion?: "q" | "r" | "b" | "n" };
}

export interface WritingAttempt extends NotationBase {
  writing: MoveDetails & { direction: "observeWrite"; submittedSan: string };
  execution?: never;
}

export type NotationAnswer = NotationAttempt | WritingAttempt;
export type TrainingAttempt = CoordinateAttempt | NotationAnswer;
export type TrainingMode = TrainingAttempt["mode"];

export interface TrainingSummary {
  attempts: number;
  correct: number;
  incorrect: number;
  /** Fraction in [0, 1], or null without observations. */
  accuracy: number | null;
  totalResponseMs: number;
  averageResponseMs: number | null;
  lastAttemptAt?: Timestamp;
}

export interface PerformanceMetrics extends TrainingSummary {
  totalCorrectResponseMs: number;
  averageCorrectResponseMs: number | null;
  consecutiveCorrect: number;
  recent: Pick<TrainingAttempt, "id" | "attemptedAt" | "correct" | "responseMs">[];
  nextReviewAt?: Timestamp;
}

export interface TrainingMetrics extends PerformanceMetrics {
  bySquare: Partial<Record<Square, PerformanceMetrics>>;
  byRank: Partial<Record<Rank, PerformanceMetrics>>;
  byFile: Partial<Record<FileLetter, PerformanceMetrics>>;
}

export interface TrainingStatistics {
  coordinate: Record<BoardOrientation, TrainingMetrics>;
  notation: Record<BoardOrientation, TrainingMetrics>;
}

export interface TrainingReport {
  overall: PerformanceMetrics;
  byMode: Record<TrainingMode, PerformanceMetrics>;
  byOrientation: Record<BoardOrientation, PerformanceMetrics>;
  statistics: TrainingStatistics;
}

export interface SessionStart {
  practice?: {
    format: CoordinateConfig["format"];
    strategy: NonNullable<CoordinateConfig["strategy"]>;
    direction?: "readExecute" | "observeWrite";
    difficulty?: DifficultyChoice;
  };
  id: string;
  mode: TrainingMode;
  orientation: BoardOrientation | "mixed";
  startedAt: Timestamp;
}

export type TrainingSession = SessionStart & TrainingSummary & (
  | { status: "active"; endedAt: null }
  | { status: "completed" | "abandoned"; endedAt: Timestamp }
);

export interface TrainingStorage {
  statisticsSnapshot(): Promise<{ sessions: TrainingSession[]; attempts: TrainingAttempt[] }>;
  startSession(start: SessionStart): Promise<TrainingSession>;
  getSession(id: string): Promise<TrainingSession | null>;
  activeSessions(): Promise<TrainingSession[]>;
  recentSessions(limit: number): Promise<TrainingSession[]>;
  recordAttempt(attempt: TrainingAttempt): Promise<void>;
  sessionAttempts(sessionId: string): Promise<TrainingAttempt[]>;
  recentAttempts(limit: number): Promise<TrainingAttempt[]>;
  getReport(): Promise<TrainingReport>;
  getSkillProfiles(): Promise<SkillReport>;
  readAttemptHistory?(): Promise<unknown[]>;
  completeSession(id: string, endedAt: Timestamp): Promise<TrainingSession>;
  abandonSession(id: string, endedAt: Timestamp): Promise<TrainingSession>;
}

export interface RatingChange {
  gameId: string;
  recordedAt: Timestamp;
  before: number;
  after: number;
  opponentElo: number;
}

export interface UserRating {
  internalElo: number;
  placementGamesPlayed: number;
  history: RatingChange[];
}

export type GameResult = "1-0" | "0-1" | "1/2-1/2" | "*";

export interface GameRecord {
  id: string;
  startedAt: Timestamp;
  whiteId: string;
  blackId: string;
  result: GameResult;
  pgn: string;
}

export interface GameAnalysis {
  gameId: string;
  analyzedAt: Timestamp;
  moves: {
    ply: number;
    playedSan: string;
    bestSan: string;
    defensiveSan?: string;
    isBlunder: boolean;
    centipawnLoss?: number;
  }[];
}

export interface TournamentParticipant {
  id: string;
  name: string;
  elo: number;
  kind: "user" | "ai";
}

export interface TournamentFixture {
  id: string;
  round: number;
  whiteId: string;
  blackId: string;
  gameId?: string;
}

export interface TournamentStanding {
  participantId: string;
  points: number;
  wins: number;
  draws: number;
  losses: number;
}

export interface TournamentResult {
  fixtureId: string;
  result: Exclude<GameResult, "*">;
}

export interface Tournament {
  id: string;
  format: "knockout" | "league" | "swiss" | "best-of-6" | "best-of-14";
  participants: TournamentParticipant[];
  fixtures: TournamentFixture[];
  standings: TournamentStanding[];
  results: TournamentResult[];
  winnerId?: string;
}

export interface Trophy {
  id: string;
  tournamentId: string;
  title: string;
  awardedAt: Timestamp;
}

export interface StorageSnapshot {
  version: 1;
  savedAt: Timestamp;
  profile: UserProfile;
  statistics: TrainingStatistics;
  attempts: TrainingAttempt[];
  rating: UserRating | null;
  games: GameRecord[];
  analyses: GameAnalysis[];
  tournaments: Tournament[];
  trophies: Trophy[];
}

export interface StorageAdapter {
  load(profileId: string): Promise<StorageSnapshot | null>;
  save(snapshot: StorageSnapshot): Promise<void>;
  remove(profileId: string): Promise<void>;
}
