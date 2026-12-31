import assert from "node:assert/strict";
import test from "node:test";
import { Chess, SQUARES } from "chess.js";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { trainingStorage, type CoordinateAttempt, type TrainingAttempt } from "../src/lib/storage.ts";
import { curatedMoves } from "../src/lib/training/notation/fixtures.ts";
import { gradeNotation, gradeWriting, type Prompt } from "../src/lib/training/notation/trainer.ts";
import { buildSkillProfiles, collectSkills, summarizeSkills } from "../src/lib/training/skillProfiles.ts";
import { skillIds } from "../src/lib/training/skills.ts";

const at = (index: number) => new Date(1700000000000 + index * 1000).toISOString();

function coordinate(index: number, responseMs: number, correct = true): CoordinateAttempt {
  return {
    id: String(index), sessionId: "coordinates", attemptedAt: at(index),
    mode: "coordinate", target: "e4", selected: correct ? "e4" : "d4",
    orientation: "white", correct, responseMs,
  };
}

const question: Prompt = {
  ...curatedMoves.find(move => move.san === "axb8=R+")!,
  id: "question", source: "curated", orientation: "black",
};
const execution = {
  ...gradeNotation(question, question, 300)!, id: "play", sessionId: "execution", attemptedAt: at(2),
};
const writing = {
  ...gradeWriting(question, "axb8=R", 850)!, id: "write", sessionId: "writing", attemptedAt: at(3),
};

test("all supported skills are explicit and unpracticed on an empty history", () => {
  const { profiles } = buildSkillProfiles([]);
  assert.equal(skillIds.length, 278);
  assert.equal(Object.keys(profiles).length, skillIds.length);
  for (const id of skillIds) {
    assert.deepEqual(profiles[id], {
      id, practiced: false, attempts: 0, correct: 0, incorrect: 0, accuracy: null,
      averageCorrectResponseMs: null, medianCorrectResponseMs: null,
      firstAttemptAt: null, lastAttemptAt: null, streak: null, recent: [], recurringMistakes: [],
    });
  }
});

test("coordinate attribution, orientation, correct-only speed and recurring confusion", () => {
  const rows = [
    coordinate(1, 0), coordinate(2, 100.5), coordinate(3, 800, false),
    { ...coordinate(4, 900, false), orientation: "black" },
    { ...coordinate(5, 600), target: "e5", selected: "e5" },
    { ...coordinate(6, 100), target: "a4", selected: "a4" },
  ];
  const { profiles: p } = buildSkillProfiles(rows);
  const e4 = p["coordinate:square:e4"];
  assert.equal(e4.attempts, 4);
  assert.equal(e4.accuracy, 0.5);
  assert.equal(e4.averageCorrectResponseMs, 50.25);
  assert.equal(e4.medianCorrectResponseMs, 50.25);
  assert.deepEqual(e4.streak, { correct: false, length: 2 });
  assert.deepEqual(e4.recurringMistakes, [
    { mistake: { kind: "coordinate", target: "e4", selected: "d4" }, count: 2 },
  ]);
  assert.equal(p["coordinate:square:d4"].practiced, false);
  assert.equal(p["coordinate:file:e"].correct, 3);
  assert.equal(p["coordinate:rank:4"].attempts, 5);
  assert.equal(p["coordinate:orientation:white"].attempts, 5);
  assert.equal(p["coordinate:square:e4:orientation:white"].accuracy, 2 / 3);
  const black = p["coordinate:square:e4:orientation:black"];
  assert.ok(black.practiced);
  assert.equal(black.accuracy, 0);
  assert.equal(black.averageCorrectResponseMs, null);
  assert.equal(black.medianCorrectResponseMs, null);
  assert.equal(black.recurringMistakes.length, 0);
});

