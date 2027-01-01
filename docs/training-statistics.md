# Training statistics — Phase 1, Steps 8.1–8.4

Step 8 is complete and closed. Open Statistics in the desktop sidebar or
More → Statistics on mobile.
The /stats page defaults to the last 30 days and all exercises.

## Data flow

The client requests `trainingStorage.statisticsSnapshot()` on entry, on
Refresh and when a background tab becomes visible. One read-only IndexedDB
transaction reads sessions and attempts together. After commit, the adapter
validates the records with the existing storage checks, yielding between
batches during expensive notation replay.
An unavailable database, failed validation or missing parent session shows
a retryable error. An empty database shows a link to training.

`indexHistory` in `src/lib/training/overview.ts` groups by session, keeps
one record per primary key and orders sessions newest first by start time
(with ID as the tie-breaker). Each detail lists answers oldest first.
`overview` takes this in-memory index, an explicit snapshot time and two
filters. It uses the shared `addAnswer` reducer and the same filtered rows
for totals, charts, exercise groups and session details. The statistics
page defers adaptive reconstruction until Mastery is opened.

## Boundaries and denominators

- Last 7 and Last 30 include today and the preceding 6 or 29 local
  calendar days, inclusive from local midnight through the snapshot time.
  Calendar arithmetic avoids assuming 24-hour days around daylight saving.
  All time has no lower cutoff. Refresh after midnight or to see new writes.
- An answer belongs to its submission date. Committed answers in active,
  completed and abandoned sessions count, including answers from sessions
  started before the range. Unanswered prompts and pending checkpoints do
  not count. Session detail shows only answers matching the current filters.
- Count sessions by start date and exercise, including zero-answer sessions.
  Completed and abandoned counts are separate. Active sessions have no
  recorded duration. Sessions with matching answers but an out-of-range
  start remain inspectable and are excluded from session totals.
- Recorded duration sums end minus start for matching closed sessions,
  including abandoned sessions. It includes breaks, feedback, background
  time and interruptions. It does not measure active interaction. Overlapping
  sessions each contribute their own elapsed interval. No closed sessions
  means unknown duration. Session details show the full elapsed interval.
- Accuracy is total correct divided by attempts. Each answer has equal
  weight regardless of session length. Mean correct time uses only valid
  correct responses, including zero and fractional milliseconds. A dash
  indicates unavailable data. Counts can legitimately be zero.
- Exercise bars show the selected exercise's share of attempts alongside
  its accuracy. Activity counts attempts. Accuracy dots show per-period
  accuracy. Empty periods have no dot. The accessible chart table gives
  exact counts and displayed percentages. All time groups the span from
  the first matching answer through today into at most 30 consecutive
  equal-width calendar-day groups, shortening the final group as needed.
  The charts make no claim about improvement.

## Compatibility and limitations

New sessions save an optional `practice` object with format, strategy and,
for notation, direction and configured difficulty. This uses the existing
version 1 store. No migration, backfill or derived statistics are persisted.
For older sessions, the interface shows unknown format, reports an adaptive
strategy only when all answers record the same recognized strategy, and
labels observed question levels separately from configured difficulty.
Absent strategy never implies Standard.

Legacy notation without direction contributes to all exercises in a separate
unknown group. Individual exercise filters include only identified answers.
A session with conflicting directions has no single exercise for session
counts. A legacy played move lacking actual SAN is shown as recorded squares
with any promotion. Original submitted writing is preserved.

The snapshot and index use memory proportional to local history. Initial
validation and ordering can take time on large histories. Filter changes scan
the in-memory rows without another database read. The UI initially shows
eight sessions and ten answers per expanded session, with incremental
controls. Returning from a hidden tab checks the session IDs, statuses and
immutable answer IDs. If these and the local date are unchanged, the dashboard
keeps its snapshot. Use Refresh for simultaneous visible tabs, external changes
or a clock correction. There is no continuous synchronization or remote backup.

## Coordinates

The Overview and Coordinates buttons share the local date filter. Switching
to Coordinates restricts the overview query to Coordinate Recognition while
retaining the chosen Overview exercise for the return trip. The coordinate
view uses the same filtered, deduplicated snapshot and includes accepted
answers from abandoned and active sessions.

`coordinateStats.ts` orders answers across sessions by timestamp and ID.
It accumulates each valid coordinate attempt once in Combined and once in
its recorded White or Black orientation, regardless of the session setting.
Square, file and rank all refer to the requested target. Combined accuracy
uses total correct divided by total attempts. Correct times are pooled
before calculating means and medians. Valid zero and fractional millisecond
times count. Even-sized medians average the middle two observations.
The storage adapter reports corrupt snapshots as read failures. The pure
coordinate reducer also skips invalid or duplicate input rows.

