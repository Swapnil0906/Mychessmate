# MyChessMate

Build a personal, zero-cost, mobile-first chess training, analysis and tournament simulation PWA.

## Development workflow

Use Windows PowerShell, Node.js 24.16.0 and npm 11.13.0. VS Code and Codex Desktop share
`C:\Users\swapn\Development\mychessmate`. Work in the repository root. Preserve the
Git configuration for https://github.com/Swapnil0906/Mychessmate. Vercel Hobby is the deployment target.

Read PROJECT_STATUS.md and inspect Git status before starting. Confirm the approved
scope from the user's instructions. Use npm ci for a clean install from the lockfile
and npm run dev for local development. Check installed versions with npm ls --depth=0.
Run npm run lint, npx next typegen, npx tsc --noEmit and npm run build.
Review the changes, update PROJECT_STATUS.md with actual results and blockers,
then stop and wait for approval of the next step.

## Technology stack

- Next.js App Router in src, strict TypeScript, @/* imports and Tailwind CSS.
- chess.js for rules, legal moves, FEN and PGN. Use react-chessboard for interactive boards.
- Async adapters for localStorage and IndexedDB. Use a manifest and service worker for installation and offline support.
- Starting in Phase 2, run Stockfish WASM lite-single in a Web Worker.
- Supabase authentication and cloud sync are optional in Phase 4.

## Permanent engineering rules

1. Work strictly one approved step at a time.
2. Never implement future phases without explicit authorization.
3. Keep all core functionality client-side.
4. Avoid paid APIs and mandatory subscriptions.
5. Separate UI, chess logic, engine logic, Elo calculations and storage.
6. Use asynchronous storage interfaces that support future adapters.
7. Design for mobile touch interaction first.
8. Avoid unnecessary dependencies and overengineering.
9. Never expose secrets or credentials.
10. Never commit or push without explicit approval.
11. Deliver complete working implementations without placeholder logic.
12. Verify installed package versions before using version-specific APIs.
13. Run appropriate lint, TypeScript and production build checks after implementation.
14. Preserve working features and user changes.
15. Comply with third-party software licenses.
16. Explain completed work concisely and report actual test results.
17. Use deterministic adaptation with locally collected performance data. Never train ML models or download training datasets.
18. Never assume browser speech recognition works offline.

## Approved design rules

- Keep the interface calm, minimal and board-focused. Use local fonts, consistent
  spacing, clear typography and restrained motion that respects reduced-motion settings.
  Avoid excessive cards, gradients, shadows, glass effects and decoration.
- Prefer accessible native controls, clear keyboard focus and comfortable touch
  targets. Respect safe areas and prevent horizontal overflow. Use a compact mobile
  header with Home, Train, Play and More below. Use a sidebar and bounded content
  on desktop. Allow future active sessions to hide navigation.
- Keep approved palettes in src/lib/themes.ts. Use semantic CSS variables and check
  contrast in all six themes, Light and Dark. System follows OS changes. Default to
  Forest Dark with a matching board. Preserve independent board choices, soft light
  backgrounds and pure #FFFFFF and #000000 Monochrome squares in both modes.
- Render licensed local SVG pieces with solid fills and contrasting details.
  Never use Unicode, emoji, outlined font glyphs or color inversion for pieces.
  Check all twelve variants on both pure black and pure white and retain attribution.
- Clearly label upcoming features. Never fabricate ratings, statistics or achievements.
  Only expose functional settings. Keep local appearance storage behind the async
  adapter with a validated pre-paint read.

## Product roadmap

### Phase 1 — Foundation and training

Build a responsive mobile-first shell, coordinate recognition and algebraic notation
execution trainers with White and Black orientations. Adapt spaced repetition to
accuracy, response time and square, rank and file weaknesses. Persist local training
statistics and support installation and offline use.

### Phase 2 — Engine and rating

Use Stockfish with controlled depth and MultiPV selection to simulate 600–1200 Elo
opponents at Beginner, Good, Great and Greatest tiers. Start a five-game adaptive
placement series at 1000 Elo with K = 40. Treat ratings as provisional internal
estimates, never official chess ratings. Track ongoing Elo, games and PGNs.
Provide post-game analysis, blunder detection and defensive recommendations.

### Phase 3 — Tournament simulator

Support eight-player knockouts, leagues, Swiss tournaments and best-of-6 and
best-of-14 championships. Give AI personas names, avatars, ratings, opening
repertoires and playstyles. Track tournament progression and a trophy cabinet.

### Phase 4 — Personal chess academy

Create JSON-driven interactive playable lessons and a rating-adaptive curriculum
covering rules, openings, tactics, defense and endgames. Match browser speech
recognition to legal moves for voice input. Offer optional Supabase authentication and cloud synchronization.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