test("sorting uses time then ID, retains the latest ten oldest first and keeps full-history streaks", () => {
  const rows = Array.from({ length: 15 }, (_, i) => coordinate(i, i, i >= 2));
  const newest = rows[14];
  const tied = { ...newest, id: "z", responseMs: 90 };
  const input = Object.freeze([tied, ...rows.reverse()]);
  const p = buildSkillProfiles(input).profiles["coordinate:square:e4"];
  assert.equal(input[0], tied);
  assert.equal(p.firstAttemptAt, at(0));
  assert.equal(p.lastAttemptAt, at(14));
  assert.deepEqual(p.recent.map(sample => sample.id), ["6", "7", "8", "9", "10", "11", "12", "13", "14", "z"]);
  assert.deepEqual(p.streak, { correct: true, length: 14 });
  assert.equal(p.medianCorrectResponseMs, 8.5);
  assert.equal(buildSkillProfiles(rows).profiles.overall.medianCorrectResponseMs, 8);
});

test("overlapping categories and pieces preserve direction and count each attempt once overall", () => {
  const wrong = gradeNotation(question, { from: "a7", to: "b8", promotion: "q" }, 1000)!;
  const { profiles: p } = buildSkillProfiles([
    coordinate(1, 150), execution, writing, { ...writing, id: "repeat", attemptedAt: at(4) },
    { ...wrong, sessionId: "execution", id: "wrong", attemptedAt: at(5) },
    { ...wrong, sessionId: "execution", id: "again", attemptedAt: at(6) },
  ]);
  assert.equal(p.overall.attempts, 6);
  assert.equal(p.overall.averageCorrectResponseMs, 225);
  assert.equal(p.coordinate.attempts, 1);
  assert.equal(p.notation.attempts, 5);
  assert.equal(p["notation:orientation:black"].attempts, 5);
  assert.equal(p["notation:orientation:white"].practiced, false);
  assert.equal(p["notation:difficulty:master"].attempts, 5);
  assert.equal(p["notation:piece:p"].attempts, 5);
  assert.equal(p["notation:piece:r"].practiced, false);
  assert.equal(p["notation:direction:readExecute"].accuracy, 1 / 3);
  assert.equal(p["notation:direction:observeWrite"].accuracy, 0);
  assert.equal(p["notation:direction:observeWrite:piece:p"].incorrect, 2);
  assert.equal(p["notation:direction:readExecute:piece:p"].correct, 1);
  for (const tag of ["capture", "pawnCapture", "promotion", "underpromotion", "check"] as const) {
    assert.equal(p[`notation:category:${tag}`].attempts, 5);
    assert.equal(p[`notation:direction:readExecute:category:${tag}`].attempts, 3);
    assert.equal(p[`notation:direction:observeWrite:category:${tag}`].attempts, 2);
  }
  assert.deepEqual(p.notation.recurringMistakes.map(m => [m.mistake.kind, m.count]),
    [["written", 2], ["played", 2]]);
});

test("legacy rows count only in known dimensions, without reclassifying the position", () => {
  const legacy = { ...execution, execution: undefined };
  const report = buildSkillProfiles([legacy]);
  assert.equal(report.legacyNotationRows, 1);
  assert.deepEqual(Object.values(report.profiles).filter(p => p.practiced).map(p => p.id),
    ["overall", "notation", "notation:orientation:black"]);
  assert.equal(legacy.execution, undefined);
});

test("malformed rows and unanswered questions are excluded before deduplication", () => {
  const valid = coordinate(2, 20);
  const report = buildSkillProfiles([
    undefined, null, question, { ...valid, selected: undefined }, { ...valid, responseMs: NaN },
    { ...valid, attemptedAt: "unknown" }, { ...writing, writing: { ...writing.writing, submittedSan: " " } },
    { ...execution, execution: { ...execution.execution, categories: ["quiet"] } },
    valid, valid, { ...valid, attemptedAt: at(5), correct: false, selected: "b2" },
  ]);
  assert.equal(report.invalidRows, 8);
  assert.equal(report.duplicateRows, 2);
  assert.equal(report.profiles.overall.correct, 1);
  assert.equal(report.profiles.overall.attempts, 1);
});

