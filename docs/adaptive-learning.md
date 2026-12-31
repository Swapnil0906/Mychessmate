# Adaptive learning — Phase 1, Steps 7.1–7.5

Profiles describe observed answers. They contain no mastery estimates,
confidence, weighting, schedules or question-selection decisions. The trainers
use the original generators by default and offer optional adaptive practice. See the [readiness audit](adaptive-learning-readiness.md)
and [storage contracts](training-storage.md) for the underlying evidence.

## Reading profiles

```ts
const report = await trainingStorage.getSkillProfiles();
const e4Black = report.profiles["coordinate:square:e4:orientation:black"];
const writtenChecks = report.profiles["notation:direction:observeWrite:category:check"];
```

The read-only adapter takes one snapshot of the version 1 attempts store,
including rows missing from the time index. It waits for transaction completion
before computing profiles. Database failures reject the call. It never reads
pending checkpoints, derives attempts from session counters or writes profiles
back to storage. A snapshot can miss writes committed after the read. No
trainer calls this operation automatically.

## Skill identifiers

`skills.ts` defines the template literal type `SkillId`, the complete
`skillIds` catalog and the pure `skillsFor` mapping for validated attempts.
Identifiers are case-sensitive and independent of UI labels.

| Dimension | Example | Count |
| --- | --- | ---: |
| Totals | `overall`, `coordinate`, `notation` | 3 |
| Requested square | `coordinate:square:e4` | 64 |
| File and rank | `coordinate:file:e`, `coordinate:rank:4` | 16 |
| Coordinate orientation | `coordinate:orientation:black` | 2 |
| Square with orientation | `coordinate:square:e4:orientation:white` | 128 |
| Direction | `notation:direction:readExecute` | 2 |
| Piece | `notation:piece:n` | 6 |
| Category | `notation:category:enPassant` | 13 |
| Difficulty | `notation:difficulty:advanced` | 4 |
| Notation orientation | `notation:orientation:white` | 2 |
| Direction with category | `notation:direction:observeWrite:category:checkmate` | 26 |
| Direction with piece | `notation:direction:readExecute:piece:p` | 12 |

There are 210 coordinate skills, 65 notation skills and three totals.
Coordinate mistakes count against the target. Notation destinations never
contribute to coordinate practice. Orientation means the actual board view,
independent of the side to move. The piece is the moving piece before any
promotion. Use the actual question level and actual orientation for Mixed.

A check by a capturing pawn can contribute to capture, pawnCapture and check.
Each category receives the observation once. Each distinct valid ID contributes
to overall and its mode total once. Never sum category counts to get attempts.
Notation piece, level, orientation and category profiles pool available evidence
across directions. Use direction-specific keys for separate results. Other
cross-products are intentionally absent.

## Observations

Each key always has a profile. With no observations, `practiced` is false,
the three counts are zero, recent and recurring lists are empty, and accuracy,
speed, timestamps and streak are null. A practiced skill with only misses has
accuracy zero, an incorrect streak and unknown correct-only speed.

- Accuracy is correct / attempts on a 0–1 scale. Mean and exact median use
  all correct response durations in milliseconds, including zero and fractional
  values. Even-sized medians average the two central values.
- `firstAttemptAt` and `lastAttemptAt` use canonical UTC timestamps.
  `recent` retains up to ten IDs, timestamps, outcomes and response durations
  per skill, oldest to newest. This differs from the newest-first display
  order of the existing training report.
- `streak` gives the current outcome (`correct`) and consecutive length
  across the full skill history. Intervening attempts outside the skill do
  not interrupt it. A session boundary does not reset it.
- `recurringMistakes` contains exact patterns seen at least twice in the
  skill, in first-observed order. Coordinates use target and selection.
  Played moves use starting FEN, expected SAN, played squares with optional
  promotion, and recorded direction or null. Writing uses starting FEN,
  expected SAN and verbatim submitted text. Different whitespace or FEN
  counters can split patterns. Counts describe repeats without diagnosing why.

## Aggregation and updates

`skillProfiles.ts` exposes three pure functions:

- `buildSkillProfiles(rows)` validates and summarizes an iterable without
  modifying the input.