Metric, scope and square changes use precomputed in-memory groups. Date
changes rebuild them. The additional temporary arrays for ordering and
exact medians scale with the number of matching attempts. No additional
store, adaptive worker or profile reconstruction is involved.

### Reading the heatmap

Combined and White start at a8 in the upper left. Black rotates the board
180 degrees to start at h1. Every cell shows its identifier and a value.
Tab enters the board. Arrow keys move focus, Home and End jump to row edges,
and Enter, Space or a tap selects a square. The board is one tab stop.

| Metric | Display bands in increasing emphasis |
| --- | --- |
| Accuracy | Below 50%, 50 to below 75%, 75 to below 90%, at least 90% |
| Mean correct time | At least 3 seconds, 2 to below 3, 1 to below 2, below 1 |
| Attempt count | 1–4, 5–9, 10–19, 20 or more |

These are fixed presentation defaults. They do not determine mastery or
adaptive weakness. Bands use unrounded values. Compact cells round accuracy
to whole percentages and seconds to tenths, showing 10+ for ten seconds or
more and 999+ above 999 attempts. Inspect a square for more precision.
A dash on the board means unpracticed. A practiced square can show 0%
accuracy and n/a for timing because it has no correct answers.

Coverage counts distinct targets with at least one attempt out of 64.
The inspector flags one to four answers as limited evidence and shows
the latest ten outcomes (or fewer), last practice in local time and up to
three most frequent wrong selections. The summary lists up to five missed
targets and five directional target → selection pairs, sorted by count
then algebraic identifier. Single occurrences are shown with their counts.
The two explicitly labeled orientation comparisons always show both views
for the chosen dates. Other metrics follow the selected orientation.

## Notation

Notation shares the Overview date window and includes accepted answers from
abandoned sessions. Section filters survive switching views during a visit.
The exercise comparison holds board orientation fixed and shows both exercises.
The orientation comparison holds exercise fixed and shows both board views.
Everything else uses both filters. Orientation is the recorded board view,
independent of the moving side. Difficulty and piece come from the actual
question, including the original pawn on a promotion.

The memoized report groups the validated, deduplicated in-memory answers.
Each answer counts once overall and once for each distinct recorded category.
For example, a pawn capture may contribute to both Capture and Pawn capture.
Adding category counts would overstate total practice. Coverage is the fraction
of the 13 categories seen at least once. Legacy moves without details stay in
Combined totals and their recorded board view, with no inferred direction,
category, piece or difficulty.

Accuracy pools correct answers over attempts. Average and exact median times
pool correct samples in milliseconds before formatting. Combined timing depends
on exercise mix. Compare speed within an exercise. A dash marks missing evidence,
including no correct timing. One to four attempts carry a limited-evidence label.
Recent results use up to ten latest filtered answers, ordered by timestamp then ID.

The report shows up to five most frequent mistake pairs overall and within each
category. It groups by recorded exercise, expected move and submitted answer.
Written answers use the existing SAN whitespace and castling normalization for
grouping and show one original example. Executed moves include recorded squares
and promotion. Identical pairs across positions can share a count. No answer
is regraded and no cause is inferred.

Changing filters recomputes groups in memory. Exact medians sort correct samples
and mistake counts require temporary space per distinct pair. Opening a category
uses the computed report. No additional storage reads or adaptive worker are needed.

## Mastery

### Lifetime evidence and read-only interfaces

Opening Mastery lazy-loads the dashboard and sends the deduplicated answers
through the one-shot adaptive client. Its object request uses the statistics
snapshot through the snapshot timestamp. Trainer string requests keep their
existing storage path. The worker never reads IndexedDB for a projection.
Leaving during loading cancels the request. Completed reports stay in memory
across section changes, including a visit to the empty Overview. Retry,
snapshot replacement and route cleanup isolate
stale replies. No derived data is written.

The worker uses the existing chronological `collectReviews` visitor, now also
given the observed attempt ID. It retains the latest assessment, correct count,
up to ten recent outcomes, compact schedule, sampled progression and counts
of selectable skill reviews per reviewed answer. Only the last timestamp
and review map are needed by `reviewSchedules`. The narrower input requirement
allows omitting the profiler's large internal buffers. The existing
`selectable`, `priority` and `notationCandidates` functions are exposed for
inspection. All mathematical rules remain those of [Step 7](adaptive-learning.md).

The 210 coordinate and 65 notation skills exclude overall, coordinate and
notation totals. Counts overlap because an answer can inform several skills.
Coverage counts practiced skills in scope. Evidence confidence tracks sample
size. Mastery uses recency-weighted accuracy and supported correct-response
fluency. Estimates can change in either direction. Unknown metadata contributes
only to known dimensions. Unexplored skills have no score or deadline and
zero evidence confidence.

