import assert from "node:assert/strict";
import test from "node:test";
import { assessSkill, assessSkills, classifyMastery, masteryV1 } from "../src/lib/training/mastery.ts";
import { buildSkillProfiles, collectSkills, summarizeSkills } from "../src/lib/training/skillProfiles.ts";
import { curatedMoves } from "../src/lib/training/notation/fixtures.ts";
import { gradeNotation, gradeWriting, type Prompt } from "../src/lib/training/notation/trainer.ts";

const at = (i: number) => new Date(1700000000000 + i * 1000).toISOString();
function answers(pattern: string, responseMs = 1000) {
  return Array.from(pattern, (bit, i) => ({
    id: String(i), sessionId: "test", attemptedAt: at(i), correct: bit === "1", responseMs,
    mode: "coordinate", target: "e4", selected: bit === "1" ? "e4" : "d4", orientation: "white",
  }));
}
const profile = (pattern: string, ms?: number) => buildSkillProfiles(answers(pattern, ms)).profiles.coordinate;
const score = (pattern: string, ms?: number) => assessSkill(profile(pattern, ms));
const close = (x: number | null, y: number) => assert.ok(x !== null && Math.abs(x - y) < 1e-12, `${x} != ${y}`);
const question: Prompt = { ...curatedMoves[0], id: "q", source: "curated", orientation: "black" };
const play = { ...gradeNotation(question, question, 6000)!, id: "p", sessionId: "p", attemptedAt: at(1) };
const write = { ...gradeWriting(question, question.san, 12000)!, id: "w", sessionId: "w", attemptedAt: at(2) };

test("empty skills have a neutral prior, no score and no confidence", () => {
  const all = assessSkills(buildSkillProfiles([]));
  assert.equal(Object.keys(all).length, 278);
  for (const result of Object.values(all)) {
    assert.equal(result.rawAccuracy, null);
    assert.equal(result.adjustedAccuracy, 0.5);
    assert.equal(result.confidence, 0);
    assert.equal(result.mastery, null);
    assert.equal(result.fluency, null);
    assert.equal(result.classification, "Unexplored");
  }
});

test("single outcomes are smoothed and insufficient evidence stays Learning", () => {
  assert.equal(score("1").mastery, 60);
  assert.equal(score("0").mastery, 40);
  assert.equal(score("0000").classification, "Learning");
  assert.equal(score("00000").classification, "Weak");
  const pair = score("01");
  close(pair.adjustedAccuracy, 3 / (5 + 2 ** (-1 / 20)));
  assert.equal(pair.lastAttemptAt, at(1));
});

test("classification cutoffs use unrounded scores and actual evidence", () => {
  for (const [value, expected] of [[39.999, "Weak"], [40, "Developing"], [59.999, "Developing"],
    [60, "Proficient"], [79.999, "Proficient"], [80, "Strong"], [89.999, "Strong"], [90, "Mastered"]] as const) {
    assert.equal(classifyMastery(value, 30), expected);
  }
  assert.equal(classifyMastery(99, 29), "Strong");
  assert.ok(score("1".repeat(22)).mastery! < 90);
  assert.ok(score("1".repeat(23)).mastery! >= 90);
  assert.equal(score("1".repeat(29)).classification, "Strong");
  assert.equal(score("1".repeat(30)).classification, "Mastered");
});

test("recency distinguishes opposite trends and allows both reversals", () => {
  const hits = "1".repeat(100), misses = "0".repeat(100);
  const rising = score(misses + hits), falling = score(hits + misses);
  assert.equal(rising.rawAccuracy, falling.rawAccuracy);
  assert.equal(rising.classification, "Mastered");
  assert.equal(falling.classification, "Weak");
  assert.equal(score(hits + misses + hits).classification, "Mastered");
  assert.ok(score("0000011111").adjustedAccuracy > score("1111100000").adjustedAccuracy);
  assert.equal(falling.fluency, null);
  assert.deepEqual(falling.limitations, ["bounded-history", "no-recent-correct"]);
});