- `collectSkills(rows, previous?)` constructs a temporary state or extends it
  with another batch. It returns a new state and copies each affected
  bucket at most once per batch. Treat the state as opaque and read-only.
- `summarizeSkills(state)` materializes the complete catalog. Summarizing
  never sorts the original time samples in place.

```ts
const first = collectSkills(initialAttempts);
const next = collectSkills(newlyCommittedAttempts, first);
const report = summarizeSkills(next);
```

Use the same `checkedAttempt` validation as training storage, including
legal SAN replay for notation. Invalid input and unanswered prompts contribute
no observations. The report counts rejected rows in `invalidRows`. An invalid
row cannot reserve an ID. The existing strict history APIs still reject
corrupt rows. An unreadable database is distinct from a successfully read
snapshot with rejected records.

Valid rows are sorted once by attemptedAt and then ID, matching the time
index and its primary-key tie break. One aggregation pass visits only the
relevant skill IDs per answer. The first valid occurrence of an ID wins
(earliest in the batch, input order for an exact tie). Previously accepted
IDs win across batches. Later occurrences increment `duplicateRows`.
IndexedDB enforces unique primary keys. For new IDs preceding the existing
time/ID boundary, rebuild from complete history. Incremental collection
rejects such late arrivals to protect recent order and streaks.

## Data quality and compatibility

- Include accepted answers from active, completed and abandoned sessions.
  Cancelled moves, unused prompts and timeouts without an answer supply no
  row. Aggregation assumes a committed attempt. The storage writer enforces
  session membership and timing. The pure layer validates individual records
  without joining sessions or checking user identity.
- Legacy notation with a valid played move record and no execution metadata
  contributes to overall, notation and the recorded notation orientation.
  `legacyNotationRows` counts these accepted rows. No direction, piece,
  category or difficulty is inferred. Incomplete or inconsistent modern
  metadata fails the existing validator. No historical record is rewritten.
- Assistance settings, replay counts and device context are unknown. Response
  timing differs by exercise. Writing excludes the initial demonstration
  but includes replay. Treat cross-exercise speed comparisons cautiously.
  Device clock changes may affect chronology. Missing practice in a partial
  input only means no evidence in that input.
- Future grading or classifier changes must preserve compatibility with
  recorded metadata. The current validator replays with chess.js 1.4.0.
  There is no historical classifier version.

## Performance

For n valid rows and k skill contributions, ordering costs at most
O(n log n) with a comparison sort and accumulation is O(k) on average
apart from validation and text lengths. Exact medians sort correct times
within each bucket. No skill rescans raw history. Recent lists are bounded,
but exact timings, distinct mistake keys and seen IDs consume memory as
history grows. A full read also materializes the raw snapshot. Incremental
updates copy the seen set and touched bucket data, so prefer batches over a
full snapshot or summary on every interaction. CPU work is synchronous.
Avoid running full-history aggregation on a question's response path.

An isolated Node 24 run of `node --test tests/skill-profiles.test.mts` on
the Windows workspace processed 12,000 chronological synthetic answers
(8,000 coordinate, 2,000 execution, 2,000 writing, 9,600 correct).
Validation, ordering and accumulation took 1,492 ms. Summarization took
9 ms, for 1,501 ms total. The fixture uses all 64 squares and cycles through
48 curated legal moves. The measurement excludes fixture setup, IndexedDB
I/O and rendering. Mobile performance remains unmeasured. Tests use
in-memory rows and a disposable fake-indexeddb factory.

## Mastery model 1.0.0

`mastery.ts` consumes a Step 7.1 profile or report. Assessments live in memory
separately from the observations. The scheduler uses the classification
after each accepted answer. The functions have no clock, random input or mutable global state.

```ts
const single = assessSkill(report.profiles["coordinate:square:e4"]);
const all = assessSkills(report);
const experiment = assessSkill(report.profiles.overall, {
  ...masteryV1, version: "experiment-1", timingWindow: 10,
});
```

Use a distinct version for each changed parameter set. The frozen
`masteryV1` defaults specify the priors, half-life, windows, reference times,
accuracy share, confidence constant, thresholds and evidence gates.
Threshold reachability must be checked again for custom parameters.

