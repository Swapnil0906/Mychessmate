import type { Square } from "chess.js";
import type { CoordinateAttempt, TrainingSession, TrainingStorage } from "../storage.ts";
import { addAnswer, emptySummary } from "./statistics.ts";
import {
  evaluate, feedbackMs, nextQuestion, sessionResults, validConfig,
  type CoordinateConfig, type Pool, type Question,
} from "./coordinate.ts";
import { coordinateRecovery, sameAnswer, saveAnswer, type Checkpoint } from "./coordinateStorage.ts";
import { check } from "./validation.ts";

type Phase = "active" | "feedback" | "paused" | "completing" | "completed" | "error";
type End = "completed" | "abandoned";

// randomUUID requires a secure context. Local phone testing can use HTTP.
export function trainingId() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("");
}

const browserClock = {
  now: () => performance.now(),
  wall: () => Date.now(),
  id: trainingId,
  random: () => Math.random(),
};

export async function startCoordinateRun(config: CoordinateConfig, store: TrainingStorage, clock = browserClock) {
  check(validConfig(config), "Invalid coordinate configuration");
  const id = clock.id();
  const start = clock.wall();
  const checkpoint: Checkpoint = {
    config, elapsed: 0, pool: { remaining: [], balance: 0 },
    deadline: config.format === "timed" ? start + config.seconds * 1000 : undefined,
  };
  await coordinateRecovery.save(id, checkpoint);
  try {
    await coordinateRecovery.select(id);
    await store.startSession({
      id, mode: "coordinate", orientation: config.orientation, startedAt: new Date(start).toISOString(),
    });
  } catch (error) {
    await coordinateRecovery.remove(id);
    throw error;
  }
  return new CoordinateRun(id, checkpoint, store, [], clock);
}

export async function restoreCoordinateRun(session: TrainingSession, store: TrainingStorage, clock = browserClock) {
  const saved = await coordinateRecovery.load(session.id);
  if (!saved) return null;
  check(session.status === "active" && session.mode === "coordinate" &&
    saved.config.orientation === session.orientation, "Checkpoint does not match this session");
  if (saved.config.format === "timed") {
    // Older Step 5 checkpoints stored only foreground elapsed time.
    const deadline = Date.parse(session.startedAt) + saved.config.seconds * 1000;
    check(saved.deadline === undefined || saved.deadline === deadline, "Invalid challenge deadline");
    saved.deadline = deadline;
    if (saved.pending) check(Date.parse(saved.pending.attemptedAt) < deadline, "Answer after deadline");
  }
  const rows = await store.sessionAttempts(session.id);
  const answers = rows.filter(a => a.mode === "coordinate");
  // The outgoing page may have committed its pending write after the active
  // session list was read. Reconcile against the fresh rows before replaying.
  const current = await store.getSession(session.id);
  check(current?.status === "active" && current.attempts === answers.length &&
    current.correct === answers.filter(answer => answer.correct).length, "Session changed during recovery");
  const run = new CoordinateRun(session.id, saved, store, answers, clock);
  await coordinateRecovery.save(session.id, saved);
  await coordinateRecovery.select(session.id);
  return run;
}

// One instance per session. React observes transitions, never owns timer origins.
export class CoordinateRun {
  readonly id: string;
  readonly config: CoordinateConfig;
  readonly deadline?: number;
  private store: TrainingStorage;
  private clock: typeof browserClock;
  private pool: Pool;
  private elapsed: number;
  private runningSince?: number;
  private responseStart?: number;
  private feedbackUntil = 0;
  private hidden = false;
  private saving = false;
  private closing = false;
  private pending?: CoordinateAttempt;
  private listeners = new Set<() => void>();
  private revision = 0;

  phase: Phase = "paused";
  question?: Question;
  feedback?: CoordinateAttempt;
  summary = emptySummary();
  results?: ReturnType<typeof sessionResults>;
  ending?: End;

