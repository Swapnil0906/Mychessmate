import type { SessionStart, TrainingAttempt, TrainingSession, TrainingStorage } from "../storage.ts";
import { addAnswer, emptySummary } from "./statistics.ts";
import { feedbackMs, type CoordinateConfig } from "./coordinate.ts";
import { sameAnswer, saveAnswer, type PracticeCheckpoint } from "./practiceStorage.ts";
import { check } from "./validation.ts";
import { adaptiveSummary, reconstruct, selectionSnapshot, type AdaptiveState, type SelectionRecord } from "./adaptive.ts";
import { loadAdaptive } from "./adaptiveClient.ts";
import type { SelectionSnapshot, WeightedStrategy } from "./selection.ts";

type Phase = "active" | "inspect" | "feedback" | "paused" | "completing" | "completed" | "error";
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

type Clock = typeof browserClock;

interface Exercise<C, P, Q, Input, A extends TrainingAttempt, R> {
  mode: A["mode"];
  notationSettings?(config: C): Pick<NonNullable<SessionStart["practice"]>, "direction" | "difficulty">;
  valid: (value: unknown) => value is C;
  initial: () => P;
  recovery: {
    save(id: string, data: PracticeCheckpoint<C, P, A>): Promise<void>;
    load(id: string): Promise<PracticeCheckpoint<C, P, A> | null>;
    select(id: string): Promise<void>;
    remove(id: string): Promise<void>;
  };
  draw(pool: P, config: C, clock: Clock): { question: Q; pool: P };
  adaptiveDraw(pool: P, config: C, options: { strategy: WeightedStrategy; snapshot: SelectionSnapshot }, clock: Clock): {
    question: Q; pool: P; metadata: { bucket: SelectionRecord["bucket"] | null; targetSkill: SelectionRecord["targetSkill"] | null; version: string };
  };
  grade(question: Q, input: Input, responseMs: number, config: C): Omit<A, "id" | "sessionId" | "attemptedAt"> | null;
  waitForDemo?(config: C): boolean;
  accepts?(config: C, answer: A): boolean;
  results(answers: A[]): R;
  inspect?(config: C): boolean;
  prefetch?: boolean;
}

