import test from "node:test";
import assert from "node:assert/strict";
import {
  materialYard,
  materialShader,
  qualifyYard,
} from "../src/scenes/material-yard.js";
import { captureMaterialYard } from "../src/scenes.js";
test("same bounded car and bonded support geometry at all incident speeds", () => {
  const a = materialYard(1.5);
  for (const speed of [6, 12]) {
    const b = materialYard(speed);
    assert.deepEqual(b.parts, a.parts);
    assert.deepEqual(b.edges, a.edges);
    assert.equal(b.cabin.capsules.length, 14);
    assert.ok(b.parts.every((p) => p.m > 0 && p.r <= 0.5));
    assert.ok(b.edges.every((e) => e.limit > 0 && Number.isFinite(e.limit)));
    assert.ok(b.edges.some((e) => e.kind === "mount"));
    assert.ok(b.edges.some((e) => e.kind === "mortar"));
    assert.ok(b.edges.some((e) => e.kind === "steel"));
    assert.ok(
      b.parts.every(
        (p, i) =>
          b.edges.some((e) => e.a === i || e.b === i) || p.kind === "child",
      ),
    );
    assert.match(materialShader(b), /clippedPair/);
  }
  assert.throws(() => materialYard(Infinity));
});
test("missing wall contact, infinite strength and absent backend fail closed", async () => {
  assert.throws(() => qualifyYard({ speed: 12, hits: 0 }), /contact/);
  assert.throws(
    () => qualifyYard({ speed: 12, hits: 1, broken: 0 }),
    /fracture/,
  );
  await assert.rejects(captureMaterialYard(), /WebGPU/);
});
import {
  inspectYard,
  freeBlocks,
  yardInput,
} from "../src/scenes/material-yard.js";
import {
  verifyYardOpening,
  compareMaterialYard,
  verifyYardRamp,
} from "../src/scenes.js";
test("initial mass, wheel energy, no-penetration pose and missing reaction controls", () => {
  const m = materialYard();
  const { state, links } = yardInput(m);
  const f = new Float32Array(state.length + links.length + 32);
  f.set(state);
  f.set(links, state.length);
  const w = new Uint32Array(f.buffer, f.byteLength - 128, 32);
  const { pose, row } = inspectYard(m, 0, f, w);
  assert.ok(Math.abs(row.energy - 1) < 0.000001);
  assert.ok(Math.abs(row.mass - 15241.6) < 0.001);
  assert.equal(row.escape, 0);
  assert.equal(row.violation, 0);
  assert.equal(row.free, 0);
  assert.equal(pose.split, false);
  const same = { poses: Array(121).fill(pose), model: m };
  assert.throws(() => verifyYardOpening(same), /opening/);
  const changed = structuredClone(pose);
  changed.xyz[(m.wall + 4) * 3] = 1.25;
  same.poses[120] = changed;
  assert.equal(verifyYardOpening(same).occupiedBefore, m.wall + 4);
  f[0] = NaN;
  assert.throws(() => inspectYard(m, 0, f, w), /finite/);
});
test("disconnected wall needs actual loss of all foundation paths", () => {
  const m = materialYard(),
    mounts = m.edges.flatMap((e, i) => (e.kind === "mount" ? [i] : []));
  assert.equal(freeBlocks(m, mounts.slice(1), new Set()), 0);
  assert.equal(freeBlocks(m, mounts, new Set()), 77);
  assert.equal(
    freeBlocks(
      m,
      [],
      new Set(Array.from({ length: 126 }, (_, i) => m.deck + i)),
    ),
    77,
  );
});
test("differential proof compares transient poses and final state", () => {
  const a = { summary: { speed: 12 }, poses: [1], rows: [1], digest: "a" };
  assert.equal(compareMaterialYard(a, structuredClone(a)), true);
  assert.throws(
    () => compareMaterialYard(a, { ...a, poses: [2] }),
    /Transient/,
  );
  assert.throws(() => compareMaterialYard(a, { ...a, digest: "b" }), /final/);
  assert.throws(() => verifyYardRamp([a]), /three/);
});
test("all modes retain the same bonded chassis and deck groups", () => {
  const m = materialYard();
  const s = materialShader(m, true);
  assert.match(s, /j=i\+1u;j<N/);
  assert.match(s, /impulse-=friction/);
  assert.match(s, /impulse-=slip/);
  assert.match(s, /atomicExchange/);
  assert.doesNotMatch(s, /u\.wall|platen/);
  for (const part of m.parts.slice(m.deck, m.wall))
    assert.equal(part.kind, "deck");
  const { state } = yardInput(m);
  const { first, parent } = m.cabin;
  assert.ok(Math.abs(8 * m.parts[first].m - state[parent * 20 + 3]) < 1e-6);
  assert.equal(state[first * 20 + 3], 0);
  for (const i of m.cabin.wheels)
    assert.ok(
      Math.abs(state[i * 20 + 4] + state[i * 20 + 18] * state[i * 20 + 7]) <
        1e-5,
    );
});
import { auditYardRows } from "../src/scenes/material-yard.js";
test("reject gained energy, lost mass, spurious escape and pinned wheel regression", () => {
  const model = materialYard();
  const row = {
    energy: 1,
    mass: 15241.6,
    momentum: 0,
    escape: 0,
    violation: 0,
    peak: [0, 0, 0, 0, 0, 0],
  };
  auditYardRows(model, [row]);
  for (const delta of [
    { energy: 1.1 },
    { mass: 15240 },
    { momentum: 0.1 },
    { escape: 0.01 },
    { violation: 0.01 },
    { peak: [0.398, 0, 0, 0, 0, 0] },
    { energy: NaN },
  ]) {
    assert.throws(() => auditYardRows(model, [{ ...row, ...delta }]));
  }
  assert.throws(
    () => qualifyYard({ speed: 1.5, hits: 1, broken: 1 }),
    /Gentle/,
  );
  assert.throws(
    () => qualifyYard({ speed: 12, hits: 1, broken: 1 }),
    /Incomplete/,
  );
});
test("no initial inter-panel overlap or artificial launch energy", () => {
  const { parts, cabin } = materialYard();
  for (let i = 210; i < cabin.first; i++)
    for (let j = 0; j < i; j++) {
      const d = Math.hypot(...parts[i].p.map((v, k) => v - parts[j].p[k]));
      assert.ok(
        d >= parts[i].r + parts[j].r,
        "overlapping bumper pair " + i + "/" + j,
      );
    }
});
test("fragment correction preserves centre of mass and keeps the 40mm rejection", () => {
  const m = materialYard(),
    shader = materialShader(m);
  const a = m.parts[m.cabin.first].m,
    b = m.parts[m.wall + 1].m;
  const q =
    Math.round((1048576 * 0.38 * (0.048154 - 0.002)) / (1 / a + 1 / b)) /
    1048576;
  const da = -q / a,
    db = q / b;
  assert.ok(Math.abs(a * da + b * db) < 1e-12);
  assert.ok(0.048154 - (db - da) < 0.04);
  assert.match(shader, /separate\(i,-correction\);separate\(j,correction\)/);
  const row = {
    energy: 1,
    mass: 15241.6,
    momentum: 0,
    escape: 0,
    violation: 0,
    peak: [0, 0, 0.048154, 0, 0, 0],
  };
  assert.throws(() => auditYardRows(m, [row]), /Contact/);
});