### Evidence and units

The ten-entry `recent` view stays unchanged. Each practiced profile also
exposes `observations` in chronological order. A circular buffer keeps the
latest 100 outcomes, exercise tags and durations per skill. One immutable
observation is shared by the affected buckets per accepted answer. Appends
replace the oldest entry in constant time and preserve batch isolation.
Assessment reads at most 100 observations and sorts at most 20 timing ratios
per skill with the default windows. There is no second scan of raw attempts.

- N, raw accuracy and latest practice use the entire accepted skill history.
  The accuracy window is 100 observations, five half-lives. For age i from
  zero (newest) through min(N, 100) − 1, w(i) = 2^(−i/20).
  W = Σw and C = Σ(w × correctness), with correctness either 1 or 0.
  Adjusted accuracy A = (2 + C) / (2 + 2 + W). Older attempts supply
  neither hits nor misses to these sums. The omitted tail would hold up
  to 3.125% of the infinite series. `bounded-history` signals truncation.
- The timing window covers the latest 20 attempts **including misses**.
  Only correct answers supply timings. Divide each duration in milliseconds
  by its own exercise reference before taking the median. Coordinate uses
  1,000 ms, Read & Execute 3,000 ms and Observe & Write 4,000 ms. These
  provisional engineering values lack human performance validation.
  F = min(1, 1 / median(ratios)), equivalent to reference / median time
  capped at 1 for one exercise. Even samples average the two center ratios.
- `timingEvidenceCount` counts usable correct timings. No recent hits
  (`no-recent-correct`), any untagged recent hit (`unknown-exercise`) or
  missing, nonpositive, nonfinite or out-of-range correct duration
  (`invalid-timing`) makes F null for the whole window. This avoids
  bias toward measured exercises. Zero remains valid for raw statistics.
  Invalid stored records are still filtered upstream. Older summaries
  without tagged observations use only their recent outcomes with unknown
  exercise. No direction or assistance setting is inferred.
- M = 100 × A × (0.8 + 0.2 × F). With unsupported fluency use 100 × A.
  Consequently a missing timing can yield a higher score than a slow
  measured response. Check limitations before comparing estimates.
  Evidence confidence E = 100 × N / (N + 10) stays independent of mastery.
  It measures sample count only, without accounting for data quality.
  A and F are ratios, M and E use a 0–100 scale. No intermediate rounding.

At N = 0, adjusted accuracy is the prior mean 0.5, confidence is zero,
raw accuracy, fluency and mastery are null and the label is Unexplored.
For N = 1–4 the label is Learning. From five attempts, M below 40 is Weak,
[40, 60) Developing, [60, 80) Proficient and 80 or higher Strong.
Mastered requires both M ≥ 90 and N ≥ 30. All labels are recalculated
from current evidence and can reverse.

### Reachability and synthetic examples

For perfect accuracy and F = 1, M = 100 × (2 + W) / (4 + W).
Reaching 90 requires W ≥ 16. A ten-answer cap gives W ≈ 8.5984 and
M ≤ 84.125. With 100 slots the score crosses 90 at 23 perfect answers,
reaches 91.296 at the 30-answer gate and peaks near 93.835. All bands
are attainable. For example, five correct answers at reference speed
give Proficient (76.93), ten give Strong (84.12).

Synthetic coordinate runs, oldest first. Values below are rounded for
display only. Raw, adjusted, F and E are shown as percentages.

| History | Raw | Adjusted | F | E | M | Label |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| 5 misses | 0 | 23.07 | — | 33.33 | 23.07 | Weak |
| 5 misses then 5 hits at 1 s | 50 | 52.95 | 100 | 50 | 52.95 | Developing |
| 5 hits at 1 s then 5 misses | 50 | 47.05 | 100 | 50 | 47.05 | Developing |
| 30 hits at 2 s | 100 | 91.30 | 50 | 75 | 82.17 | Strong |
| 30 hits at 1 s | 100 | 91.30 | 100 | 75 | 91.30 | Mastered |

## Review scheduler 1.0.0

`scheduler.ts` operates on committed attempts and an explicit UTC time.
It produces advisory schedules for the same 275 skills and three totals.
Practice stays unrestricted. There is no background timer, notification,
stored schedule or time-based change to mastery.