test("pure incremental batches match full aggregation and never mutate prior state", () => {
  const early = [coordinate(1, 200), execution, writing];
  const prior = collectSkills(early);
  const snapshot = summarizeSkills(prior);
  const late = [coordinate(5, 120), coordinate(4, 500, false), writing];
  const next = collectSkills(late, prior);
  assert.deepEqual(summarizeSkills(next), buildSkillProfiles([...early, ...late]));
  assert.deepEqual(summarizeSkills(prior), snapshot);
  assert.throws(() => collectSkills([coordinate(0, 100)], next), /Rebuild/);
});

test("storage snapshot includes accepted abandoned answers and tolerates corrupt unindexed rows", async () => {
  Object.assign(globalThis, { indexedDB: new IDBFactory(), IDBKeyRange });
  const accepted = coordinate(1, 79);
  await trainingStorage.startSession({
    id: accepted.sessionId, mode: "coordinate", orientation: "white", startedAt: at(0),
  });
  await trainingStorage.recordAttempt(accepted);
  await trainingStorage.abandonSession(accepted.sessionId, at(2));
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.open("mychessmate.training");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction("attempts", "readwrite");
      tx.objectStore("attempts").add({ id: "invalid" });
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => reject(tx.error);
    };
  });
  const report = await trainingStorage.getSkillProfiles();
  assert.equal(report.invalidRows, 1);
  assert.equal(report.profiles.overall.attempts, 1);
  assert.deepEqual(await trainingStorage.sessionAttempts(accepted.sessionId), [accepted]);
  await assert.rejects(trainingStorage.getReport(), /Unindexed/);
});

test("large mixed synthetic history keeps skill totals and bounded observations", () => {
  const templates = curatedMoves.map((move, i) => {
    const q: Prompt = { ...move, id: String(i), source: "curated", orientation: i % 2 ? "white" : "black" };
    const other = new Chess(q.fenBefore).moves({ verbose: true }).find(m => m.san !== q.san)!;
    return [
      gradeNotation(q, q, 400)!,
      gradeNotation(q, { from: other.from, to: other.to,
        promotion: other.promotion === "p" || other.promotion === "k" ? undefined : other.promotion }, 550)!,
      gradeWriting(q, q.san, 800)!,
      gradeWriting(q, "?", 1100)!,
    ];
  });
  const rows = Array.from({ length: 12000 }, (_, i): TrainingAttempt => {
    const group = Math.floor(i / 6);
    if (i % 6 < 4) {
      const target = SQUARES[(group * 4 + i % 6) % 64];
      const correct = i % 5 !== 0;
      return { ...coordinate(i, 100 + i % 701, correct), target,
        orientation: group % 3 ? "white" : "black", selected: correct ? target : target === "a1" ? "b1" : "a1" };
    }
    const template = templates[group % templates.length][(i % 6 === 4 ? 0 : 2) + Number(group % 5 === 0)];
    return { ...template, sessionId: "synthetic-" + i % 6, id: String(i), attemptedAt: at(i) };
  });
  const start = performance.now();
  const state = collectSkills(rows);
  const collected = performance.now();
  const report = summarizeSkills(state);
  const end = performance.now();
  console.log("12,000 mixed attempts (ms)", {
    validateSortCollect: Math.round(collected - start), summarize: Math.round(end - collected),
    total: Math.round(end - start),
  });
  assert.equal(report.invalidRows + report.duplicateRows, 0);
  assert.equal(report.profiles.overall.attempts, 12000);
  assert.equal(report.profiles.overall.correct, 9600);
  assert.equal(report.profiles.coordinate.attempts, 8000);
  assert.equal(report.profiles["notation:direction:readExecute"].attempts, 2000);
  assert.equal(report.profiles["notation:direction:observeWrite"].attempts, 2000);
  assert.ok(Object.values(report.profiles).every(profile => profile.recent.length <= 10));
});