Combined square cells use the square profile. White and Black use the actual
square/view profiles. The map shades rounded values in 25-point bands. These
are display bands only. The weakness marker counts directly selectable Weak
profiles clearing the confidence gate and outside the due-review bucket.
Combined, rank and file profiles are context only. Review filters can narrow
the list to direct trainer targets, across all difficulties. The clock refreshes
status on focus, at approaching deadlines and at least every 30 seconds while
visible, subject to browser throttling. Exact equality is due. The next
millisecond is overdue. Neither changes mastery.

### Historical views

Dates restrict the displayed skill progression and strategy history. All
historical prefixes start with the earliest available evidence. Each point
uses cumulative observed accuracy and the engine's score immediately after
the same observation. Last 7 and 30 retain the last observation per local
calendar day. All time retains the last per equal-width calendar interval,
using the ceiling of the entire history span in days divided by 30, minimum
one day. The final interval may be shorter. Empty intervals are omitted.
One day may yield just one point. Values between observations are unknown.
This is reconstruction under the installed model, not archived predictions.

The preview uses the selector's configured probabilities, eligible targets
and first-matching bucket priority. Effective shares divide each available
weight by the sum of available weights. It models a fresh draw before
cooldowns, for one resolved view or difficulty. Mixed cycles through these
choices. Limited evidence, no ready reviews and restricted candidates can
produce identical bucket choices. Generation may still substitute a target.
Recommendations open setup only and cannot guarantee a particular draw.

Session counts use recorded settings or consistent strategy tags across the
entire session. Individual answers use session settings when available,
otherwise their own recorded strategy. Missing tags never imply Standard.
Reason percentages use only valid attributed requests in the date and exercise
window. A known mismatch against the answer's actual selectable skills counts
as a substitution within its requested bucket. Failed generation attempts and
the exact fallback route are unavailable. No probability is assigned to a past
draw. Successful reviews count correct due or overdue selectable skill updates
over all such updates, including ordinary practice. A single notation answer
can cover multiple reviews. Raw comparisons are confounded by exercise,
question difficulty, assistance, practice mix and self-selection. They cannot
establish learning effectiveness.

### Performance

`node tests/adaptive-benchmark.mts --stats` uses Step 7's synthetic mixture.
One local Node run measured 167 ms, 2,329 ms and 8,932 ms for 1,000, 12,000
and 50,000 attempts. Median times for schedule refresh, catalog counts,
one coordinate preview and one progression lookup together were 0.47, 0.50
and 0.48 ms over 100 samples per size. These exclude browser startup,
message cloning, storage, rendering and strategy-history grouping. Replay
validates attempts again inside the worker. Large histories require memory
for the input copy, transient profile data and reviewed-answer IDs. Traces
retain at most 60 points per skill. Date and exercise changes can still scan
matching answers in memory. No replay is needed to inspect skills or change
filters.

### Benchmark interpretation

Steps 7.5 and 8.4 used the same synthetic history mix and shared chronological
replay. Their timed workloads differ. Step 7.5 built the trainer's incremental
state and first selection snapshot. Step 8.4 built a dashboard projection
with bounded historical samples and review attribution, then measured
snapshot refresh and inspection separately. The two runs cannot establish
a speedup or predict end-to-end browser latency.

## Accepted limitations

- Large histories require an initial worker replay. Inspection reuses the
  completed result while the snapshot remains valid.
- Each progression view shows at most 30 historical samples per skill.
  Changes between displayed samples can be hidden.
- Missing legacy metadata stays unknown. Recorded requests can reveal
  substitutions, but generator retries and fallback paths are unavailable.
- Simultaneously visible tabs do not synchronize continuously. Use Refresh
  after practice in another tab.
- Chrome touch emulation covers narrow layouts. Physical-device testing
  remains pending.
- Strategy comparisons describe practice records. They cannot show that a
  strategy caused faster learning.

## Verification

Final acceptance passed 148 automated tests and five production Chrome
suites on desktop and simulated 320 px touch. The statistics suite also
verifies that switching through an empty Overview preserves the completed
Mastery projection and skill scope without starting another worker.

Run `npm test` for the pure aggregation and isolated IndexedDB tests.
With a production server and the external Chrome runner described in
[coordinate training](coordinate-training.md), run
`node --test tests/statistics.browser.mjs`. This suite uses disposable
browser contexts, exercises both navigation layouts and checks filter reads,
worker creation, session details, error handling and retry. It also checks
the coordinate controls, rotation, inspection, keyboard selection and the
preserved Overview filter on desktop and simulated 320 px touch. Notation
checks cover empty views, a recorded written mistake, category inspection,
piece and difficulty rows, filter retention and database transaction counts.
Mastery checks cover lazy loading, empty and limited evidence, direct targets,
review filters, map rotation, skill inspection, strategy diagnostics and
worker reuse. The additional synthetic history is confined to disposable
Chrome contexts. Run `node --test tests/adaptive.browser.mjs` for trainer
worker regressions.
