import assert from "node:assert/strict";
import test from "node:test";
import { Chess, type Square } from "chess.js";
import { defaultConfig, nextQuestion } from "../src/lib/training/coordinate.ts";
import { assessSkills } from "../src/lib/training/mastery.ts";
import { collectReviews, reviewSchedules } from "../src/lib/training/scheduler.ts";
import { summarizeSkills } from "../src/lib/training/skillProfiles.ts";
import { selectCoordinate, selectNotation, type SelectionPool } from "../src/lib/training/selection.ts";
import { drawNotation, notationDefaults, type NotationPool } from "../src/lib/training/notation/trainer.ts";
import { questionKey } from "../src/lib/training/notation/generator.ts";
import { levels } from "../src/lib/training/notation/moves.ts";

const now = Date.UTC(2026, 0, 31);
const empty = { balance: 0, remaining: [] };
function seed(n: number) {
  return () => ((n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}
function rows(target: Square, count: number, hits = 0, age = 0) {
  return Array.from({ length: count }, (_, i) => ({
    id: target + i, sessionId: "test", attemptedAt: new Date(now - age - count + i + 1).toISOString(),
    mode: "coordinate", target, selected: i < hits ? target : "h8", correct: i < hits,
    orientation: "white", responseMs: 800,
  }));
}
function snapshot(input: unknown[]) {
  const state = collectReviews(input);
  const report = summarizeSkills(state.history);
  return { profiles: report.profiles, mastery: assessSkills(report),
    schedules: reviewSchedules(state, new Date(now).toISOString()), asOfMs: now };
}
const cold = { strategy: "adaptive", snapshot: snapshot([]) } as const;
const mixed = snapshot([...rows("a1", 10), ...rows("b1", 1, 0, 600000), ...rows("c1", 10, 10)]);

test("cold start explores only individual oriented squares with a three-draw cooldown", () => {
  function run() {
    const random = seed(33);
    let pool: SelectionPool = empty;
    const targets: Square[] = [];
    for (let i = 0; i < 256; i++) {
      const result = selectCoordinate(pool, { ...defaultConfig, orientation: "mixed" }, cold, random);
      const { target, orientation } = result.question;
      assert.equal(result.metadata.bucket, "exploration");
      assert.equal(result.metadata.targetSkill, `coordinate:square:${target}:orientation:${orientation}`);
      assert.ok(!targets.slice(-3).includes(target));
      targets.push(target);
      pool = result.pool;
      assert.ok(Math.abs(pool.balance) <= 1);
    }
    assert.ok(new Set(targets).size >= 58);
    return targets;
  }
  assert.deepEqual(run(), run());
  assert.equal(selectCoordinate(empty, { ...defaultConfig, orientation: "black" }, cold, seed(2)).question.orientation, "black");
});

test("standard draws preserve the original generators and consume no extra randomness", () => {
  const standard = { strategy: "standard" } as const;
  assert.deepEqual(selectCoordinate(empty, defaultConfig, standard, seed(1)).question,
    nextQuestion(empty, "white", seed(1)).question);
  const config = { ...notationDefaults, difficulty: "mixed", orientation: "mixed" } as const;
  assert.deepEqual(selectNotation(empty, config, standard, seed(2), "same").question,
    drawNotation(empty, config, { random: seed(2), id: () => "same" }).question);
});

test("seeded bucket frequencies follow probabilities independently of candidate counts", () => {
  const expected = { adaptive: [50, 25, 15, 10], weaknessFocus: [75, 15, 5, 5], scheduledReview: [15, 75, 5, 5] };
  for (const strategy of ["adaptive", "weaknessFocus", "scheduledReview"] as const) {
    const random = seed(734);
    const counts = { weakness: 0, review: 0, exploration: 0, maintenance: 0 };
    const start = performance.now();
    for (let i = 0; i < 10000; i++) {
      const result = selectCoordinate(empty, defaultConfig, { strategy, snapshot: mixed }, random);
      counts[result.metadata.bucket!]++;
    }
    console.log(strategy, counts, "10000 selections ms", performance.now() - start);
    Object.values(counts).forEach((n, i) => assert.ok(Math.abs(n / 100 - expected[strategy][i]) < 1.5));
  }
});

test("unavailable buckets redistribute proportionally and low confidence stays exploratory", () => {
  const options = { strategy: "adaptive", snapshot: snapshot([...rows("a1", 10), ...rows("b1", 9)]) } as const;
  const draw = (roll: number) => selectCoordinate(empty, defaultConfig, options, () => roll).metadata;
  assert.equal(draw(50 / 65 - 0.0001).bucket, "weakness");
  assert.equal(draw(50 / 65 + 0.0001).bucket, "exploration");
  const low = selectCoordinate(empty, defaultConfig, { strategy: "adaptive", snapshot: snapshot(rows("a8", 9)) }, () => 0);
  assert.equal(low.metadata.mastery?.classification, "Weak");
  assert.equal(low.metadata.bucket, "exploration");
  assert.equal(low.metadata.reason, "Collect more evidence");
});

test("lower mastery and longer overdue durations win more draws without starving alternatives", () => {
  const data = snapshot([...rows("a1", 10), ...rows("b1", 10, 3), ...rows("c1", 10, 0, 8 * 86400000),
    ...rows("d1", 10, 0, 600000)]);
  const random = seed(7);
  const counts = new Map<Square, number>();
  for (let i = 0; i < 4000; i++) {
    const { question, metadata } = selectCoordinate(empty, defaultConfig, { strategy: "adaptive", snapshot: data }, random);
    const s = question.target;
    if (s === "c1" || s === "d1") assert.equal(metadata.bucket, "review");
    counts.set(s, (counts.get(s) ?? 0) + 1);
  }
  assert.ok(counts.get("a1")! > 1.5 * counts.get("b1")! && counts.get("b1")! > 0);
  assert.ok(counts.get("c1")! > 3 * counts.get("d1")! && counts.get("d1")! > 0);
});

test("bounded weights handle extreme elapsed time and reject invalid randomness", () => {
  for (const value of [0, 1 - Number.EPSILON]) {
    const result = selectCoordinate(empty, defaultConfig, {
      strategy: "adaptive", snapshot: { ...mixed, asOfMs: Number.MAX_VALUE },
    }, () => value);
    assert.ok(result.metadata.targetSkill);
  }
  for (const value of [NaN, -1, 1, Infinity]) {
    assert.throws(() => selectCoordinate(empty, defaultConfig, cold, () => value), RangeError);
  }
});

test("notation targets a direction-specific piece and reports bounded same-level fallback", () => {
  const config = { ...notationDefaults, direction: "observeWrite", orientation: "black" } as const;
  function draw(second: number) {
    const rolls = [0, second];
    return selectNotation(empty, config, cold, () => rolls.shift() ?? 0, "target");
  }
  const pawn = draw(0.2);
  assert.equal(pawn.metadata.targetSkill, "notation:direction:observeWrite:piece:p");
  assert.equal(pawn.question.piece, "p");
  assert.equal(pawn.metadata.fallbackReason, null);
  const fallback = draw(0.99);
  assert.equal(fallback.metadata.requested.target?.piece, "k");
  assert.ok(fallback.metadata.fallbackReason);
  assert.equal(fallback.question.source, "curated");
  assert.notEqual(fallback.question.piece, "k");
  assert.equal(fallback.question.difficulty, "beginner");
  assert.equal(fallback.question.orientation, "black");
  assert.deepEqual(draw(0.99), fallback);
});

test("mixed notation respects level pools, directions, orientation and distinct legal moves", () => {
  let pool: NotationPool = empty;
  const random = seed(734);
  for (const direction of ["readExecute", "observeWrite"] as const) {
    const config = { ...notationDefaults, direction, difficulty: "mixed", orientation: "mixed" } as const;
    const seen = new Set<string>();
    for (let i = 0; i < 4; i++) {
      const { question, metadata, pool: next } = selectNotation(pool, config, cold, random, String(i));
      assert.ok(metadata.targetSkill?.startsWith(`notation:direction:${direction}:`));
      assert.notEqual(questionKey(question), pool.previous);
      assert.equal(new Chess(question.fenBefore).move(question.san, { strict: true }).after, question.fenAfter);
      if (!metadata.fallbackReason && metadata.requested.target?.category) {
        assert.ok(question.categories.includes(metadata.requested.target.category));
      }
      seen.add(question.difficulty);
      pool = next;
      assert.ok(Math.abs(pool.balance) <= 1);
    }
    assert.deepEqual(seen, new Set(levels));
  }
});
