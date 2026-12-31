# Adaptive learning readiness — Phase 1, Step 6.4

## Decision

The current attempt records support independent analysis of Coordinate
Recognition, Read & Execute and Observe & Write. Step 7 can start from
validated local history without migrating IndexedDB. The existing summary
combines both notation directions. Use the underlying attempts for any
direction-specific analysis. No scoring, scheduling or selection policy
has been added.

## What one row means

The authoritative unit is one committed attempt ID in version 1 of
`mychessmate.training`. A transaction inserts the answer and updates its
session totals together. Count each ID once, including after an interrupted
write. The localStorage checkpoint can contain an already committed ID.
Never append checkpoint or session totals to the raw history.

| Exercise | Evidence identifying the exercise | Recorded target and response |
| --- | --- | --- |
| Coordinate Recognition | `mode === "coordinate"` | Requested `target` and actual `selected` squares |
| Read & Execute | `mode === "notation"` with `execution.direction === "readExecute"` | `fenBefore`, `targetSan`, expected destination, `played` from/to/promotion and `execution.actualSan` |
| Observe & Write | `mode === "notation"` with `writing.direction === "observeWrite"` | Same expected position and SAN, plus verbatim `writing.submittedSan` |
| Legacy move submission | Notation with `played` but no execution metadata | Keep the original identity, FEN, target and correctness. No recorded direction, actual SAN, categories or difficulty |

The two current notation metadata objects also contain `expectedUci`,
`piece`, `categories`, `difficulty` and `sideToMove`. Piece means the moving
piece before promotion. Side to move is independent of the actual board
orientation. The notation configuration's Mixed difficulty yields a concrete
level per question. Mixed session orientation yields white or black per answer.

## Existing calculations and boundaries

| Question | Available evidence and utility |
| --- | --- |
| Accuracy by square, file and rank | `getReport().statistics[mode][orientation]` in the resolved report contains `bySquare`, `byFile` and `byRank`. Each uses the requested target, never the selected square. In notation this is the destination, not the source or a pure coordinate test. |
| Accuracy by piece, category, direction or difficulty | Partition validated notation rows by explicit metadata. `notationResults` gives a category map for the supplied rows. Piece, direction and difficulty are not precomputed report dimensions. |
| Correct-answer speed | `addToReport` maintains `totalCorrectResponseMs` and `averageCorrectResponseMs` in milliseconds. Apply it to an ordered subset for a specific exercise. Session totals and category summaries from `addAnswer` alone include incorrect times. |
| Frequency, recency and trends | Count IDs per time interval using UTC `attemptedAt`. Metrics retain the latest ten outcomes, durations, IDs and timestamps newest first, plus consecutive correct answers. Longer comparisons need ordered raw history. Elapsed time since practice uses the latest matching timestamp and a supplied reference time. Flag future timestamps as clock anomalies. |
| Repeated mistakes | Group incorrect target/selection pairs, expected/played identities in position context, or expected/submitted SAN. Retain the original submitted text even when comparing normalized variants. No error-cause labels are stored. |

`src/lib/training/statistics.ts` exports `emptySummary`, `addAnswer`,
`emptyReport` and `addToReport`. Pass distinct rows oldest first, ordered by
attemptedAt and then ID. The reducer does not deduplicate input. Reverse
a newest-first history slice before reducing it. Accuracy is a fraction.
An absent skill or zero attempts means **unpracticed**. Observed zero accuracy
means all recorded answers in that group were wrong. No correct answers gives
null correct-only speed. Preserve counts and missing values. A short recent
list is limited evidence.

**Overlapping categories.** A pawn capturing, underpromoting and giving
check can contribute to capture, pawnCapture, promotion, underpromotion and
check. Increment each applicable category once. Compute the overall total
directly from attempts. The mixed-history test in `tests/training.test.mts`
checks three such answers, one coordinate miss and a legacy row. The five
category counts are each three, the modern notation subtotal is three and
the overall count is five.

## Reliability and data quality

- Shared practice validates limits, locks the first accepted answer, waits
  for feedback and writes, and retains the original pending ID for retry.
  Ending while a write is outstanding checkpoints the exit decision as well.
  On recovery, the current IndexedDB rows determine committed progress.
  Use one tab per session. A failed localStorage checkpoint may leave only
  an in-memory answer. Storage can be cleared or evicted.
- Histories include accepted answers from active, abandoned and completed
  sessions. Session status can be joined by sessionId. A zero-answer notation
  session does not establish which direction was practiced. Current records
  do not retain the practice format, time limit, labels, indicators, keyboard,
  replay count, generator source or explanation setting after checkpoint cleanup.
  Do not infer them from today's preferences.
- Only committed answers measure practice. Hidden or interrupted prompts,
  expired questions, illegal movement, cancelled promotion and empty writing
  submissions do not produce attempts. A rejected illegal move can consume
  response time. The count measures answers, not all exposures or interactions.
- The response clock starts at board readiness for coordinate and execution,
  and after the initial demonstration for writing. Replays count toward writing
  time. Feedback is excluded from the next response. Timed deadlines include
  background time. Use attempt timestamps for recency because delayed closure
  and interrupted sessions can change when a session ends. Device clock changes
  and equal timestamps limit chronological precision. Compare speeds within
  exercises and consider keyboard, touch and assistance differences.
- Older played rows identify a move submission structurally. Keep absent
  metadata unknown in historical comparisons. The existing category view can
  derive expected move properties by replaying FEN and SAN with `expectedMove`.
  Label this as a present-day derivation if used. Do not write it back as a
  historical label. Legacy illegal played moves may have no actual SAN.
  Older configuration defaults for resuming execution do not prove historical
  difficulty. There is no stored classifier version.
- Current validation replays notation with chess.js and checks metadata against
  the current classifier. Changes to canonical SAN, categories, difficulty or
  grading could make historical reads fail. Test legacy fixtures and define
  compatible version handling before changing those rules. Surface read failures
  separately from empty history. Never clear invalid data during initialization.

## Integration points for a separately approved Step 7

1. Read through `TrainingStorage` in `src/lib/storage.ts`. Use `getReport()`
   for existing partitions, `sessionAttempts(id)` for one session or
   `recentAttempts(limit)` for a bounded global sample. A global sample can
   omit an infrequently practiced exercise. Absence in that slice alone does
   not establish no lifetime practice.
2. Keep future exercise-specific aggregation in pure training utilities.
   Separate the three evidence types before grouping. Keep the existing
   timing, feedback, retry and navigation paths in `practiceRun.ts` intact.
   Coordinate draws enter through `nextQuestion` in `coordinate.ts` and
   notation draws through `drawNotation` in `notation/trainer.ts`. Preserve
   legal generation, bounded fallback, orientation independence and injectable
   randomness. Prepared questions are not evidence of practice.
3. Measure with realistic local history before changing storage. Version 1
   indexes attempts by time and by session/time, with no direction or category
   index. Full reports stream all rows in linear time with bounded aggregate
   state. Notation validation replays chess positions, and session reads load
   arrays. Avoid rescanning history per render, timer tick or question. If
   complete per-direction history is needed at scale, consider a single
   ordered fold behind the adapter and refresh it from committed IDs only.
   Rebuild any derived cache from raw attempts. No new index or cache is
   required by this audit.

See [training storage](training-storage.md), [coordinate training](coordinate-training.md)
and [notation training](notation-training.md) for the current contracts and lifecycle.