```ts
const initial = collectReviews(committedAttempts);
const next = collectReviews(newlyCommittedAttempts, initial);
const schedules = reviewSchedules(next, "2026-12-30T12:00:00.000Z");
const square = schedules["coordinate:square:e4"];
```

### Review rules

The frozen `schedulerV1` uses mastery model 1.0.0. All durations are elapsed
milliseconds, with 24 hours per day. Version changes require fresh replay.

| Post-answer classification | Base interval | After a mistake |
| --- | ---: | ---: |
| Unexplored | Immediately eligible | — |
| Learning | 10 min | 10 min |
| Weak | 30 min | 10 min |
| Developing | 6 h | 90 min |
| Proficient | 24 h | 6 h |
| Strong | 72 h | 18 h |
| Mastered | 168 h | 24 h |

The first answer starts an interval with zero scheduled successes. A review
occurs whenever an accepted answer lands at or after that skill's previous
deadline, including ordinary practice. A late answer consumes one review
regardless of how many days passed. Each skill has its own deadline.

- A scheduled hit increments streak s before computing
  min(30 days, base × 1.5^s). Round any fractional millisecond up.
  Early hits leave the streak and appointment unchanged.
- Every miss resets s to zero. Its proposed interval is
  max(10 min, min(24 h, base × 0.25)). An early miss keeps the earlier
  of the existing deadline and the new proposal.
- A new appointment starts at the actual answer time. `intervalMs` is the
  duration originally assigned to the active appointment. Keeping a deadline
  preserves that duration even when `lastAttemptAt` advances.
  `lastScheduledReviewAt` records the actual answer time of the most recent
  due or overdue review, including a miss. It stays null until the first review.
- Unexplored means no accepted practice in the supplied history, zero
  interval and no deadline. Otherwise the status is upcoming before
  `nextReviewAt`, due at exact millisecond equality and overdue from the
  following millisecond. Test both due and overdue for eligibility.
  `overdueMs` is zero until overdue. Reading at a different time only
  changes status and lateness.

### Replay and limitations

The ten-answer display history and 100-answer mastery window cannot recover
older appointments. Supply all available committed attempts for a rebuild.
The optional visitor in `collectSkills` receives bounded evidence immediately
after each accepted skill update. `assessSkill` evaluates that prefix alone.
No lifetime medians, future outcomes or end-of-history classifications enter
the decision. Older outcomes can still affect the current streak and deadline.

Each batch sorts once and visits only affected skills, with at most 100
observations and a 20-answer timing window per assessment. Incremental updates
retain the profiler's memory and copy costs described above. Querying status
walks the fixed catalog without reading attempts again. State lives in memory
and must be rebuilt after reload. A partial input cannot establish completeness.

Use canonical UTC ISO timestamps with milliseconds. Queries earlier than the
latest accepted answer throw. Supply a history ending at the requested time
for retrospective queries. Duplicate IDs, invalid records, timestamp ties
and late batches follow the profiler rules. Check `state.history.invalidRows`,
`duplicateRows` and `legacyNotationRows` for input diagnostics. Per-skill
limitations describe the latest mastery evidence. A bounded mastery window
does not imply a truncated schedule replay. Legacy notation contributes only
to known skills. Device clock errors can affect chronology and eligibility.

### Synthetic coordinate timeline

All answers target one square. Correct responses take 1,000 ms. Times are UTC
on the same day. The fifth answer reaches Developing after three hits and two
misses, so its mistake interval is 6 hours × 0.25 = 90 minutes.

| Time | Answer | Streak | Assigned interval | Next review |
| --- | --- | ---: | ---: | --- |
| 09:00 | First hit | 0 | 10 min | 09:10 |
| 09:10 | Scheduled hit | 1 | 15 min | 09:25 |
| 09:25 | Scheduled hit | 2 | 22 min 30 s | 09:47:30 |
| 09:26 | Early miss | 0 | 10 min | 09:36 |
| 09:36 | Scheduled miss | 0 | 90 min | 11:06 |
| 09:40 | Early hit | 0 | 90 min retained | 11:06 |