test("normalize before pooling exercise medians and count each ID once", () => {
  const all = assessSkills(buildSkillProfiles([...answers("1"), play, write, play]));
  assert.equal(all.coordinate.fluency, 1);
  assert.equal(all["notation:direction:readExecute"].fluency, 1 / 2);
  assert.equal(all["notation:direction:observeWrite"].fluency, 1 / 3);
  assert.equal(all.notation.fluency, 1 / 2.5);
  assert.equal(all.overall.fluency, 1 / 2);
  assert.equal(all.overall.timingEvidenceCount, 3);
  close(all.overall.mastery, 90 * all.overall.adjustedAccuracy);
});

test("fast misses never improve fluency and old hits expire from timing", () => {
  const rows = answers("101", 2000);
  rows[1].responseMs = 1;
  rows[2].responseMs = 4000;
  const p = buildSkillProfiles(rows).profiles.coordinate;
  assert.equal(assessSkill(p).fluency, 1 / 3);
  assert.equal(assessSkill(p, { ...masteryV1, timingWindow: 1 }).fluency, 1 / 4);
  assert.equal(score("1" + "0".repeat(20)).fluency, null);
  assert.equal(score("1", 5).fluency, 1);
});

test("legacy metadata and unsupported durations fall back to accuracy explicitly", () => {
  const legacy = { ...play, execution: undefined };
  const result = assessSkill(buildSkillProfiles([legacy, write]).profiles.notation);
  assert.deepEqual(result.limitations, ["unknown-exercise"]);
  assert.equal(result.timingEvidenceCount, 1);
  assert.equal(result.fluency, null);
  assert.equal(result.mastery, result.adjustedAccuracy * 100);
  const p = profile("1");
  for (const responseMs of [null, 0, -1, NaN, Infinity, Number.MAX_VALUE]) {
    const item = assessSkill({ ...p, observations: [{ exercise: "coordinate", correct: true, responseMs }] });
    assert.deepEqual(item.limitations, ["invalid-timing"]);
    assert.equal(item.timingEvidenceCount, 0);
    assert.equal(item.mastery, 60);
  }
});

test("ring wrap preserves chronology, confidence and deterministic incremental results", () => {
  const rows = answers("0".repeat(123) + "1".repeat(99));
  const first = collectSkills(rows.slice(0, 160));
  const before = assessSkills(summarizeSkills(first));
  const next = summarizeSkills(collectSkills(rows.slice(160), first));
  assert.deepEqual(assessSkills(summarizeSkills(first)), before);
  assert.deepEqual(assessSkills(next), assessSkills(buildSkillProfiles(rows.slice().reverse())));
  const p = next.profiles.coordinate;
  assert.equal(p.recent.length, 10);
  assert.equal(p.observations?.length, 100);
  assert.equal(p.observations?.[0].correct, false);
  const result = assessSkill(p);
  const sum = (1 - 2 ** -5) / (1 - 2 ** (-1 / 20));
  close(result.weightedCount, sum);
  close(result.adjustedAccuracy, (2 + sum - 2 ** (-99 / 20)) / (4 + sum));
  assert.equal(result.rawAccuracy, 99 / 222);
  assert.equal(result.confidence, 22200 / 232);
  assert.ok(result.confidence > before.coordinate.confidence);
});

test("model overrides are versioned, validated and independent of defaults", () => {
  const p = profile("01", 2000);
  const custom = assessSkill(p, { ...masteryV1, version: "test", halfLife: 1,
    referenceMs: { ...masteryV1.referenceMs, coordinate: 2000 } });
  assert.equal(custom.modelVersion, "test");
  assert.equal(custom.weightedCount, 1.5);
  assert.equal(custom.fluency, 1);
  assert.equal(assessSkill(p).fluency, 0.5);
  for (const changes of [{ halfLife: 0 }, { accuracyWindow: 101 }, { timingWindow: -1 }, { strong: NaN }]) {
    assert.throws(() => assessSkill(p, { ...masteryV1, ...changes }), RangeError);
  }
});

test("extreme durations and saturated histories keep estimates finite and bounded", () => {
  for (const ms of [Number.MIN_VALUE, Number.MAX_SAFE_INTEGER]) {
    const r = score("1".repeat(1000), ms);
    assert.equal(r.attempts, 1000);
    assert.notEqual(r.fluency, null);
    for (const n of [r.fluency!, r.adjustedAccuracy, r.mastery! / 100, r.confidence / 100]) {
      assert.ok(Number.isFinite(n) && n >= 0 && n <= 1);
    }
  }
});
