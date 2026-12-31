# Algebraic Notation — Phase 1, Step 6.3

The question engine modules live in `src/lib/training/notation/`. The engine uses chess.js 1.4.0 independently of React and storage. Both exercises
use the same question. Read & Execute can show the SAN and starting position.
Observe & Write can show the transition from the starting to the resulting
position and withhold the SAN until grading.

## Move contract and classification

`moves.ts` exports `classifyMove` for a verbose legal chess.js Move. A
`ClassifiedMove` contains `fenBefore`, `fenAfter`, `sideToMove` (w or b), `piece`
(the original piece), `from`, `to`, optional `promotion` (q/r/b/n), canonical
`san`, `uci` (chess.js LAN), `categories` and a concrete `difficulty`.
`NotationQuestion` adds an ID and source. Display orientation is a separate
choice for either side to move.

Flags identify captures, castling and promotions. En passant counts as a pawn
capture even though chess.js gives it a separate flag. The SAN suffix gives
either check (+) or checkmate (#). The qualifier printed between a piece
letter and capture marker or destination identifies file, rank or full square.
This respects pinned alternatives. A pawn capture's file is never a qualifier.
Quiet means no capture, check, mate, promotion or castle. A quiet move can
still need disambiguation.

Difficulty measures the complexity of writing notation. It has no Elo or
playing-strength interpretation. Apply the first matching row.

| Level | Rule | Examples |
| --- | --- | --- |
| Master | Underpromotion, full-square qualifier, or an Advanced feature combined with check, mate or an independent capture | a8=N, Nb3d2, exd6+ en passant, axb8=Q+ |
| Advanced | Castling, en passant (its inherent capture counts once), queen promotion, file or rank qualifier | O-O, exd6 en passant, a8=Q, Nbd2, N1d2 |
| Intermediate | Remaining captures, checks and mates, including combinations | exd5, Bxf7+, Qxf7# |
| Beginner | Remaining ordinary quiet moves | e4, Nf3 |

## Generation

```ts
const next = createNotationGenerator({ namespace: uniqueRunId });
const question = next({ difficulty: "mixed", category: "enPassant" });
```

Keep one generator per run. Supply a unique namespace for each new instance
(including after recreation). IDs append an increasing serial. Pass a seeded
`random` function returning values in [0, 1) for reproducible sequences.
The default uses Math.random. Mixed samples a level uniformly unless a category
is specified, in which case all levels matching the category are eligible.

- `generator.ts` plays 1 to 6 random legal plies from the initial position
  for Beginner, or a sampled validated starting position for other requests.
  It skips terminal positions, then samples matching legal moves. A question
  may itself deliver mate. The default budget is two trials. Options allow
  0–8 trials (`maxAttempts`) and 1–32 plies per trial (`maxPlies`).
- On exhaustion the generator samples matching curated targets. A zero trial
  budget selects only curated moves. Both paths exclude the last successful
  position and UCI pair, ignoring FEN move counters. Later repeats are allowed.
  A null result means neither source supplied a distinct match within budget,
  for example a Beginner capture. Callers should handle it without a retry loop.
- `fixtures.ts` contains 20 locally constructed lines with 48 alternative
  targets. No dataset was imported. Each line replays from the normal start
  using strict SAN and exact spelling checks. Every target must appear among
  the final legal moves. The long knight lines promote a pawn to create three
  knights. Two share the relevant file and two share the relevant rank, so
  one knight must give both coordinates. The en passant lines finish with
  the opposing double pawn push.

## Evaluation and explanations

`evaluation.ts` checks execution against legal moves in a fresh copy of the
starting FEN. A missing promotion or impossible move is `illegal`. A legal
move with a different source or destination is `incorrectLegal`. The same
route with a different legal promotion is `incorrectPromotion`. Only an exact
match is `correct`. The caller retains the original question on every outcome.

`evaluateSan` trims surrounding whitespace and accepts all-zero castling
(0-0 or 0-0-0, retaining a trailing + or #). The normalized answer must equal
the exact chess.js SAN. Internal spaces, mixed zeros and letters, lowercase
castling, annotations, missing or extra x, wrong qualifiers, promotion changes
and incorrect or omitted check or mate suffixes fail.

`explanations.ts` returns ordered concept, symbol and description entries.
Implicit concepts such as the absence of a pawn letter and the en passant
capture mechanism have an empty symbol.

## Read & Execute

Open /train/notation from Train. NotationSetup and NotationSession supply
the notation-specific controls, legal-move board and review. PracticeSetup,
PracticeSession and usePracticeTraining share setup inputs, timer updates,
visibility listeners, navigation confirmation and results controls with
coordinates. The reusable practiceRun controller owns the clock and writes.
Each trainer supplies its own draw, grade, result reducer and storage keys.

The initial settings are Beginner, Free Practice, White at the bottom,
coordinates and explanations on, legal destinations off. Format and limit
validation come from coordinate.ts. Notation preferences use
`mychessmate.notation.v1` independently of coordinate and appearance settings.

### Questions and answers

- trainer.ts draws once per question. Each draw uses a new unique namespace
  and passes the previous position and UCI key into the Step 6.1 generator.
  Mixed difficulty samples without replacement in groups of four. Mixed
  orientation balances pairs of answers independently of side to move.
  A discarded prompt can consume a difficulty draw. During feedback the hook
  schedules one preparation after the initial paint. The prepared draw does
  not advance the saved pool until it is displayed.
- The board receives only the starting position before grading. Check hints
  are off. Optional destinations apply to the player's selected piece. A
  cancelled promotion emits no move. Illegal moves leave timing and position
  intact. A legal submission locks input synchronously. A wrong promotion or
  wrong piece counts as a miss even if the destination matches.
- A correct answer shows the resulting position. A miss keeps the starting
  position, marks the attempted route in red and the expected route in green,
  and names the actual SAN and expected route. Green takes priority where
  squares overlap. A wrong promotion uses both borders on the same route.
- Feedback lasts at least 400 ms on success and 850 ms on a miss. The next
  question waits for the write. Free Practice with explanations holds the
  answer for Explain or Next question. Other configurations advance
  automatically. A timed deadline takes precedence over feedback and closes
  pending promotion dialogs without creating an answer.
- Results summarize only the current session. The category panel gives
  correct counts, sample sizes and percentages for observed categories only.
  A single attempt may contribute to several categories. Review opens on
  mistakes when available. Switch to all moves or compare the starting
  position with the expected result. Detailed explanations follow the setting.

### Persistence and recovery

The active ID lives in sessionStorage under `mychessmate.notation.active.v1`.
The localStorage checkpoint `mychessmate.notation.pending.v1.<id>` holds
configuration, elapsed time, deadline, difficulty bag, previous question key,
orientation balance, any pending answer and closure intent. A question still
awaiting input is replaced on recovery without a miss. The response clock
uses performance.now() from the enabled board's layout effect. Hiding the
page stops individual timing. The absolute timed deadline continues through
backgrounding, saving, feedback and refresh. System clock changes can affect
personal practice deadlines.

A new NotationAttempt retains fenBefore, targetSan, target, played, the
actual orientation and all common timing and identity fields. Its optional
execution metadata is validated against chess.js as described in
[training storage](training-storage.md). Version 1 IndexedDB remains intact.
The checkpoint precedes the write. Retry and refresh compare nested fields
on matching IDs, count committed rows once and replay outstanding writes.
If local storage itself fails, keep the page open to retry. Use one tab per
session. Browser storage can be cleared and provides no permanent backup.

Ending free practice completes it. Leaving an unfinished challenge abandons
it after saving accepted answers. In-app exit requires confirmation. Browser
refresh and history traversal preserve active recovery. Completion removes
the checkpoint and pointer. Leaving results drops the cached UI. Train again
starts a new ID.

## Observe & Write

Both exercises are available from Train → Algebraic Notation. The Exercise
selector persists the direction in the existing notation preferences. Older
configurations without a direction use Read & Execute. Both exercises share
the difficulty, practice format, duration, question count, orientation, labels
and explanations. Legal destination indicators and the optional notation
keyboard retain separate values when hidden. Coordinate settings are independent.
Both directions share the notation strategy preference, defaulting to Standard.
The [adaptive strategies](adaptive-learning.md#step-75--trainer-integration)
target direction-specific skills and defer generation until the answer commits.

ObserveWrite uses the same question generator and two chess.js FEN snapshots
on the shared preview board. The initial original position marks the moving
piece. After 850 ms the result marks both endpoints and unlocks the input.
The side label refers to the original position. No expected SAN is rendered
until submission. This before/after demonstration works for captures, en
passant, castling and promotions. Reduced motion removes the highlight fade.
Show original, Show result and Replay move are available after the first reveal.
Review uses the same demonstration for the selected answer.

The shared controller counts demonstrations toward session time. Individual
response timing starts in a layout effect when the input first becomes
available. Replay leaves the input enabled and the timer running. The timed
deadline always takes priority. Hidden or reloaded unanswered questions are
replaced and demonstrated afresh. Unsubmitted text is transient.

The dedicated keyboard defaults on. It requests inputMode none to suppress
the native keyboard while retaining physical keyboard input, cursor editing
and Enter. Turn the keypad off in setup for the system keyboard. Browsers
may ignore inputMode. Both entry methods limit input to 64 characters.
Whitespace-only submissions do nothing. The grader stores the original text
and applies evaluateSan. writingHint diagnoses likely mistakes after grading,
including UCI input, missing disambiguation and incorrect check suffixes.
Feedback, optional free-practice inspection and timed/fixed advancement use
the existing practice lifecycle. Category counts use the expected move.

Written answers have writing.direction set to observeWrite and a raw
writing.submittedSan. They omit played and execution. The validator
replays targetSan, checks the expected move metadata and recomputes correctness.
Recovery rejects a checkpoint if its direction conflicts with a pending or
committed row. Existing execution and legacy notation records remain valid.

### Generation measurements

The isolated Node 24 test measured 200 mixed draws with seed 612 on this
Windows workspace. Median time was 13.5 ms, p95 was 25.7 ms and maximum
time was 37.6 ms in that run. These measurements exclude initial module
loading and fixture replay, React rendering, storage and board input. Draws
run synchronously and can take longer on mobile hardware. No physical phone
benchmark was conducted.

## Reproduction

Run `npm test`. The generation test uses seed 6101 and 250 requests per
level in ascending order. It checks distinct IDs, immediate repeats, both
FENs, side to move, legal replay, SAN, UCI and classification. The initial
1,000-question run had zero failures, 643 procedural and 357 curated results,
553 White and 447 Black. Counts overlap.

| Category | Count | Category | Count |
| --- | ---: | --- | ---: |
| Quiet | 411 | Capture | 368 |
| Pawn capture | 192 | Check | 94 |
| Checkmate | 6 | Kingside castle | 46 |
| Queenside castle | 29 | En passant | 31 |
| Promotion | 231 | Underpromotion | 171 |
| File qualifier | 105 | Rank qualifier | 24 |
| Full-square qualifier | 34 | | |

For browser regression checks use the external playwright-core runner and
Chrome described in [coordinate training](coordinate-training.md). Run
`node --test tests/notation.browser.mjs` for execution and
`node --test tests/writing.browser.mjs` for writing against the production server.
TRAINER_PORT overrides port 3000. TRAINER_SHOTS optionally selects a
screenshot directory. The suite uses disposable contexts, fixed random
draws and the real UI. It never touches a user's existing Chrome profile.