## Question selection 1.0.0

`selection.ts` exposes `selectCoordinate` and `selectNotation`. Pass a
consistent precomputed snapshot with profiles,
mastery, schedules and the same UTC epoch millisecond time used to evaluate
schedules. Refresh the snapshot when evidence or deadlines change. Selection
uses the supplied review status and overdue duration. It never reads storage,
replays attempts or consults a system clock.

```ts
const snapshot = { profiles: report.profiles, mastery, schedules, asOfMs };
const options = { strategy: "adaptive", snapshot } as const;
const start = { remaining: [], balance: 0 };
const first = selectCoordinate(start, config, options, random);
const second = selectCoordinate(first.pool, config, options, random);
const prompt = selectNotation(start, notationConfig, options, random, uniqueQuestionNamespace);
```

Keep separate pools for each run. Pass a random function returning values
in [0, 1) and a unique namespace per notation draw. Retain the returned
pool once per accepted draw. It already counts the orientation, unlike the
current trainer's answer-time bookkeeping. Standard takes only
`{ strategy: "standard" }` and delegates to the existing random draws.
Its bucket and skill are null. No derived state is persisted.

### Two-stage probability draw

The frozen `selectionV1` holds the initial parameters. Choose a nonempty
bucket proportionally to its configured weight, then draw one eligible
skill proportionally to its individual weight. Bucket sizes do not affect
the first draw. For example, Adaptive with only weakness and exploration
draws weakness with probability 50/65. These probabilities apply to each
draw independently of past bucket counts.

| Strategy | Weakness | Review | Exploration | Maintenance |
| --- | ---: | ---: | ---: | ---: |
| Adaptive | 50 | 25 | 15 | 10 |
| Weakness Focus | 75 | 15 | 5 | 5 |
| Scheduled Review | 15 | 75 | 5 | 5 |

First matching rule wins. Each weight is 1 + 4 × factor, with factors
clamped to [0, 1]. This keeps every eligible candidate selectable.

1. Unpracticed skills enter exploration with factor 1.
2. Practiced due or overdue skills enter review even with little evidence
   or low mastery. Factor = overdue milliseconds / seven days.
3. Learning, missing mastery or confidence below 50% enters exploration.
   Factor = 1 − confidence / 50. The provisional confidence gate requires
   ten attempts under mastery 1.0.0.
4. Remaining Weak skills enter weakness with factor 1 − mastery / 40.
5. Other practiced skills enter maintenance. Factor = elapsed time since
   practice / 30 days. Random choice and cooldowns support variety.

### Constraints and fallbacks

Choose a balanced view for Mixed. Coordinates use only the 64 square/view
keys for that orientation. Exclude the last three targets across views.
No aggregate, file or rank contributes extra tickets.

Notation resolves Mixed difficulty from a shuffled four-level pool. Each
candidate is one direction-specific category or moving piece. Filter
categories by level using the current SAN classification rules. Keep this
compatibility list aligned with changes to `moves.ts`. A generated move can
cover multiple skills but only one is requested. Try two legal walks of
up to six plies, then validated curated matches. If neither works, drop
only the target constraint and draw a distinct curated question at the
same level. All paths exclude the previous position/move key. Every level
currently has multiple curated moves. Exhaustion throws rather than
changing difficulty. Rare targets may repeatedly need fallback.

Metadata includes the strategy, selected skill and bucket, reason, mastery
and review evidence, requested constraints, actual characteristics and
fallback reason. Assessment uses the actual answered question.

### Synthetic validation

Node seeded draws (734) used a fixed White snapshot with all buckets
available, independently resetting the pool each draw. In 10,000 draws
per strategy, percentages in the table's column order were 49.25 / 25.42 /
15.18 / 10.15, 74.67 / 15.18 / 5.18 / 4.97 and 14.27 / 75.58 / 5.18 /
4.97. Mean coordinate selection cost ranged from 0.044 to 0.059 ms.

Separate seeded generation of 200 requests cycled through Beginner quiet,
Intermediate queen, Advanced en passant, Master rook, Beginner knight,
Intermediate capture, Advanced king and Master underpromotion. Mean time
was 7.32 ms and p95 was 14.90 ms. There were 93 procedural matches,
82 curated matches and 25 same-level substitutions. This fixed workload
does not estimate live fallback rates or mobile performance.

