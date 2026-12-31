import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { DEFAULT_POSITION } from "chess.js";
import { IDBFactory, IDBKeyRange, IDBObjectStore } from "fake-indexeddb";
import {
  appearanceStorage, trainingStorage as store,
  type CoordinateAttempt, type NotationAttempt, type SessionStart,
} from "../src/lib/storage.ts";
import { addToReport, emptyReport } from "../src/lib/training/statistics.ts";
import { curatedMoves } from "../src/lib/training/notation/fixtures.ts";
import { gradeNotation, gradeWriting, notationResults } from "../src/lib/training/notation/trainer.ts";

// Node process only. Each test gets a new, isolated in-memory database factory.
beforeEach(() => {
  Object.assign(globalThis, { indexedDB: new IDBFactory(), IDBKeyRange });
});

const at = (ms: number) => new Date(1700000000000 + ms).toISOString();
const start: SessionStart = { id: "s", mode: "coordinate", orientation: "white", startedAt: at(0) };
const hit: CoordinateAttempt = {
  sessionId: start.id, id: "a", mode: "coordinate", orientation: "white",
  attemptedAt: at(1), target: "e4", selected: "e4", responseMs: 100, correct: true,
};
const miss: CoordinateAttempt = {
  ...hit, id: "b", attemptedAt: at(2), selected: "f5", responseMs: 600, correct: false,
};
const move: NotationAttempt = {
  id: "c", sessionId: "notation", orientation: "white", mode: "notation",
  fenBefore: DEFAULT_POSITION, targetSan: "e4", target: "e4",
  played: { from: "e2", to: "e4" }, correct: true, responseMs: 300, attemptedAt: at(3),
};

test("empty history has no accuracy, speed or square observations", async () => {
  assert.equal(await store.getSession("missing"), null);
  assert.deepEqual(await store.recentAttempts(10), []);
  const report = await store.getReport();
  assert.equal(report.overall.accuracy, null);
  assert.equal(report.overall.averageResponseMs, null);
  assert.equal(report.overall.averageCorrectResponseMs, null);
  assert.deepEqual(report.statistics.coordinate.white.bySquare, {});
});

test("pure reducer attributes mistakes to the target and measures speed separately", () => {
  const first = addToReport(emptyReport(), miss);
  assert.equal(first.overall.averageCorrectResponseMs, null);
  const next = addToReport(first, { ...hit, attemptedAt: at(3) });
  assert.equal(first.overall.attempts, 1);
  const { bySquare, byFile, byRank } = next.statistics.coordinate.white;
  assert.deepEqual(bySquare.e4, next.overall);
  assert.deepEqual(byFile.e, bySquare.e4);
  assert.deepEqual(byRank[4], bySquare.e4);
  assert.equal(bySquare.f5, undefined);
  assert.equal(byRank[5], undefined);
  assert.equal(byFile.f, undefined);
  assert.equal(next.overall.accuracy, 0.5);
  assert.equal(next.overall.averageResponseMs, 350);
  assert.equal(next.overall.averageCorrectResponseMs, 100);
  assert.equal(next.overall.lastAttemptAt, at(3));
  assert.equal(next.overall.consecutiveCorrect, 1);
});

test("distinct targets can share a rank or file, and recent samples are bounded", () => {
  const report = Array.from({ length: 12 }, (_, i): CoordinateAttempt => ({
    ...hit, id: String(i), attemptedAt: at(i),
    target: i === 0 ? "e5" : i === 1 ? "d4" : "e4",
    selected: i === 0 ? "e5" : i === 1 ? "d4" : "e4",
  })).reduce(addToReport, emptyReport());
  const group = report.statistics.coordinate.white;
  assert.equal(group.byFile.e?.attempts, 11);
  assert.equal(group.byRank[4]?.attempts, 11);
  assert.equal(group.bySquare.e4?.attempts, 10);
  assert.equal(group.recent.length, 10);
  assert.equal(group.recent[0].id, "11");
  assert.equal(group.consecutiveCorrect, 12);
});

test("recover active session and raw answers after reopening, then complete", async () => {
  const created = await store.startSession(start);
  assert.equal(created.status, "active");
  assert.equal(created.accuracy, null);
  await assert.rejects(store.startSession(start), { name: "ConstraintError" });
  // Every operation opens and closes its own connection. Commit out of timestamp order.
  await store.recordAttempt(miss);
  await store.recordAttempt(hit);
  assert.deepEqual(await store.sessionAttempts("s"), [hit, miss]);
  assert.deepEqual(await store.recentAttempts(1), [miss]);
  assert.deepEqual(await store.recentAttempts(0), []);
  assert.equal((await store.activeSessions())[0].lastAttemptAt, at(2));
  assert.equal((await store.getReport()).overall.consecutiveCorrect, 0);
  await assert.rejects(store.completeSession("s", at(1)));
  const completed = await store.completeSession("s", at(3));
  assert.deepEqual(completed, {
    ...start, status: "completed", endedAt: at(3), attempts: 2, correct: 1, incorrect: 1,
    totalResponseMs: 700, averageResponseMs: 350, accuracy: 0.5, lastAttemptAt: at(2),
  });
  assert.deepEqual(await store.getSession("s"), completed);
  assert.deepEqual(await store.activeSessions(), []);
  await assert.rejects(store.recordAttempt({ ...hit, id: "late" }));
  await assert.rejects(store.abandonSession("s", at(4)));
});

