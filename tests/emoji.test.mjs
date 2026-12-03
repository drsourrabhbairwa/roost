import test from "node:test";
import assert from "node:assert/strict";
import { CATS, isEmojiOnly, RECENT_MAX } from "../js/ui/emoji.js";

const seg = new Intl.Segmenter("en", { granularity: "grapheme" });
const graphemes = (s) => [...seg.segment(s)].length;

test("every category has emoji, and each entry is exactly one emoji", () => {
  assert.ok(CATS.length >= 5);
  for (const c of CATS) {
    assert.ok(c.items.length >= 24, `${c.id} is too small`);
    for (const e of c.items) {
      assert.equal(graphemes(e), 1, `${c.id}: "${e}" is not a single emoji`);
      assert.match(e, /^\p{Extended_Pictographic}/u, `${c.id}: "${e}" is not an emoji`);
    }
  }
});

test("no emoji is repeated within a category or across categories", () => {
  const all = CATS.flatMap((c) => c.items);
  assert.equal(new Set(all).size, all.length);
});

test("one to three emoji read as emoji-only", () => {
  for (const t of ["😂", "❤️", "👍🏽", "😂😂", "😂 😂 😂", " 🔥 "]) assert.ok(isEmojiOnly(t), t);
});

test("anything with words, digits or more than three emoji stays normal text", () => {
  for (const t of ["", "hi 😂", "😂 ok", "123", "😂😂😂😂", "ok", "\u2764 text"]) assert.ok(!isEmojiOnly(t), JSON.stringify(t));
});

test("recent list is capped", () => assert.equal(RECENT_MAX, 16));
