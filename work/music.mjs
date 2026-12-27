import test from "node:test";
import assert from "node:assert/strict";
import { sessions, arrange, voices } from "../app/sessions.mjs";

test("24 independent charts compile into bounded deterministic note programs", () => {
  assert.equal(sessions.length, 24);
  for (const field of [0, 4, 5])
    assert.equal(new Set(sessions.map((s) => s[field])).size, 24);
  const numberOfVoices = Object.keys(voices).length;
  let duration = 0;
  sessions.forEach(([title, bpm, style, solo, harmony, melody], id) => {
    assert.equal(harmony.split(" ").length, 16, title);
    assert.equal(melody.split(" ").length, 8, title);
    assert.ok(voices[solo] > 0 && voices[solo] < 5, title);
    for (const phrase of melody.split(" ")) {
      assert.match(phrase, /^[0-9.\-]+$/);
      assert.equal(phrase.length, style === "waltz" ? 6 : 8, title);
    }
    const program = arrange(id);
    assert.deepEqual(program, arrange(id));
    const parts = new Set();
    assert.ok(program.ticks < 65536 && program.ticks > 0);
    let prev = -1;
    for (const e of program.events) {
      const [tick, instrument, key, gate, velocity] = e;
      assert.ok(e.every(Number.isInteger), title);
      assert.ok(tick >= prev && tick >= 0 && tick < program.ticks, title);
      assert.ok(instrument >= 0 && instrument < numberOfVoices, title);
      assert.ok(
        key > 18 &&
          key < 102 &&
          gate > 0 &&
          gate <= 255 &&
          velocity > 0 &&
          velocity <= 127,
        title,
      );
      parts.add(instrument);
      prev = tick;
    }
    assert.ok(
      parts.has(voices.bass) &&
        parts.has(voices[solo]) &&
        parts.has(voices.brush),
      title,
    );
    duration += (program.ticks * 60) / (96 * bpm);
  });
  assert.ok(duration > 3600);
});
