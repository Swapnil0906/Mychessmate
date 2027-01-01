# MyChessMate project status

**Phase 1, Step 8 is complete and closed.** Steps 8.1–8.4 are approved.
**Step 9 is the next pending milestone** and has not started.

## Step 8 final acceptance

- Overview, Coordinates, Notation and Mastery share a validated history
  snapshot. Accepted answers from abandoned sessions count. Historical
  filters leave lifetime mastery and current review eligibility intact.
- Fixed an empty-history navigation issue that discarded the Mastery
  projection and selected scope on return to Overview. The statistics
  browser regression checks both scope retention and worker reuse.
- Compared the integration against Step 7 checkpoint `85b22b1`. Adaptive
  mathematics, selection rules, fallbacks and trainer lifecycle are unchanged.
  The trainer and dashboard benchmark paths measure different work.
- Final acceptance passed all 148 automated tests and all five production
  Chrome suites on desktop and simulated 320 px touch (Statistics, Coordinate
  Recognition, Read & Execute, Observe & Write and adaptive integration).
  ESLint, route type generation, strict TypeScript, production build and
  Git whitespace checks passed.
- Accepted limitations include large-history replay cost, bounded progression,
  missing legacy and generator retry details, limited cross-tab updates and
  pending physical-device testing. Strategy comparisons cannot establish
  causal learning effects. See [statistics limitations](docs/training-statistics.md#accepted-limitations).

## Step 8.4 — Mastery progression and adaptive insights

- Added lifetime counts for 275 skills, coordinate mastery and confidence
  maps, skill inspection, sampled progression, scheduled reviews, setup
  links, strategy previews and filtered strategy history on /stats.
- Reused the Step 7 worker and exposed read-only selection and schedule
  information. No changes to model mathematics, trainer settings or
  persistent storage. See [definitions and limitations](docs/training-statistics.md#mastery).
- All 148 automated tests passed (139 existing and nine new), along with
  ESLint, route type generation, strict TypeScript and production build.
  Statistics and adaptive worker Chrome suites passed on desktop and
  simulated 320 px touch. Other trainer behavior was unchanged. No
  physical-device testing or claims of learning effectiveness.
- Local synthetic projection took about 0.17, 2.33 and 8.93 seconds for
  1,000, 12,000 and 50,000 attempts. Worker startup, cloning, IndexedDB
  and UI rendering are outside these Node timings. Large histories still
  require a full initial replay. Visible tabs do not continuously sync.

## Step 8.3 — Notation statistics

- Added Notation to /stats with exercise and orientation filters, category
  inspection, coverage, recent performance, recorded mistakes and breakdowns
  by piece and actual difficulty. Section filters survive switching views.
- The report reuses the date-filtered snapshot. Legacy gaps remain unknown.
  See [definitions and limitations](docs/training-statistics.md#notation).
- All 139 tests passed (132 existing and seven new), along with ESLint,
  route type generation, strict TypeScript and production build. The extended
  statistics Chrome suite passed on desktop and simulated 320 px touch,
  including checks for extra database opens, transactions and adaptive workers.
  No physical-device testing. Trainer behavior was unchanged, so the broader
  trainer browser suites were outside this validation scope.

## Step 8.2 — Coordinate statistics

- Added Overview and Coordinates navigation on /stats. Coordinates includes
  a 64-square heatmap, square inspection, orientation comparisons, coverage,
  common mistakes and file/rank tables. The date filter is shared and the
  Overview exercise choice is retained.
- Aggregation uses actual attempt orientations and pooled correct timings.
  See [heatmap thresholds and limitations](docs/training-statistics.md#coordinates).
  No trainer, storage, adaptive engine or dependency changes.
- All 132 automated tests passed (125 existing and seven new), along with
  ESLint, route type generation, strict TypeScript and production build.
  The extended statistics Chrome suite passed on desktop and simulated
  320 px touch, including keyboard interaction, filter changes without new
  database opens and no adaptive worker. No physical-device testing.
  The four unchanged trainer suites were outside this validation scope.

## Step 8.1 — Statistics and session history

- Added /stats to desktop navigation and mobile More. The overview includes
  weighted accuracy, correct-only timing, recorded duration, session counts,
  activity, accuracy progression and exercise shares. Expand a session to
  inspect answers. Date and exercise filters reuse a single local snapshot.
- New sessions record format, strategy and applicable notation settings.
  Historical gaps stay unknown. No migration, derived storage, charting
  dependency or adaptive reconstruction. See [definitions and limitations](docs/training-statistics.md).
- Initial Chrome checks caught an unused Statistics stylesheet preload on
  trainer routes. Statistics links now load the route on demand.
- All 125 Node tests (119 existing, six new) and all five production Chrome
  suites passed on desktop and simulated 320 px touch. Filter checks found no
  extra IndexedDB opens or adaptive worker. ESLint, route type generation,
  strict TypeScript and production build passed. No physical device testing.

## Step 7 — Architecture and known limitations

IndexedDB attempts supply 275 skill profiles and three totals. Chronological
replay estimates mastery and confidence, then schedules reviews per skill.
The selector combines weaknesses, reviews, exploration and maintenance for
all three exercises. Standard bypasses adaptive initialization.

- Large histories delay startup even with worker replay. The Node measurements
  below exclude IndexedDB reads, worker startup, message transfer and rendering.
  Chrome regression checks did not benchmark end-to-end browser startup.
- Active sessions do not synchronize across tabs. Use one tab per session.
  Other tabs' answers become visible at the next reconstruction.
- Mobile coverage used simulated touch. Physical-device testing remains open.

Persistent adaptive snapshots and reconstruction caching are optional future
optimizations. Neither is implemented or required for Step 7 closure.

## Step 7.5 — Adaptive trainer integration

- Added opt-in strategies to all three exercises. Standard stays the default.
  A one-shot worker replays IndexedDB history. Normal live updates use each
  committed answer once. Recovery retains the original timed deadline.
- Optional selection metadata supports results-only explanations, actual
  bucket counts, substitutions, skill estimates and review outcomes.
  No new project dependencies, schema change or persisted derived state.
- Node reconstruction took 0.56 s, 6.64 s and 27.52 s at 1,000, 12,000 and
  50,000 synthetic attempts. Large histories can delay adaptive startup.
  See [measurement scope and limitations](docs/adaptive-learning.md#integration-measurements).
- All 119 Node tests passed (109 previous and ten new). All four production
  Chrome suites passed on desktop and simulated 320 px touch, including
  adaptive refresh and results. No physical device testing. ESLint, Next
  type generation, strict TypeScript and production build passed.

## Step 7.4 — Adaptive question selection

- Added standalone version 1.0.0 selection for Standard, Adaptive, Weakness
  Focus and Scheduled Review. Uses precomputed observations, assessments and
  schedules. No trainer integration, UI changes, dependencies or storage writes.
- Added optional notation piece targeting and explicit same-level fallback.
  See [selection rules and measurements](docs/adaptive-learning.md#question-selection-100).
- All 109 tests passed (101 existing and eight new), plus ESLint, Next route
  type generation, strict TypeScript and production build. No browser checks.
  The seeded simulations covered 30,000 strategy draws. The separate 200-request
  notation benchmark averaged 7.32 ms with 25 target substitutions.

## Step 7.3 — Spaced repetition scheduler

- Added pure scheduler 1.0.0 using the mastery classification after each
  accepted answer. Early practice cannot postpone a review. Overdue time
  stays separate from mastery and confidence.
- Replay uses chronological committed attempts through an optional profiler
  visitor. Incremental batches retain scheduling history across mastery window
  rollover. Complete reconstruction requires the full available history.
  See the [review rules and timeline](docs/adaptive-learning.md#review-scheduler-100).
- All 101 tests passed (92 existing and nine new), along with ESLint, Next
  route type generation, strict TypeScript and production build. No UI changes
  or browser checks. No stored schedules, trainer integration or dependencies added.

## Step 7.2 — Mastery estimation

- Added pure model 1.0.0 for single skills and complete reports. It separates
  evidence confidence from mastery and reports missing timing or exercise data.
- The original ten recent answers cap perfect mastery at 84.12. A separate
  100-answer in-memory window makes all bands reachable. The latest 20
  observations supply normalized correct-only timing. See the
  [model and examples](docs/adaptive-learning.md) for assumptions and limits.
- All 92 tests passed (82 existing and ten new), along with ESLint, Next
  route type generation, strict TypeScript and production build. No browser
  checks were needed. No trainer changes, persistent estimates or scheduling.

## Step 7.1 — Skill observations

- Added a pure profiler for 210 coordinate and 65 notation skills, plus
  overall and per-mode totals. Profiles retain chronological recent answers,
  both streak outcomes, first and last practice, raw counts and accuracy,
  correct-only mean and median times, and recurring mistakes.
- Added read-only `trainingStorage.getSkillProfiles()` and in-memory batch
  updates. The profiler counts committed IDs once, including accepted attempts
  from abandoned sessions. Legacy notation contributes only to known dimensions.
  Invalid and duplicate rows are counted separately. No migration, stored
  derived data, trainer changes, scoring or scheduling.
- The isolated 12,000-answer Node benchmark took 1,501 ms including validation
  and summarization, excluding IndexedDB I/O. Exact medians and mistake
  tracking use memory proportional to evidence retained. See the
  [skill model and limitations](docs/adaptive-learning.md).
- All 82 Node tests passed (73 existing and nine new). ESLint, Next route
  type generation, strict TypeScript and the production build passed.

## Step 6.4 — Training consolidation

- Reviewed shared configuration, timing, feedback, recovery, navigation,
  completion, accessibility and results reset across all three exercises.
- Reproduced a lost explicit exit when the player ended a challenge during
  a pending answer write, the write failed and recovery occurred after expiry.
  The shared controller now checkpoints the exit decision immediately. A
  regression test verifies abandonment, elapsed time and exactly one answer.
- Verified mixed exercise history, legacy compatibility, target attribution,
  correct-only speed and overlapping notation categories in isolated IndexedDB.
  The current report combines notation directions. Raw rows support separate
  analysis where metadata exists. See [adaptive learning readiness](docs/adaptive-learning-readiness.md)
  for missing historical context, performance considerations and integration points.
- All 73 Node tests passed (71 existing, two new), along with ESLint, Next
  route generation, strict TypeScript and production build. No database changes,
  dependencies, UI changes or adaptive logic.
- All three existing browser suites passed in one production Chrome run on
  desktop and simulated touch, including 320px, keyboard interaction, recovery,
  navigation and results reset. No console errors were reported. Physical
  devices and assistive technology were not tested. The existing Node module
  detection warning remains.

## Step 6.3 — Observe & Write

- Confirmed that the previous Upcoming label referred to Observe & Write.
  Both exercises are now selectable under Train → Algebraic Notation.
- Added a before/after demonstration with replay, original position inspection,
  editable SAN input, optional notation keypad and strict local grading.
  Initial demonstration time is excluded from answer speed. Replay consumes
  response time and the absolute challenge deadline continues throughout.
- Written answers preserve submitted text, position and expected move details
  without a synthetic played move. Existing execution and coordinate records
  remain compatible with IndexedDB version 1. See [notation training](docs/notation-training.md).
- All 71 Node tests passed, including 64 existing and seven new tests. ESLint,
  Next route types, strict TypeScript and production build passed.
- Production Chrome suites passed for coordinates and both notation exercises
  on desktop and simulated touch. Writing checks covered 320px, 390px, 812px
  landscape and 1366px, physical keyboard event simulation, keypad editing,
  reduced motion, both castles, en passant, all promotions, custom challenges,
  timed expiry, refresh, review and navigation. No console or hydration errors
  were detected. Physical devices and screen readers remain untested.

## Step 6.2 — Read & Execute

- Enabled /train/notation with five difficulty choices, all three formats,
  independent orientation, custom limits, optional labels, move indicators
  and explanations. Observe & Write remains upcoming.
- Both trainers share the setup form, lifecycle, deadline, recovery, pending
  write handling and results shell. Each keeps its own preferences, generator
  and grading. Coordinate storage keys and existing records remain compatible.
- Added validated execution details to notation answers and enabled mixed
  notation sessions without an IndexedDB migration. Review uses the shared
  board to compare starting and expected positions. Category summaries show
  only practiced categories. See [notation training](docs/notation-training.md)
  for architecture, limitations, test instructions and measured draw times.
- All 64 Node tests passed (53 existing and 11 new), including recovery of a
  failed promotion write after expiry. ESLint, Next route generation, strict
  TypeScript and production build passed. Node's module detection warning remains.
- Production Chrome checks passed for both trainers on desktop and simulated
  touch. Notation checks covered Free, Timed and Fixed, all levels, all board
  orientations and palettes, tap, desktop drag and keyboard input, both castles,
  en passant, promotion choices and cancellation, expiry during promotion,
  review, navigation, refresh and setup reset. Tested 320, 375, 390, 430, 812
  landscape and 1366 CSS pixels. No horizontal overflow or browser console
  errors were detected. No physical device or screen reader tests were run.

## Step 6.1 — Algebraic notation foundation

- Added shared TypeScript questions, legal move classification, four notation
  complexity levels and Mixed, bounded generation, strict SAN and move
  evaluation, and local explanations for both planned exercises.
- Validated 48 targets from 20 locally constructed legal lines. The seeded
  run generated 1,000 questions across all 13 categories with zero failures
  (643 procedural and 357 curated). All 53 tests passed, including 42 existing
  tests. ESLint, Next route types, strict TypeScript and production build passed.
- See [notation training](docs/notation-training.md) for coverage, contracts
  and the Step 6.2 storage extension for written answers. No UI, coordinate
  trainer, dependency or database changes.

## Step 5.1 — Coordinate trainer refinements

- Timed challenges use an absolute wall-clock deadline saved with the checkpoint.
  Hidden tabs, suspension, refresh, feedback and saving consume time. Individual
  responses still use performance.now(). A hidden unanswered prompt is replaced.
- Refresh automatically restores this tab's active session, configuration,
  progress and question pool. IndexedDB rows are reconciled with the pending ID.
  Older checkpoints derive the deadline from the original session start. The
  personal training clock is sensitive to manual system clock changes.
- Added Custom limits (10 seconds to 4 hours, 1 to 1,000 questions), digit-only
  entry, normalized durations, persistence, 400/850 ms feedback and 135 ms
  reduced-motion-aware fades. Older preset preferences remain valid.
- In-app exit requests use a confirmation dialog. Confirming waits for saves.
  Leaving completed results resets the cached UI while retaining training history.
  No schema migration, package change, shared board change or global scaling.
- All 42 Node tests passed (the previous 33 plus nine), as did ESLint, route
  generation, strict TypeScript, production build and Git whitespace validation.
  The pre-existing Node module detection warning remains.
- The optional production browser regression suite passed with Chrome desktop
  and simulated mobile. A 60-second run with three answers retained the same ID,
  deadline and rows through a 15-second tab switch and refresh. Headless Chrome
  kept both tabs visible, so the test explicitly froze JavaScript during the
  switch. Verified expiry, Home → Train reset, unchanged history, custom inputs,
  free/fixed recovery, an expired refresh, dialog behavior, new IDs and Settings
  → Back reset. No physical devices were tested in this pass.
- See [coordinate training](docs/coordinate-training.md) for the current lifecycle
  and test instructions. Step 5's original background pause is superseded.

## Step 5 — Coordinate Recognition (initial implementation)

- Replaced the Train placeholder with the training menu. /train/coordinates
  provides Free Practice, Timed Challenge and Fixed Challenge with optional
  labels and White, Black or balanced Mixed orientation.
- Reused ChessBoard, the existing palettes, training adapter and statistics.
  Mixed sessions retain concrete orientation per answer. No database migration
  or new dependency was needed. See [trainer lifecycle](docs/coordinate-training.md).
- Added deadline-based timing, feedback, hidden-tab pause, recovery of interrupted
  sessions, pending-answer retry and a single-session results view.
- All 33 Node tests passed, including the previous 22. ESLint, strict TypeScript,
  Next route generation and production build passed. The non-fatal Node module
  detection warning remains.
- Production checks in disposable headless Chrome profiles covered all formats,
  orientations and palettes, labels, automatic progression, a 10-question mixed
  session, a real 30-second countdown, reload recovery, simulated visibility and
  write failure, retry, exits and Back/Forward navigation. Checked 320, 375,
  390, 430, 812 landscape and 1366 CSS pixel widths. Touch was simulated.
  No physical-device or screen reader testing in this step.

### Future Step 10 — Visual overhaul

The current interface is functional but feels too simple for the intended
product. Plan a polished, immersive chess gaming experience with stronger
visual hierarchy, thoughtful board presentation and responsive interaction
details. Preserve accessibility, the approved palettes and piece artwork.
This redesign is deferred until Step 10 is explicitly approved.

The developer finds the desktop proportions more comfortable at 80% browser
zoom. Revisit desktop spacing and sizing in a future approved UI step. No
global scaling or shell redesign was applied.

## Step 4 — Reusable chessboard, approved and manually tested through checkmate

- Replaced the Settings-only preview with one controlled board for preview, square
  selection and legal moves. The parent owns the position. The board uses chess.js
  rules and react-chessboard square mapping and SVG artwork. No new dependencies.
- Added the unlinked development lab at /dev/board. Its state is in memory only.
  See the [board API](docs/chessboard.md) for callbacks, input, and history limits.
- All 22 Node tests passed (10 board and 12 training storage). ESLint, route type
  generation, strict TypeScript and production build passed. The existing Node
  module detection warning remains.
- Automated headless Chrome tests covered desktop mouse and emulated touch,
  tap, drag, orientation, indicators, keyboard moves and selection, all promotions,
  castling, en passant, checkmate lock, six palettes and the Settings preview.
  Checked square dimensions and overflow at 320, 375, 390, 430, 812, 1024 and
  1366 CSS pixels. Inspected desktop and mobile screenshots including Monochrome.
  Final runs had no console or hydration errors and no lab IndexedDB databases.
- Production HTTP requests to /dev/board with and without a query returned 404.
  The production Settings preview retained an independent palette after reload.
  Physical touch devices, Safari, Firefox and screen readers were not tested.

## Step 1 — Foundation, approved and pushed by the developer

- Inspected the empty main branch and preserved the existing GitHub origin.
- Initialized Next.js App Router in the repository root with npm, strict TypeScript,
  src, @/* imports, Tailwind CSS and ESLint. Retained the empty template route.
- Installed chess.js and react-chessboard and generated package-lock.json.
- Documented the workflow and engineering rules in AGENTS.md. Verified Git ignores
  dependencies, build output and local environment files.
- Defined type-only contracts in src/lib/storage.ts for profiles, training, ratings,
  PGN game records, analysis, tournaments, trophies, snapshots and async storage.

## Step 2 — Application shell and appearance, approved and pushed by the developer

- Added responsive navigation, Home, More, Settings and five in-development routes.
  Home shows Unrated. The shell supports hiding navigation during future sessions.
- Added six themes, Light, Dark and System modes, a matching or independent board
  palette, live static preview and reset. Only appearance preferences persist locally.
  A versioned key and allowlisted pre-paint read handle stale and invalid data.
- Reused local react-chessboard SVG pieces. See public/credits.txt for artwork and
  library notices. Added a browser favicon. No installation or service worker work.
- No project dependencies changed. Tailwind v4 utilities work through the existing
  Turbopack loader without an extra PostCSS configuration.

## Step 3 — Local training storage, approved

- Added versioned native IndexedDB session and attempt storage behind TrainingStorage.
  Raw answers and session totals commit together. Duplicate IDs reject. Active sessions
  and committed attempts can be recovered after closing the page.
- Added validation and pure statistics for mode, orientation, square, file and rank.
  Appearance remains in localStorage. No UI or training selection logic changed.
- See [training storage](docs/training-storage.md) for contracts, migration rules,
  data loss risks and test instructions. Browser storage is not a permanent backup.

## Step 3 verification

All 12 Node tests passed using fake-indexeddb 6.2.9 (development only). ESLint,
Next.js route generation, strict TypeScript and the production build passed.
Node emitted a non-fatal module detection warning while loading TypeScript tests.

Automated headless Chrome checks used disposable contexts. Native IndexedDB
write, duplicate rejection, reload recovery, reporting, completion and preference
preservation passed using locally transpiled adapter modules. The production
dashboard, navigation, eight routes at seven widths, all twelve theme variants,
System changes, keyboard selection, board choice, persistence and reset passed.
No manual device checks were performed in Step 3.

## Earlier verification

Step 2 passed ESLint, Next route type generation, strict TypeScript and the production
build. Headless Chrome on Windows checked all eight routes at 320, 375, 390, 430,
768, 1024 and 1366 CSS pixels for overflow and navigation state. The desktop sidebar
exposes More destinations directly. Inspected mobile, tablet and desktop screenshots.

All twelve theme variants, emulated OS switching, independent palette retention,
reload, invalid preferences, reset, keyboard radio navigation and More to Settings
navigation passed. No browser console errors or hydration warnings in the final run.
Minimum checked semantic text contrast was 4.96:1. Visually inspected all twelve SVG
variants on pure black and white. Physical devices, Safari, Firefox and assistive
technology were not tested.

Node.js 24.16.0 and npm 11.13.0. The full npm dependency tree, ESLint,
Next.js route type generation, tsc --noEmit and the production build passed.
The installation audit reported zero vulnerabilities.

ESLint 9.39.5 satisfies the installed import, JSX accessibility and React plugins.
npm marks ESLint 9 as unsupported. Recheck plugin compatibility before moving to ESLint 10.

## Remaining roadmap

| Phase | Pending work |
| --- | --- |
| 1 | Step 9 pending, offline PWA and Step 10 visual overhaul |
| 2 | Stockfish opponents, placement, internal Elo, game history and analysis |
| 3 | Tournament formats, AI personas, progression and trophies |
| 4 | Playable lessons, adaptive curriculum, voice input and optional Supabase sync |

See AGENTS.md for the full roadmap. Gameplay, engine, PWA and deployment remain pending.