export function createPractice<C extends CoordinateConfig, P extends { balance: number }, Q, Input,
  A extends TrainingAttempt, R>(exercise: Exercise<C, P, Q, Input, A, R>) {
  type Checkpoint = PracticeCheckpoint<C, P, A>;
  const { mode, recovery, valid, results: sessionResults } = exercise;
  const belongs = (row: TrainingAttempt): row is A => row.mode === mode;

  async function startRun(config: C, store: TrainingStorage, clock = browserClock) {
    check(valid(config), "Invalid practice configuration");
    const id = clock.id();
    const adaptive = config.strategy && config.strategy !== "standard" ? await loadAdaptive(store, id) : undefined;
    const start = clock.wall();
    const checkpoint: Checkpoint = {
      config, elapsed: 0, pool: exercise.initial(),
      deadline: config.format === "timed" ? start + config.seconds * 1000 : undefined,
    };
    await recovery.save(id, checkpoint);
    try {
      await recovery.select(id);
      await store.startSession({
        id, mode, orientation: config.orientation, startedAt: new Date(start).toISOString(),
        practice: { format: config.format, strategy: config.strategy ?? "standard", ...exercise.notationSettings?.(config) },
      });
    } catch (error) {
      await recovery.remove(id);
      throw error;
    }
    return new Run(id, checkpoint, store, [], clock, adaptive);
  }

  async function restoreRun(session: TrainingSession, store: TrainingStorage, clock = browserClock) {
    const saved = await recovery.load(session.id);
    if (!saved) return null;
    check(session.status === "active" && session.mode === mode &&
      saved.config.orientation === session.orientation, "Checkpoint does not match this session");
    if (saved.config.format === "timed") {
      // Older Step 5 checkpoints stored only foreground elapsed time.
      const deadline = Date.parse(session.startedAt) + saved.config.seconds * 1000;
      check(saved.deadline === undefined || saved.deadline === deadline, "Invalid challenge deadline");
      saved.deadline = deadline;
      if (saved.pending) check(Date.parse(saved.pending.attemptedAt) < deadline, "Answer after deadline");
    }
    const rows = await store.sessionAttempts(session.id);
    const answers = rows.filter(belongs);
    if (exercise.accepts) {
      const accepts = exercise.accepts;
      check(answers.every(row => accepts(saved.config, row)) &&
        (!saved.pending || accepts(saved.config, saved.pending)), "Mismatched exercise");
    }
    // The outgoing page may have committed its pending write after the active
    // session list was read. Reconcile against the fresh rows before replaying.
    const current = await store.getSession(session.id);
    check(current?.status === "active" && current.attempts === answers.length &&
      current.correct === answers.filter(answer => answer.correct).length, "Session changed during recovery");
    const adaptive = saved.config.strategy && saved.config.strategy !== "standard"
      ? await loadAdaptive(store, session.id) : undefined;
    if (adaptive) check(answers.every(a => adaptive.schedule.history.seen.has(a.id)), "Incomplete adaptive history");
    const run = new Run(session.id, saved, store, answers, clock, adaptive);
    await recovery.save(session.id, saved);
    await recovery.select(session.id);
    return run;
  }

  // One instance per session. React observes transitions, never owns timer origins.
  class Run {
    readonly id: string;
    readonly config: C;
    readonly deadline?: number;
    private store: TrainingStorage;
    private clock: typeof browserClock;
    private pool: P;
    private prepared?: { question: Q; pool: P };
    private selection?: SelectionRecord;
    private adaptive?: AdaptiveState;
    adaptation?: ReturnType<typeof adaptiveSummary>;
    private elapsed: number;
    private runningSince?: number;
    private responseStart?: number;
    private feedbackUntil = 0;
    private hidden = false;
    private saving = false;
    private closing = false;
    private pending?: A;
    private listeners = new Set<() => void>();
    private revision = 0;

    phase: Phase = "paused";
    question?: Q;
    feedback?: A;
    summary = emptySummary();
    results?: R;
    ending?: End;

    constructor(id: string, checkpoint: Checkpoint, store: TrainingStorage,
      answers: A[] = [], clock = browserClock, adaptive?: AdaptiveState) {
      this.adaptive = adaptive;
      this.id = id;
      this.config = checkpoint.config;
      this.deadline = checkpoint.deadline;
      check(valid(this.config) && (this.config.format !== "timed" || Number.isSafeInteger(this.deadline)),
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
      return recovery.save(this.id, {
        config: this.config, elapsed: this.duration(), pool: this.pool, deadline: this.deadline,
        pending: this.pending, ending: this.ending,
      });
    }

    private fresh() {
      const strategy = this.config.strategy;
      if (strategy && strategy !== "standard") {
        const snapshot = selectionSnapshot(this.adaptive!, this.clock.wall());
        const draw = exercise.adaptiveDraw(this.pool, this.config, { strategy, snapshot }, this.clock);
        const { bucket, targetSkill, version } = draw.metadata;
        check(bucket && targetSkill, "Missing adaptive selection");
        this.selection = { strategy, bucket, targetSkill, version };
        // The shared controller counts orientation on acceptance only.
        this.prepared = { question: draw.question, pool: { ...draw.pool, balance: this.pool.balance } };
      }
      const next = this.prepared ?? exercise.draw(this.pool, this.config, this.clock);
      this.prepared = undefined;
      if (!this.remaining()) return this.end();
      this.pool = next.pool;
      this.question = next.question;
      this.feedback = undefined;
      this.responseStart = undefined;
      this.phase = "active";
      this.publish();
    }

    // Demonstrations count toward session duration, never toward response time.
    readyCurrent() {
      if (!this.question || this.phase !== "active") return;
      if (exercise.waitForDemo?.(this.config)) this.runningSince ??= this.clock.now();
      else this.ready(this.question);
    }

    ready(question: Q) {
      if (this.phase !== "active" || question !== this.question || this.responseStart !== undefined) return;
      this.responseStart = this.clock.now();
      this.runningSince ??= this.responseStart;
    }

    answer(question: Q, input: Input) {
      if (this.phase !== "active" || this.question !== question || this.responseStart === undefined) return;
      const now = this.clock.now();
      const wall = this.clock.wall();
      if (this.remaining(wall) === 0) return this.end();
      const graded = exercise.grade(question, input, Math.max(0, now - this.responseStart), this.config);
      if (!graded) return;
      const answer = {
        ...(this.selection && { selection: this.selection }),
        ...graded, id: this.clock.id(), sessionId: this.id, attemptedAt: new Date(wall).toISOString(),
      } as A;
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

    prepare() {
      if (!this.adaptive && exercise.prefetch && !this.prepared && this.phase === "feedback" && !this.fixedDone && this.remaining()) {
        this.prepared = exercise.draw(this.pool, this.config, this.clock);
      }
    }

    advance = () => {
      if (this.phase === "inspect") this.fresh();
    };

    // The wall deadline continues even when JS timers and the response clock stop.
    tick() {
      if (this.remaining() === 0) return this.end();
      if (this.phase !== "feedback" && this.phase !== "active") return;
      if (this.phase === "feedback" && this.clock.now() >= this.feedbackUntil && !this.pending) {
        if (this.fixedDone) this.end();
        else if (exercise.inspect?.(this.config)) {
          this.phase = "inspect";
          this.publish();
        } else this.fresh();
      }
    }

    nextDelay() {
      const remaining = this.remaining();
      const feedback = this.phase === "feedback" && !this.pending ? this.feedbackUntil - this.clock.now() : Infinity;
      return Math.max(1, Math.ceil(Math.min(remaining, feedback)));
    }

    pause = () => {
      this.hidden = true;
      if (this.phase === "inspect") {
        this.stop();
        void this.checkpoint().catch(() => this.fail());
        return;
      }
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
      if (this.phase === "inspect") this.runningSince ??= this.clock.now();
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
      // The in-flight flush already saved the answer without this exit decision.
      // Update recovery immediately, leaving the single writer to finalize.
      if (this.saving) void this.checkpoint().catch(() => this.fail());
      else void this.flush();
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
          if (this.adaptive && !this.adaptive.schedule.history.seen.has(this.pending.id)) {
            const last = this.adaptive.schedule.history.last;
            // Late rows (including timestamp ties with earlier IDs) require ordered replay.
            this.adaptive = last && this.pending.attemptedAt <= last.attemptedAt
              ? await loadAdaptive(this.store, this.id)
              : reconstruct([this.pending], this.id, this.adaptive);
            check(this.adaptive.schedule.history.seen.has(this.pending.id), "Missing committed answer");
          }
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
        const results = sessionResults(attempts.filter(belongs));
        if (this.adaptive && this.config.strategy && this.config.strategy !== "standard") {
          this.adaptation = adaptiveSummary(this.adaptive, attempts, this.config.strategy);
        }
        const session = await this.store.getSession(this.id);
        if (!session) throw new Error("Session missing");
        if (session.status === "active") {
          const endedAt = new Date(this.deadline !== undefined && status === "completed"
            ? this.deadline : this.clock.wall()).toISOString();
          if (status === "completed") await this.store.completeSession(this.id, endedAt);
          else await this.store.abandonSession(this.id, endedAt);
        }
        await recovery.remove(this.id);
        this.results = results;
        this.adaptive = undefined;
        this.phase = "completed";
        this.publish();
      } catch {
        this.fail();
      } finally {
        this.closing = false;
      }
    }
  }

  return { Run, start: startRun, restore: restoreRun };
}
