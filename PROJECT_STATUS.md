# MyChessMate project status

**Phase 1, Step 5.1 is implemented and awaiting approval.** Steps 5 and 5.1
remain uncommitted. No push is approved.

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

### Future UI refinement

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
| 1 | Notation trainer, adaptive practice, spaced repetition, statistics UI and offline PWA |
| 2 | Stockfish opponents, placement, internal Elo, game history and analysis |
| 3 | Tournament formats, AI personas, progression and trophies |
| 4 | Playable lessons, adaptive curriculum, voice input and optional Supabase sync |

See AGENTS.md for the full roadmap. Notation, scheduling, gameplay, engine, PWA and deployment remain pending.
