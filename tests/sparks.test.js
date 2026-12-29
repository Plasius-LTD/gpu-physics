import test from "node:test";
import assert from "node:assert/strict";
import { sparkEvents, sparkBatch } from "../src/scenes/sparks.js";
const pair = {
  step: 33,
  a: 1,
  b: 1001,
  first: {
    position: [1, 2, 3],
    normal: [0, 1, 0],
    rate: -1,
    impulse: 5,
    depth: 0.01,
  },
};
const fixture = (pairs) => ({
  audit: { world: { pairs } },
  frames: [{}, {}, {}],
});
test("silent, separating, zero impulse and invalid witnesses cannot emit", () => {
  assert.deepEqual(sparkEvents(fixture([])), []);
  for (const p of [
    { depth: 0 },
    { rate: 1 },
    { impulse: 0 },
    { position: [1, NaN, 0] },
    { normal: [0, 0, 0] },
  ])
    assert.deepEqual(
      sparkEvents(fixture([{ ...pair, first: { ...pair.first, ...p } }])),
      [],
    );
});
test("substep bins, real contact and wraparound", () => {
  const events = sparkEvents(fixture([pair]));
  assert.equal(events[0].frame, 2);
  assert.deepEqual(events[0].position, [1, 2, 3]);
  const a = sparkBatch(events, 7, 5, 2);
  assert.equal(a.count, 7);
  assert.equal(a.next, 5);
  assert.equal(a.data[0], 5);
  assert.equal(sparkBatch([], 7, 5, 3).count, 0);
});
