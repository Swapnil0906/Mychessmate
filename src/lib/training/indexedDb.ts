import type {
  SessionStart, TrainingAttempt, TrainingSession, TrainingStorage,
} from "../storage.ts";
import { addAnswer, addToReport, emptyReport, emptySummary } from "./statistics.ts";
import { buildSkillProfiles } from "./skillProfiles.ts";
import { check, checkedAttempt, checkedSession, checkId, checkStart } from "./validation.ts";

const database = "mychessmate.training";
const version = 1;

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is unavailable"));
      return;
    }
    const request = indexedDB.open(database, version);
    let blocked = false;
    request.onblocked = () => {
      blocked = true;
      reject(new Error("Training database upgrade blocked. Close other MyChessMate tabs and retry."));
    };
    request.onupgradeneeded = ({ oldVersion }) => {
      if (blocked) {
        request.transaction?.abort();
        return;
      }
      // Add subsequent migrations in ascending version order in this same transaction.
      const db = request.result;
      if (oldVersion < 1) {
        const sessions = db.createObjectStore("sessions", { keyPath: "id" });
        sessions.createIndex("startedAt", "startedAt");
        sessions.createIndex("status", "status");
        const attempts = db.createObjectStore("attempts", { keyPath: "id" });
        attempts.createIndex("attemptedAt", "attemptedAt");
        attempts.createIndex("sessionTime", ["sessionId", "attemptedAt"]);
      }
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      if (blocked) db.close();
      else resolve(db);
    };
  });
}

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// Work may only await requests on this transaction. A successful request alone
// does not imply that the browser committed the transaction.
async function transact<T>(
  stores: ("sessions" | "attempts")[],
  mode: IDBTransactionMode,
  work: (tx: IDBTransaction) => Promise<T>,
): Promise<T> {
  const db = await openDatabase();
  try {
    const tx = db.transaction(stores, mode);
    const committed = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error("Training transaction aborted"));
    });
    try {
      const value = await work(tx);
      await committed;
      return value;
    } catch (error) {
      try { tx.abort(); } catch { /* Already finished or aborted. */ }
      await committed.catch(() => {});
      throw error;
    }
  } finally {
    db.close();
  }
}

async function session(tx: IDBTransaction, id: string) {
  checkId(id);
  const value = await result(tx.objectStore("sessions").get(id));
  return value === undefined ? null : checkedSession(value);
}

async function active(tx: IDBTransaction, id: string) {
  const value = await session(tx, id);
  check(value?.status === "active", "Expected an active training session");
  return value;
}

function finish(id: string, endedAt: string, status: "completed" | "abandoned") {
  return transact(["sessions"], "readwrite", async tx => {
    const current = await active(tx, id);
    const updated = checkedSession({ ...current, status, endedAt });
    await result(tx.objectStore("sessions").put(updated));
    return updated;
  });
}

function scan(index: IDBIndex, direction: IDBCursorDirection, visit: (row: IDBCursorWithValue) => boolean) {
  return new Promise<void>((resolve, reject) => {
    const request = index.openCursor(null, direction);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      try {
        const cursor = request.result;
        if (cursor && visit(cursor)) cursor.continue();
        else resolve();
      } catch (error) {
        reject(error);
      }
    };
  });
}

async function recent<T>(index: IDBIndex, limit: number, validate: (value: T) => T) {
  check(Number.isSafeInteger(limit) && limit >= 0, "Invalid history limit");
  const rows: T[] = [];
  if (limit) {
    await scan(index, "prev", cursor => {
      rows.push(validate(cursor.value));
      return rows.length < limit;
    });
  }
  return rows;
}

function readAttemptHistory(): Promise<unknown[]> {
  return transact(["attempts"], "readonly", tx => result(tx.objectStore("attempts").getAll()));
}

export const trainingStorage: TrainingStorage = {
  readAttemptHistory,
  async statisticsSnapshot() {
    const [sessions, attempts] = await transact(["sessions", "attempts"], "readonly", tx =>
      Promise.all([result(tx.objectStore("sessions").getAll()), result(tx.objectStore("attempts").getAll())]));
    // Release the transaction before legal move validation. Yield between batches on large histories.
    let start = performance.now();
    for (const answer of attempts) {
      checkedAttempt(answer);
      if (performance.now() - start >= 12) {
        await new Promise(resolve => setTimeout(resolve, 0));
        start = performance.now();
      }
    }
    return { sessions: sessions.map(checkedSession), attempts };
  },
  async startSession(input: SessionStart) {
    checkStart(input);
    const { id, mode, orientation, startedAt } = input;
    const value: TrainingSession = {
      id, mode, orientation, startedAt, ...emptySummary(), status: "active", endedAt: null,
      ...(input.practice && { practice: input.practice }),
    };
    return transact(["sessions"], "readwrite", async tx => {
      await result(tx.objectStore("sessions").add(value));
      return value;
    });
  },

  getSession: id => transact(["sessions"], "readonly", tx => session(tx, id)),
  activeSessions: () => transact(["sessions"], "readonly", async tx => {
    const rows = await result(tx.objectStore("sessions").index("status").getAll("active"));
    return rows.map(checkedSession);
  }),
  recentSessions: limit => transact(["sessions"], "readonly", tx =>
    recent(tx.objectStore("sessions").index("startedAt"), limit, checkedSession)),

  async recordAttempt(input: TrainingAttempt) {
    const answer = checkedAttempt(structuredClone(input));
    await transact(["sessions", "attempts"], "readwrite", async tx => {
      const current = await active(tx, answer.sessionId);
      check((current.orientation === "mixed" || current.orientation === answer.orientation) && current.mode === answer.mode,
        "Attempt does not match session");
      check(answer.attemptedAt >= current.startedAt, "Attempt predates session");
      const updated = { ...current, ...addAnswer(current, answer) };
      // add, never put: a repeated attempt ID aborts the entire write.
      await result(tx.objectStore("attempts").add(answer));
      await result(tx.objectStore("sessions").put(updated));
    });
  },

  sessionAttempts: id => transact(["attempts"], "readonly", async tx => {
    checkId(id);
    const range = IDBKeyRange.bound([id], [id, []]);
    const rows = await result(tx.objectStore("attempts").index("sessionTime").getAll(range));
    return rows.map(checkedAttempt);
  }),
  recentAttempts: limit => transact(["attempts"], "readonly", tx =>
    recent(tx.objectStore("attempts").index("attemptedAt"), limit, checkedAttempt)),

  async getSkillProfiles() {
    // Include malformed rows missing from time indexes in the rejection count.
    // Run validation and median calculations after releasing the read transaction.
    return buildSkillProfiles(await readAttemptHistory());
  },

  getReport: () => transact(["attempts"], "readonly", async tx => {
    let report = emptyReport();
    const store = tx.objectStore("attempts");
    const count = await result(store.count());
    await scan(store.index("attemptedAt"), "next", cursor => {
      report = addToReport(report, checkedAttempt(cursor.value));
      return true;
    });
    check(report.overall.attempts === count, "Unindexed training records detected");
    return report;
  }),
  completeSession: (id, end) => finish(id, end, "completed"),
  abandonSession: (id, end) => finish(id, end, "abandoned"),
};
