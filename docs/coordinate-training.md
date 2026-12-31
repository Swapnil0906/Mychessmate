# Coordinate Recognition

Open /train and choose Coordinate Recognition. /train/coordinates hosts setup,
practice, recovery and the current session's results. Only the active exercise
hides navigation. The trainer uses ChessBoard in select mode with position={null},
the existing board palette variables and optional edge coordinates.

## Configuration and questions

The versioned coordinatePreferences adapter saves format, time limit, question
count, orientation and labels in localStorage independently of appearance.
Defaults are Free Practice, White and labels off. Timed presets are 30, 60 and
120 seconds. Fixed presets are 10, 25 and 50 answers. Optional customTime and
customCount flags distinguish custom values even if they equal a preset. Older
preferences without flags still load. Text fields use numeric mobile keyboards
and accept only decimal digits. Each time component must be a whole number.
Minutes and seconds are limited to 0–59. Total duration is 10–14,400 seconds
and fixed counts range from 1 to 1,000. Invalid edits disable Start training and
leave the last valid settings in storage. Durations use MM:SS below one hour
and HH:MM:SS otherwise. Free practice has no time or question limit.

nextQuestion in src/lib/training/coordinate.ts takes an immutable pool, orientation
and injected random source returning values in [0, 1). Each Fisher–Yates shuffle
covers 64 squares. At a boundary, a matching first target swaps with a random
other square. A discarded prompt also consumes a draw. Mixed practice chooses
the first side of each pair randomly and balances the next accepted answer.
Only accepted answers change the orientation balance. This generator can be
replaced independently of the board and persistence. This is Standard mode.
The optional [adaptive strategies](adaptive-learning.md#step-75--trainer-integration)
select square/view skills and retain a three-square cooldown.

## Session lifecycle

- Setup creates a unique session and a recovery checkpoint before practice.
  The session controller is separate from React. Step 6.2 shares the original
  lifecycle in practiceRun.ts, practiceStorage.ts and usePracticeTraining.
  The hook observes transitions and owns timer and visibility listener cleanup.
  CoordinateRun still binds coordinate questions, grading and results to the
  original coordinate keys. Only notation opts into preparation and inspection.
- Active questions start timing in a layout effect when the board can accept
  input. Re-rendering does not restart the timer. The first selection synchronously
  locks the question. Stale callbacks cannot answer a different question.
- Feedback uses the central feedbackMs values of 400 ms for correct and 850 ms
  for incorrect answers. The 135 ms opacity transitions fit inside the feedback
  window and respect reduced motion. Text and highlights identify the outcome. The next
  question waits for the write and feedback to finish. Feedback counts against
  the timed challenge budget, never against the next answer's response time.
- Individual answers use performance.now(). Timed challenges use one absolute
  deadline in epoch milliseconds, calculated from the original session start
  plus the configured seconds. Timer callbacks only refresh the display and
  reconcile state. Visibility, page restoration, window focus, reload and each
  answer check wall time against the same deadline. At or after expiry, no new
  answers count. An accepted write finishes before the session closes. The
  recorded completion time is the deadline even after delayed JavaScript execution.
  Fixed sessions stop timing on the last accepted answer.
- Hiding the page invalidates the current prompt. Free and fixed practice pause.
  A timed deadline continues through feedback, saving, confirmation, background
  time and refresh. Returning before expiry draws a fresh question with a new
  response timer. No missed attempt is inferred. Wall time is suitable for
  personal practice but is not tamper-proof against manual system clock changes.
- Completing waits for pending writes. Ending Free Practice completes it.
  Ending a challenge early abandons it while retaining all accepted attempts.
  The final report uses the existing pure statistics reducer on this session's
  stored attempts only. With at least two misses, show up to three most missed
  targets across both orientations. Empty accuracy and correct-only speed are
  displayed as a dash.
- End session shows results. The Train link requests navigation via a native
  modal dialog. Continue training or Escape cancels navigation. End and leave
  waits for accepted answers and finalization before routing. In-app links are
  intercepted only for same-tab navigation. Browser history traversal and page
  lifecycle cleanup do not imply abandonment. An interrupted active run remains
  recoverable. Completed results are cleared when the cached route deactivates.
  Train again allocates a new ID. Change configuration restores setup. Neither
  action deletes previous sessions or answers.

## Storage and recovery

IndexedDB remains authoritative for answers and session counts. A coordinate
session may use mixed as its orientation. Each answer always has a concrete
white or black orientation. The schema and indexes are unchanged.

The coordinateRecovery adapter keeps one bounded localStorage checkpoint per
open session, including configuration, pool, elapsed time, deadline and any pending
answer. It writes the pending ID before the IndexedDB transaction. A failure
pauses practice. Retry reuses the original ID and checks the full stored answer
on a duplicate ID. A failure after a successful write cannot inflate totals.

The tab's sessionStorage remembers the active ID across refresh. Setup resolves
that ID against active IndexedDB sessions and automatically restores a valid
checkpoint. For an older timed checkpoint, derive the deadline from the original
IndexedDB startedAt. An inconsistent deadline or conflicting attempt is rejected
without clearing the data. Committed attempts rebuild the counts and mixed
orientation balance. Only an uncommitted pending ID is replayed. An expired
session goes directly to completion. Other open sessions remain available for
explicit recovery. A missing checkpoint permits explicit abandonment only.
Closing clears the tab pointer and checkpoint. Use one tab per session. A hard
process kill can lose uncheckpointed free or fixed time. If localStorage fails, keep
the page open to retry the in-memory pending answer. Browser data can be cleared
and is not a permanent backup.

Run `npm test` for the generator, lifecycle and isolated storage tests. The
optional browser suite uses Chrome and an externally provided playwright-core
(tested with 1.66.1), separate from app dependencies. With a production server
running on localhost and the package on Node's lookup path, run
`node --test tests/coordinate.browser.mjs`. Set TRAINER_PORT for a port other
than 3000. It uses disposable desktop and touch contexts. If switching tabs
leaves the page visible in headless Chrome, the test freezes the training page
for 15 seconds via the Chrome DevTools Protocol.