  constructor(id: string, checkpoint: Checkpoint, store: TrainingStorage,
    answers: CoordinateAttempt[] = [], clock = browserClock) {
    this.id = id;
    this.config = checkpoint.config;
    this.deadline = checkpoint.deadline;
    check(validConfig(this.config) && (this.config.format !== "timed" || Number.isSafeInteger(this.deadline)),
      "Missing or invalid challenge settings");
    this.pool = checkpoint.pool;
    this.elapsed = checkpoint.elapsed;
    this.pending = checkpoint.pending;
    this.ending = checkpoint.ending;
    this.store = store;
    this.clock = clock;
    this.summary = answers.reduce(addAnswer, emptySummary());
    if (this.pending) {
      const committed = answers.find(row => row.id === this.pending?.id);
      if (committed) {
        check(sameAnswer(this.pending, committed), "Conflicting pending attempt");
        this.pending = undefined;
      } else {
        this.summary = addAnswer(this.summary, this.pending);
      }
    }
    if (this.config.orientation === "mixed") {
      const balance = answers.reduce((sum, a) => sum + (a.orientation === "white" ? 1 : -1), 0);
      this.pool = { ...this.pool, balance: balance + (this.pending ? (this.pending.orientation === "white" ? 1 : -1) : 0) };
    }
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  snapshot = () => this.revision;
  private publish() {
    this.revision++;
    this.listeners.forEach(listener => listener());
  }

  private get limit() {
    return this.config.format === "timed" ? this.config.seconds * 1000 : Infinity;
  }
  private get fixedDone() {
    return this.config.format === "fixed" && this.summary.attempts >= this.config.questions;
  }
  duration(now = this.clock.now()) {
    if (this.deadline !== undefined && !this.ending) {
      return this.limit - this.remaining();
    }
    return Math.min(this.limit, this.elapsed + (this.runningSince === undefined ? 0 : now - this.runningSince));
  }
  remaining(wall = this.clock.wall()) {
    return this.deadline === undefined ? Infinity : Math.max(0, Math.min(this.limit, this.deadline - wall));
  }
  private stop() {
    this.elapsed = this.duration();
    this.runningSince = undefined;
    this.responseStart = undefined;
  }

  private checkpoint() {
    return coordinateRecovery.save(this.id, {
      config: this.config, elapsed: this.duration(), pool: this.pool, deadline: this.deadline,
      pending: this.pending, ending: this.ending,
    });
  }

  private fresh() {
    const next = nextQuestion(this.pool, this.config.orientation, this.clock.random);
    this.pool = next.pool;
    this.question = next.question;
    this.feedback = undefined;
    this.responseStart = undefined;
    this.phase = "active";
    this.publish();
  }

  // Called once the enabled board for this exact question has mounted.
  ready(question: Question) {
    if (this.phase !== "active" || question !== this.question || this.responseStart !== undefined) return;
    this.responseStart = this.clock.now();
    this.runningSince ??= this.responseStart;
  }

  answer(question: Question, square: Square) {
    if (this.phase !== "active" || this.question !== question || this.responseStart === undefined) return;
    const now = this.clock.now();
    const wall = this.clock.wall();
    if (this.remaining(wall) === 0) return this.end();
    const answer: CoordinateAttempt = {
      ...evaluate(question, square, this.responseStart, now), id: this.clock.id(),
      sessionId: this.id, mode: "coordinate", attemptedAt: new Date(wall).toISOString(),
    };
    this.phase = "feedback";
    this.feedback = this.pending = answer;
    this.summary = addAnswer(this.summary, answer);
    if (this.config.orientation === "mixed") {
      this.pool = { ...this.pool, balance: this.pool.balance + (answer.orientation === "white" ? 1 : -1) };
    }
    this.feedbackUntil = now + (answer.correct ? feedbackMs.correct : feedbackMs.incorrect);
    if (this.fixedDone) this.stop();
    this.publish();
    void this.flush();
  }

  // The wall deadline continues even when JS timers and the response clock stop.
  tick() {
    if (this.remaining() === 0) return this.end();
    if (this.phase !== "feedback" && this.phase !== "active") return;
    if (this.phase === "feedback" && this.clock.now() >= this.feedbackUntil && !this.pending) {
      if (this.fixedDone) this.end();
      else this.fresh();
    }
  }

  nextDelay() {
    const remaining = this.remaining();
    const feedback = this.phase === "feedback" && !this.pending ? this.feedbackUntil - this.clock.now() : Infinity;
    return Math.max(1, Math.ceil(Math.min(remaining, feedback)));
  }

  pause = () => {
    this.hidden = true;
    if (this.phase !== "active" && this.phase !== "feedback") return;
    if (!this.remaining()) return this.end();
    this.stop();
    this.question = undefined;
    this.phase = "paused";
    this.publish();
    void this.checkpoint().catch(() => this.fail());
  };

  resume = () => {
    this.hidden = false;
    if (this.phase !== "paused") return this.tick();
    if (this.ending || this.fixedDone || !this.remaining()) this.end();
    else if (this.pending) void this.flush();
    else this.fresh();
  };

  end = () => {
    if (this.closing || this.phase === "completing" || this.phase === "completed" || this.phase === "error") return;
    this.stop();
    this.ending ??= this.config.format === "free" || this.fixedDone || !this.remaining()
      ? "completed" : "abandoned";
    this.phase = "completing";
    this.publish();
    void this.flush();
  };

  private fail() {
    if (this.phase === "completed") return;
    this.stop();
    this.phase = "error";
    this.publish();
  }

  retry = () => {
    if (this.phase !== "error") return;
    this.phase = this.ending ? "completing" : "paused";
    this.publish();
    void this.flush();
  };

  private async flush() {
    if (this.saving || this.closing) return;
    this.saving = true;
    try {
      await this.checkpoint();
      if (this.pending) {
        await saveAnswer(this.store, this.pending);
        this.pending = undefined;
      }
    } catch {
      this.fail();
      return;
    } finally {
      this.saving = false;
    }
    if (this.ending) await this.finish(this.ending);
    else if (this.phase === "paused" && !this.hidden) this.resume();
    else {
      this.tick();
      this.publish();
    }
  }

  private async finish(status: End) {
    this.closing = true;
    try {
      const attempts = await this.store.sessionAttempts(this.id);
      const results = sessionResults(attempts.filter(a => a.mode === "coordinate"));
      const session = await this.store.getSession(this.id);
      if (!session) throw new Error("Session missing");
      if (session.status === "active") {
        const endedAt = new Date(this.deadline !== undefined && status === "completed"
          ? this.deadline : this.clock.wall()).toISOString();
        if (status === "completed") await this.store.completeSession(this.id, endedAt);
        else await this.store.abandonSession(this.id, endedAt);
      }
      await coordinateRecovery.remove(this.id);
      this.results = results;
      this.phase = "completed";
      this.publish();
    } catch {
      this.fail();
    } finally {
      this.closing = false;
    }
  }
}