## Step 7.5 — Trainer integration

All three exercises offer the four strategies independently of format,
orientation, difficulty and assistance. Missing strategy means Standard.
Coordinate preferences are separate from the shared notation preferences.
The existing versioned checkpoint includes the configuration and generator
pool. Standard still uses the original draws and notation prefetch. It
never requests a history snapshot or starts a worker.

### Initialization and live updates

1. For adaptive strategies, `adaptiveClient.ts` starts a one-shot browser
   worker. It reads one complete IndexedDB snapshot through the adapter,
   including unindexed rows for validation. The read transaction finishes
   before processing. The worker terminates on completion or failure.
   Tests use the same reconstruction function with an injected adapter.
2. `reconstruct` captures each post-answer assessment from the scheduler's
   chronological pass. It also records the current session's first prior
   and latest observed mastery and due-review outcomes for selectable skills.
   No historical strategy or assistance flags are needed. Startup failure
   leaves existing records intact. A new clock starts after reconstruction.
   A restored challenge keeps its original wall deadline even during replay.
3. `PracticeRun` checkpoints the answer before writing it. After the storage
   transaction succeeds, append only an unseen attempt. A failed write leaves
   the original ID pending for retry. Restoration checks committed IDs and
   counts against storage. A late or tied timestamp triggers ordered replay
   for safety. Normal appends update only affected skill buckets and preserve
   the existing immutable batch semantics.
4. Each adaptive draw refreshes the fixed catalog's review status at the
   injected time. The controller defers adaptive draws until feedback and
   saving have finished. It keeps the selector's cooldown and level pool but
   counts orientation only when the answer is accepted. Response timing
   starts when the new question is ready, after the initial demonstration
   for writing. Timed sessions keep running throughout.

### Attribution and storage

Only new nonstandard attempts carry optional `selection` metadata with
strategy, selector version, requested skill and bucket. Existing version 1
stores and indexes are unchanged. No mastery, interval or profile snapshot
is persisted. An absent selection record does not identify the strategy
of a historical answer. Actual practice always comes from `skillsFor`.

Results count one bucket per committed answer. Unmatched targets appear
as substitutions and missing metadata as unknown. A notation answer may
practice multiple direction-specific categories and a piece. Skill review
counts can therefore exceed reviewed questions. Estimates compare the
first prior to the last session observation for each practiced skill.
They can fluctuate within a session and cannot establish long-term learning.
The optional explanations appear only in results.

Use one tab per session. Other tabs' new practice enters on the next
reconstruction. The worker returns in-memory state including seen IDs,
correct timings and mistake maps. Snapshot size, transfer and copy costs
grow with history. Browser storage can be cleared and is not a backup.

### Integration measurements

Run `node tests/adaptive-benchmark.mts` separately from the test suites.
On this Windows workspace, Node 24.16.0 processed chronological synthetic
histories comprising roughly two thirds coordinates, one sixth execution
and one sixth writing, cycling through the local notation fixtures.
Validation, sorting, full chronological profile and scheduler replay,
mastery capture and first selection snapshot took 563 ms for 1,000 rows,
6,645 ms for 12,000 and 27,520 ms for 50,000. These are single-run CPU
path measurements excluding fixture creation, IndexedDB I/O, worker startup,
message cloning and rendering. Large histories can cause a substantial
wait even though the browser performs replay off the UI thread.

Using the 50,000-row snapshot, elapsed milliseconds were as follows.

| Operation | Samples | Mean | p95 |
| --- | ---: | ---: | ---: |
| Coordinate selection | 1,000 | 0.174 | 0.299 |
| Mixed notation selection and generation | 100 | 20.19 | 32.63 |
| One append and snapshot refresh | 40 | 8.58 | 14.69 |

Draws use a fixed snapshot and fresh pools. Appends independently extend
the same baseline. Browser regressions use disposable Chrome contexts
with a production build. See the [runner setup](coordinate-training.md)
and run `node --test tests/adaptive.browser.mjs` alongside the existing suites.
