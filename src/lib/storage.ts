import type { Square } from "chess.js";
import { defaults, modes, themeIds, type Preferences } from "./themes";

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
  id: string;
  attemptedAt: Timestamp;
  orientation: BoardOrientation;
  correct: boolean;
  responseMs: number;
}

export interface CoordinateAttempt extends Attempt {
  mode: "coordinate";
  target: Square;
  selected: Square;
}

export interface NotationAttempt extends Attempt {
  mode: "notation";
  fenBefore: string;
  targetSan: string;
  played: { from: Square; to: Square; promotion?: "q" | "r" | "b" | "n" };
}

export type TrainingAttempt = CoordinateAttempt | NotationAttempt;

export interface PerformanceMetrics {
  attempts: number;
  correct: number;
  totalResponseMs: number;
  lastAttemptAt?: Timestamp;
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
