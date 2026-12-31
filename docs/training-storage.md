# Local training storage

Use the asynchronous `trainingStorage` export from `@/lib/storage`. Consumers can
accept any `TrainingStorage` implementation. The existing whole-profile
`StorageAdapter` contract remains separate. No whole-profile snapshots, games,
ratings or tournaments are written. Version 1 uses a single local training history
per browser origin. Appearance stays in localStorage at `mychessmate.appearance.v1`.

**Browser storage is not a permanent backup.** Clearing site data, browser eviction
or leaving private browsing can remove records. No records are sent to a server.
Once loaded, the adapter works without network access. Offline app installation
and page caching are separate future work.

## Writing and recovering sessions

- Supply stable, unique string IDs for both sessions and attempts. Generate each ID
  once in the client, for example with `crypto.randomUUID()`. Preserve IDs on retries.
  All times are canonical UTC strings from `Date.toISOString()`.
- `startSession({ id, mode, orientation, startedAt })` creates an active session
  with zero counts and a null end time. Mode is coordinate or notation. A session
  may specify white, black or mixed. Every attempt must
  specify the actual white or black board view, independently of side to move.
  The existing object stores and indexes support this addition without a migration.
- Await `recordAttempt(answer)` for each submission. The common fields are
  `id`, `sessionId`, `mode`, `orientation`, `attemptedAt`, `target`, `correct`
  and `responseMs`. Times must be finite and nonnegative. Fractional milliseconds
  and zero are valid. Missing times or sums beyond Number.MAX_SAFE_INTEGER reject.
- Coordinate records include `selected`. For notation, supply `fenBefore`,
  canonical `targetSan` and `played` with from, to and optional promotion.
  chess.js validates the expected move and its destination. Legacy notation
  records can contain illegal submissions. New Read & Execute answers also
  include an `execution` object with direction, expectedUci, actualSan, piece,
  sideToMove, difficulty and categories. The validator checks these fields
  against the legal moves in fenBefore. Illegal moves never count in this
  trainer. Observe & Write stores the same position, canonical target and
  attempt fields. Its `writing` object replaces `played` and `execution`,
  carrying direction observeWrite, submittedSan, expectedUci, piece, sideToMove,
  difficulty and categories. Keep the submitted text verbatim, including
  incorrect notation. Empty or whitespace-only answers are rejected. Strict
  SAN grading is recomputed on validation. A missing direction in older
  checkpoints means Read & Execute. No version 1 store or index changes are needed.
- Each successful write commits the raw answer and updated session totals together.
  A duplicate primary key rejects with ConstraintError. After an interrupted write,
  check `activeSessions()`, `getSession(id)` and `sessionAttempts(id)` for
  committed records. Unanswered prompts are discarded. Both the [coordinate trainer](coordinate-training.md)
  and [notation trainer](notation-training.md) checkpoint their own pool, configuration, absolute
  timed deadline and any uncommitted submission for safe retry. A tab-scoped
  sessionStorage ID selects the active session on refresh. Existing timed
  checkpoints without a deadline use the original session start plus the saved
  duration. This requires no IndexedDB schema migration.
  Missing session IDs return null from getSession and empty lists from sessionAttempts.
- `completeSession(id, endedAt)` and `abandonSession(id, endedAt)` close an active
  session once. End time cannot precede the start or latest attempt. Closed sessions
  reject additional answers. Committed attempts from all statuses count toward practice.

## Reading history and statistics

`recentAttempts(limit)` and `recentSessions(limit)` read newest first, ordered
by attempt or start time with the primary key as a deterministic tie-breaker.
Limits are nonnegative safe integers. Session answers are oldest first.

`getReport()` streams raw answers in ascending timestamp and ID order. The pure
`addToReport` reducer consumes distinct, validated answers in that order from
`emptyReport()`. Overall, byMode and byOrientation give summaries. For a specific
partition, use e.g. `report.statistics.coordinate.black.bySquare.e4`, `byFile.e`
or `byRank[4]`. Only the requested target contributes. Original selections remain
available for confusion analysis.

Accuracy is correct / attempts on a 0–1 scale. Average response time includes
mistakes. Correct-only speed divides correct response time by correct answers.
Undefined averages and accuracy are null. Unseen squares, ranks and files and
absent last-practice timestamps are omitted. Consecutive correct counts reset on
a miss within that group. Recent samples retain the latest ten IDs, timestamps,
outcomes and durations, newest first. Full history remains available in IndexedDB.
Reports take time proportional to history length with bounded aggregate state.
No weakness scores or review schedules are stored. The adaptive worker reads
a single raw snapshot through `readAttemptHistory()` for chronological replay.
The optional attempt field `selection` stores the strategy, bucket, requested
skill and selector version. See [attribution](adaptive-learning.md#attribution-and-storage).

## Schema and failures

The adapter opens `mychessmate.training` lazily per operation. Schema version 1
creates sessions keyed by id with startedAt and status indexes, and attempts keyed
by id with attemptedAt and compound [sessionId, attemptedAt] indexes. Opening a
new connection per operation trades some overhead for simple recovery and upgrades.

Add future migrations in ascending oldVersion guards inside the upgrade transaction.
Abort failed upgrades. Never clear stores or delete the database as a fallback.
A newer database version, blocked upgrade, unavailable storage, invalid record,
quota failure or aborted transaction rejects the affected operation. Handle errors
in the caller and avoid claiming a save succeeded. Index queries validate returned
rows. Full reports also compare row counts to detect missing time index entries.

Run `npm test` on Node 24. Tests use disposable fake-indexeddb factories and
a localStorage stub. They never open the user's browser profile.