test("abandoning keeps previously committed attempts and prevents further writes", async () => {
  await store.startSession(start);
  await store.recordAttempt(miss);
  const ended = await store.abandonSession("s", at(3));
  assert.equal(ended.status, "abandoned");
  assert.equal(ended.accuracy, 0);
  assert.equal(ended.endedAt, at(3));
  await assert.rejects(store.recordAttempt(hit));
  assert.deepEqual(await store.sessionAttempts("s"), [miss]);
  assert.equal((await store.getReport()).overall.incorrect, 1);
});

test("concurrent writes serialize and duplicate IDs cannot inflate counts", async () => {
  await store.startSession(start);
  const writes = await Promise.allSettled([hit, hit, miss].map(a => store.recordAttempt(a)));
  assert.equal(writes.filter(w => w.status === "fulfilled").length, 2);
  assert.equal((await store.getSession("s"))?.attempts, 2);
  assert.equal((await store.getReport()).overall.attempts, 2);
  await store.startSession({ ...start, id: "another" });
  await assert.rejects(store.recordAttempt({ ...hit, sessionId: "another" }), { name: "ConstraintError" });
  assert.equal((await store.getSession("another"))?.attempts, 0);
});

test("failure writing session totals rolls the inserted raw answer back", async t => {
  await store.startSession(start);
  t.mock.method(IDBObjectStore.prototype, "put", () => { throw new Error("write failed"); });
  await assert.rejects(store.recordAttempt(hit), /write failed/);
  assert.deepEqual(await store.sessionAttempts("s"), []);
  assert.equal((await store.getSession("s"))?.attempts, 0);
});

test("mode and orientation partitions preserve notation and submitted wrong moves", async () => {
  await store.startSession(start);
  await store.startSession({ ...start, orientation: "black", id: "black" });
  await store.startSession({ ...start, mode: "notation", id: "notation", startedAt: at(1) });
  await store.recordAttempt(hit);
  await store.recordAttempt({ ...miss, orientation: "black", sessionId: "black" });
  await store.recordAttempt(move);
  const wrong: NotationAttempt = {
    ...move, id: "d", attemptedAt: at(4), played: { from: "e2", to: "e5" }, correct: false,
  };
  await store.recordAttempt(wrong);
  assert.deepEqual(await store.sessionAttempts("notation"), [move, wrong]);
  assert.equal((await store.recentSessions(1))[0].id, "notation");
  const report = await store.getReport();
  assert.equal(report.byMode.coordinate.attempts, 2);
  assert.equal(report.byOrientation.white.attempts, 3);
  assert.equal(report.byOrientation.black.correct, 0);
  assert.equal(report.statistics.notation.white.bySquare.e4?.accuracy, 0.5);
  assert.equal(report.statistics.notation.black.attempts, 0);
  assert.equal(report.statistics.coordinate.black.bySquare.e4?.accuracy, 0);
  assert.equal(report.statistics.coordinate.white.bySquare.e4?.accuracy, 1);
});

