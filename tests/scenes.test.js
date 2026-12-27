import test from "node:test";
import assert from "node:assert/strict";
import { STEP, openPhysicsScene, verifyPhysicsScenes } from "../src/scenes.js";
import { audit, seededBalls, ChamberGPU } from "../src/scenes/chamber.js";

test("fixed step and repeatable chamber with unique non-overlapping balls", () => {
  assert.equal(STEP, 1 / 120);
  const balls = seededBalls();
  assert.equal(balls.length, 200);
  assert.deepEqual(balls, seededBalls(47019));
  assert.notDeepEqual(balls, seededBalls(0));
  assert.equal(new Set(balls.map((b) => b.id)).size, 200);
  assert.equal(audit(balls).maxOverlap, 0);
  assert.equal(audit(balls).finite, true);
  balls[0].v[0] = Infinity;
  assert.equal(audit(balls).finite, false);
  assert.throws(() => new ChamberGPU({}, []), /200/);
  assert.throws(() => new ChamberGPU({}, balls.concat(balls)), /200/);
});
test("invalid scene and option boundaries fail before device allocation", async () => {
  for (const [id, o] of [
    ["invalid", {}],
    ["crash", { speed: NaN }],
    ["crash", { belt: 1 }],
    ["crash", { materialScale: 0 }],
    ["crash", { mountScale: Infinity }],
    ["closed", { seed: -1 }],
    ["open", { seed: 2 ** 32 }],
    ["no-contacts", { seed: 1.2 }],
  ]) {
    await assert.rejects(openPhysicsScene(id, o), RangeError);
  }
});
test("no silent fallback without WebGPU", async (t) => {
  const before = Object.getOwnPropertyDescriptor(navigator, "gpu");
  Object.defineProperty(navigator, "gpu", {
    value: undefined,
    configurable: true,
  });
  t.after(() => {
    if (before) Object.defineProperty(navigator, "gpu", before);
    else delete navigator.gpu;
  });
  for (const id of ["closed", "open", "no-contacts", "crash"])
    await assert.rejects(openPhysicsScene(id), /WebGPU/);
  await assert.rejects(verifyPhysicsScenes(), /WebGPU/);
  Object.defineProperty(navigator, "gpu", {
    value: { requestAdapter: async () => null },
    configurable: true,
  });
  await assert.rejects(openPhysicsScene("closed"), /adapter/);
});
