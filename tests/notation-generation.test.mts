import assert from "node:assert/strict";
import test from "node:test";
import { Chess, validateFen } from "chess.js";
import { createNotationGenerator, questionKey } from "../src/lib/training/notation/generator.ts";
import { categories, classifyMove, levels } from "../src/lib/training/notation/moves.ts";

function seed(state: number) {
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}

test("1,000 seeded questions round-trip through chess.js across all four levels", () => {
  const next = createNotationGenerator({ namespace: "batch", random: seed(6101) });
  const counts = Object.fromEntries(categories.map(tag => [tag, 0]));
  const sources = { procedural: 0, curated: 0 };
  const sides = { w: 0, b: 0 };
  const ids = new Set<string>();
  let previous = "";
  let failures = 0;
  for (const difficulty of levels) {
    for (let i = 0; i < 250; i++) {
      const question = next({ difficulty });
      if (!question) {
        failures++;
        continue;
      }
      const { source, id, ...move } = question;
      assert.equal(move.difficulty, difficulty);
      assert.notEqual(questionKey(move), previous);
      previous = questionKey(move);
      ids.add(id);
      assert.ok(validateFen(move.fenBefore).ok && validateFen(move.fenAfter).ok);
      const game = new Chess(move.fenBefore);
      assert.equal(game.isGameOver(), false);
      assert.equal(game.turn(), move.sideToMove);
      const replay = game.move({ from: move.from, to: move.to, promotion: move.promotion });
      assert.equal(replay.san, move.san);
      assert.equal(move.uci, move.from + move.to + (move.promotion ?? ""));
      assert.equal(game.fen(), move.fenAfter);
      assert.deepEqual(classifyMove(replay), move);
      sources[source]++;
      sides[move.sideToMove]++;
      for (const tag of move.categories) counts[tag]++;
    }
  }
  console.log(JSON.stringify({ failures, sources, sides, counts }));
  assert.equal(failures, 0);
  assert.equal(ids.size, 1000);
  for (const count of [...Object.values(counts), ...Object.values(sides), ...Object.values(sources)]) {
    assert.ok(count > 0);
  }
});

test("mixed generation is reproducible and covers every difficulty", () => {
  function sample() {
    const next = createNotationGenerator({ namespace: "sample", random: seed(2026) });
    return Array.from({ length: 24 }, () => next({ difficulty: "mixed" }));
  }
  const sequence = sample();
  assert.deepEqual(sequence, sample());
  assert.deepEqual(new Set(sequence.map(q => q?.difficulty)), new Set(levels));
});

test("every category has curated alternatives even with constant randomness", () => {
  const next = createNotationGenerator({ namespace: "fallback", random: () => 0, maxAttempts: 0 });
  for (const category of categories) {
    const first = next({ category });
    const second = next({ category });
    assert.ok(first && second);
    assert.equal(first.source, "curated");
    assert.ok(first.categories.includes(category) && second.categories.includes(category));
    assert.notEqual(questionKey(first), questionKey(second));
  }
});

test("procedural budget stops exactly and never silently changes filters", () => {
  let draws = 0;
  const next = createNotationGenerator({
    namespace: "bounded", random: () => { draws++; return 0; }, maxAttempts: 2, maxPlies: 1,
  });
  assert.equal(next({ category: "squareDisambiguation" })?.source, "curated");
  assert.equal(draws, 7); // two starts, lengths and moves plus one fallback choice
  assert.equal(next({ difficulty: "beginner", category: "capture" }), null);
  assert.throws(() => createNotationGenerator({ namespace: "bad", maxAttempts: Infinity }), RangeError);
  assert.throws(() => createNotationGenerator({ namespace: "bad", maxPlies: 33 }), RangeError);
  assert.throws(() => createNotationGenerator({ namespace: "bad", random: () => 1 })(), RangeError);
});