test("mixed history keeps exercise evidence distinct and counts overlapping categories only once overall", async () => {
  const prompt = {
    ...curatedMoves.find(m => m.san === "axb8=R+")!,
    orientation: "black", source: "curated", id: "prompt",
  } as const;
  const executed = gradeNotation(prompt, prompt, 250)!;
  const written = gradeWriting(prompt, "axb8=R", 800)!;
  for (const id of ["notation", "execution", "writing"]) {
    await store.startSession({ ...start, id, mode: "notation", orientation: "mixed" });
  }
  await store.startSession(start);
  await store.recordAttempt(miss);
  await store.recordAttempt(move); // Legacy played move with no execution metadata.
  await store.recordAttempt({ ...executed, sessionId: "execution", id: "d", attemptedAt: at(4) });
  await store.recordAttempt({ ...written, sessionId: "writing", id: "e", attemptedAt: at(5) });
  await store.recordAttempt({ ...written, sessionId: "writing", id: "f", attemptedAt: at(6) });
  await store.abandonSession("writing", at(7));

  const rows = (await store.recentAttempts(10)).reverse();
  const notation = rows.filter(row => row.mode === "notation");
  assert.deepEqual(notation[0], move);
  assert.equal(notation[0].execution, undefined);
  const read = notation.filter(row => row.execution?.direction === "readExecute");
  const write = notation.filter(row => "writing" in row);
  assert.equal(read.length, 1);
  assert.equal(read[0].execution?.piece, "p");
  assert.equal(read[0].execution?.sideToMove, "w");
  assert.equal(read[0].orientation, "black");
  assert.deepEqual(write.map(row => row.writing.submittedSan), ["axb8=R", "axb8=R"]);
  assert.equal(write[0].writing.difficulty, "master");
  const misses = write.reduce(addToReport, emptyReport()).statistics.notation.black;
  assert.equal(misses.bySquare.b8?.accuracy, 0);
  assert.equal(misses.byFile.b?.lastAttemptAt, at(6));
  assert.deepEqual(misses.byRank[8]?.recent.map(sample => sample.id), ["f", "e"]);
  assert.equal(misses.bySquare.a7, undefined);
  assert.equal(misses.averageCorrectResponseMs, null);

  const combined = notationResults([...read, ...write]);
  assert.equal(combined.attempts, 3);
  assert.equal(combined.averageCorrectResponseMs, 250);
  for (const tag of ["capture", "pawnCapture", "promotion", "underpromotion", "check"] as const) {
    assert.equal(combined.byCategory.get(tag)?.attempts, 3);
    assert.equal(combined.byCategory.get(tag)?.accuracy, 1 / 3);
  }
  const report = await store.getReport();
  assert.equal(report.overall.attempts, 5);
  assert.equal(report.byMode.coordinate.attempts, 1);
  assert.equal(report.byMode.notation.attempts, 4);
  assert.equal(report.overall.averageCorrectResponseMs, 275);
});

test("missing or inconsistent fields, timing, FEN and SAN reject without writes", async () => {
  await assert.rejects(store.recordAttempt(hit));
  await assert.rejects(store.startSession({ ...start, startedAt: "yesterday" }));
  await assert.rejects(store.recentAttempts(-1));
  await store.startSession(start);
  for (const change of [
    { responseMs: -1 }, { responseMs: Infinity }, { responseMs: NaN }, { responseMs: undefined },
    { orientation: "black" }, { mode: "other" }, { attemptedAt: at(-1) }, { selected: "h9" },
    { id: "" }, { correct: false }, { target: undefined },
  ]) {
    await assert.rejects(store.recordAttempt({ ...hit, ...change } as CoordinateAttempt));
  }
  await store.startSession({ ...start, id: "notation", mode: "notation" });
  for (const change of [{ fenBefore: "invalid" }, { targetSan: "e6" }, { targetSan: "d4" }, { correct: false }]) {
    await assert.rejects(store.recordAttempt({ ...move, ...change }));
  }
  assert.deepEqual(await store.recentAttempts(5), []);
  await store.recordAttempt({ ...hit, responseMs: 0 });
  assert.equal((await store.getReport()).overall.averageResponseMs, 0);
});

function openFixture(version: number) {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("mychessmate.training", version);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

test("malformed persisted answers reject reads without silently clearing records", async () => {
  await store.startSession(start);
  await store.recordAttempt(hit);
  const db = await openFixture(1);
  const tx = db.transaction("attempts", "readwrite");
  tx.objectStore("attempts").add({ ...miss, responseMs: null });
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
  await assert.rejects(store.getReport(), /response time/);
  await assert.rejects(store.sessionAttempts("s"), /response time/);
  const count = db.transaction("attempts").objectStore("attempts").count();
  await new Promise<void>((resolve, reject) => {
    count.onsuccess = () => resolve();
    count.onerror = () => reject(count.error);
  });
  assert.equal(count.result, 2);
  db.close();
});

test("a newer database version is never reset by an older client", async () => {
  await store.startSession(start);
  (await openFixture(2)).close();
  await assert.rejects(store.getSession(start.id), { name: "VersionError" });
  const db = await openFixture(2);
  const row = db.transaction("sessions").objectStore("sessions").get(start.id);
  await new Promise<void>((resolve, reject) => {
    row.onsuccess = () => resolve();
    row.onerror = () => reject(row.error);
  });
  assert.equal(row.result.id, start.id);
  db.close();
});

test("training writes leave the existing appearance key unchanged", async () => {
  const saved = { theme: "ocean", board: "walnut", mode: "system" } as const;
  const data = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  } });
  await appearanceStorage.save(saved);
  await store.startSession(start);
  await store.recordAttempt(hit);
  assert.equal(data.get("mychessmate.appearance.v1"), JSON.stringify(saved));
  assert.deepEqual(await appearanceStorage.load(), saved);
});
