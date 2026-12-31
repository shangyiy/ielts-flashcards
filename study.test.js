import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { Study } from "./study.js";

const cards = JSON.parse(readFileSync(new URL("./cards.json", import.meta.url), "utf8"));

test("100 sets of 30 distinct words have pronunciation, Mandarin and a real use of the word", () => {
  assert.equal(cards.length, 3000);
  assert.equal(new Set(cards.map(c => c.word.toLowerCase())).size, 3000);
  for (const card of cards) {
    assert.match(card.word, /^[a-z]+(-[a-z]+)*$/i);
    assert.match(card.ipa, /^\/.+\/$/, card.word);
    assert.ok(card.pos, card.word);
    for (const field of ["meaning", "translation"]) {
      assert.match(card[field], /\p{Script=Han}/u, card.word);
    }
    assert.match(card.example, new RegExp(`\\b${card.word}\\b`, "i"), card.word);
    assert.ok(card.example.split(" ").length >= 4, card.word);
  }
});

test("reading and listening frequency descends within and across sets", () => {
  let previous = 120;
  for (const { sections, word } of cards) {
    assert.ok(Number.isInteger(sections) && sections >= 0 && sections <= previous, word);
    previous = sections;
  }
  assert.ok(cards[0].sections > cards.at(-1).sections);
});

test("a word added after the original deck stays unrated during migration", () => {
  const migrated = Study.fromOriginalOrder(new Study().snapshot(), [{ id: 3000 }]);
  assert.equal(migrated.snapshot().sets[0].grades[0], null);
});

test("the deck contains only the Traditional Chinese fields", () => {
  for (const card of cards) {
    assert.ok(!("simple" in card || "cn" in card), card.word);
  }
  assert.equal(cards.find(c => c.word === "complex").meaning, "複雜的");
});

test("reordering moves old ratings with the words, not their positions", () => {
  const old = new Study();
  old.grade("again"); // complex
  old.grade("known"); // accurate
  const migrated = Study.fromOriginalOrder(old.snapshot(), cards);
  const grades = migrated.snapshot().sets.flatMap(row => row.grades);
  assert.equal(grades[cards.findIndex(c => c.word === "complex")], "again");
  assert.equal(grades[cards.findIndex(c => c.word === "accurate")], "known");
  assert.equal(grades.filter(Boolean).length, 2);
  assert.equal(migrated.current.card, 0);
});

test("a fully rated set remains on its summary after migration", () => {
  const migrated = Study.fromOriginalOrder(finishSet().snapshot(),
    cards.map((_, id) => ({ id })));
  assert.deepEqual(migrated.current, { set: 0, card: null, fresh: 0, learning: 2, known: 28 });
});

test("the last set holds cards 2970–2999 and navigation stays inside it", () => {
  const study = new Study();
  study.select(99);
  assert.equal(study.current.card, 2970);
  study.move(-1);
  assert.equal(study.current.card, 2999);
  study.move(1);
  assert.deepEqual(study.current, { set: 99, card: 2970, fresh: 30, learning: 0, known: 0 });
});

test("rating finds the next unseen card, including one skipped at the start", () => {
  const study = new Study();
  study.move(1);
  for (let i = 1; i < 30; i++) study.grade("known");
  assert.deepEqual(study.current, { set: 0, card: 0, fresh: 1, learning: 0, known: 29 });
});

test("changing a rating replaces it and skips the already rated neighbour", () => {
  const study = new Study();
  study.grade("again");
  study.grade("known");
  study.move(-1);
  study.move(-1);
  study.grade("known");
  assert.deepEqual(study.current, { set: 0, card: 2, fresh: 28, learning: 0, known: 2 });
});

function finishSet() {
  const study = new Study();
  for (let i = 0; i < 30; i++) study.grade(i === 3 || i === 25 ? "again" : "known");
  return study;
}

test("a review pass visits only missed cards once and retains misses for the next pass", () => {
  const study = finishSet();
  assert.deepEqual(study.current, { set: 0, card: null, fresh: 0, learning: 2, known: 28 });
  study.review();
  assert.equal(study.current.card, 3);
  study.grade("again");
  assert.equal(study.current.card, 25);
  study.grade("known");
  assert.equal(study.current.card, null);
  study.review();
  assert.equal(study.current.card, 3);
  study.grade("known");
  assert.deepEqual(study.current, { set: 0, card: null, fresh: 0, learning: 0, known: 30 });
});

test("reload resumes the selected card and switching back preserves another set's results", () => {
  const study = finishSet();
  study.select(1);
  study.grade("again");
  const restored = new Study(JSON.parse(JSON.stringify(study.snapshot())));
  assert.deepEqual(restored.current, { set: 1, card: 31, fresh: 29, learning: 1, known: 0 });
  restored.select(0);
  assert.equal(restored.current.card, null);
  assert.equal(restored.current.known, 28);
});

test("starting over clears only the selected set", () => {
  const study = finishSet();
  study.select(1);
  study.grade("known");
  study.restart();
  assert.equal(study.current.fresh, 30);
  assert.equal(study.current.card, 30);
  assert.equal(study.stats(0).known, 28);
});

test("invalid saved positions cannot open a card outside the deck", () => {
  assert.throws(() => new Study({ set: 100, sets: [] }), RangeError);
});

test("invalid saved grades cannot count as learned", () => {
  const saved = new Study().snapshot();
  saved.sets[0].grades[0] = "bogus";
  assert.throws(() => new Study(saved), RangeError);
});
