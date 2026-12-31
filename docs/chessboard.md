# Shared chessboard

Import `ChessBoard` and `ChessBoardProps` from `@/components/board/ChessBoard`
in a client component. The board fills its container's width and reserves a square
before hydration. Give the container a maximum width where appropriate.

## Position and callbacks

- Omit `position` for the standard start. Pass a six-field FEN, a parent-owned
  chess.js `Chess` instance, or `null` for a piece-free diagram. Invalid FEN
  renders an alert. The empty diagram cannot accept moves.
- The parent supplies the position on each render. The board reads chess.js legal
  moves and never applies one to the supplied instance. A FEN alone cannot convey
  earlier repetitions. Supply a Chess instance with its history to detect threefold
  repetition. Trigger a React render after changing a parent-owned instance.
- `mode="preview"` renders an image with no interactive squares. Use `label` for
  an accessible description of the diagram.
- `mode="select"` requires `onSquareSelect(square)`. The callback receives a
  chess.js Square regardless of orientation or occupancy. The parent supplies
  optional `highlights`, a partial map of squares to selected, correct or incorrect.
- `mode="move"` requires `onMoveAttempt(result)`. Select a friendly piece and
  a destination or drag it. Tapping a second friendly piece changes selection.
  Tapping the same piece cancels selection. An optional `onSquareSelect` observes
  square activations and drops independently of move acceptance.
- A completed attempt carries `from`, `to`, optional `promotion` and a discriminant
  `legal`. Only legal results include `san`, `uci` and the resulting FEN `after`.
  Promotion waits for q, r, b or n. Cancelling emits no move. Off-board drops and
  pointer cancellations also emit no move. Set `disabled` while the parent handles
  asynchronous work. Checkmate, stalemate and chess.js draws lock move input.

```tsx
<ChessBoard mode="move" position={fen} onMoveAttempt={move => {
  if (move.legal) setFen(move.after);
}} />
```

## Display and input

`orientation` defaults to white. `coordinates` defaults off and `indicators`
defaults on. Pass `lastMove={{ from, to }}` for historical highlighting. The
board highlights check from the current position by default. Use
`showCheck={false}` to suppress the visual and accessible check hint for
notation questions. Legal move rules remain unchanged. Position, orientation, mode
and interaction lock changes clear transient selection, drag and promotion state.
Parent-supplied marks persist until the parent changes them.

Tab enters the board at one square. Arrow keys move focus in screen directions.
Enter and Space activate a square. Escape clears the selected piece or dismisses
promotion. Only draggable pieces suppress native touch panning. The board uses
react-chessboard's generateBoard and defaultPieces with native buttons and pointer
capture. The app palette and independent board palette come from the existing CSS
variables. See public/credits.txt for the SVG and library notices.

## Development checks

Run `npm test` for board and storage tests. With `npm run dev`, open
`/dev/board` directly. Its presets, FEN transitions, palette overrides and SAN
history live in component memory. Palette overrides do not change Settings.
The lab uses FEN snapshots, so its history list does not track repetition counts.
Production requests to the lab return 404.
