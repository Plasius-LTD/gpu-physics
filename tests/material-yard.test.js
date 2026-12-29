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
test("AE overload adds one witness beneath a loaded tile without changing deck strength", async () => {
  const { yardInput } = await import("../src/scenes/material-yard.js");
  const a = materialYard(1.5),
    b = materialYard(1.5, true);
  assert.deepEqual(b.edges, a.edges);
  assert.equal(b.parts.length, a.parts.length + 1);
  assert.equal(yardInput(b).state[(b.wall - 1) * 20 + 5], -26);
  assert.ok(
    materialShader(b, false, "normal", true).includes("firstTrailingBit"),
  );
  assert.ok(materialShader(b, true, "normal", true).includes("for(var j=i+1u"));
});
test("deck proof rejects a stationary witness, missed contact or a surviving seam", async () => {
  const { verifyDeckOverload } = await import("../src/scenes.js");
  const model = materialYard(1.5, true),
    i = model.wall - 1;
  const summary = {
    hits: 1,
    tileY: -5,
    tileReleased: true,
    tileHits: 1,
    witnessVy: -30,
  };
  const poses = [
    {
      xyz: [0, -6, 0],
      failed: model.edges.flatMap((e, j) =>
        e.a === i || e.b === i ? [j] : [],
      ),
    },
  ];
  assert.equal(verifyDeckOverload({ model, summary, poses }).tile, i);
  for (const change of [
    { tileReleased: false },
    { witnessVy: -19.62 },
    { tileHits: 0 },
    { tileY: 0 },
  ])
    assert.throws(() =>
      verifyDeckOverload({ model, summary: { ...summary, ...change }, poses }),
    );
  poses[0].failed.pop();
  assert.throws(() => verifyDeckOverload({ model, summary, poses }));
});
test("bonded courses, independently moving mortar and volume-preserving rubble", () => {
  const model = materialYard(6, false, true);
  assert.equal(model.bricks.length, 60);
  const b = model.parts[model.bricks[0]],
    r = model.parts[model.rubble];
  assert.equal(r.m * 8, b.m);
  assert.equal(r.r ** 3 * 8, b.r ** 3);
  assert.ok(
    model.edges.some(
      (e) =>
        e.kind === "mortar" &&
        Math.abs(e.d[1]) > 0.3 &&
        Math.abs(e.d[2]) > 0.15,
    ),
  );
  const code = materialShader(model);
  assert.match(code, /slipDamage/);
  assert.match(code, /impactPressure/);
});
test("masonry admission rejects inconsistent local shatter history and lost rubble", async () => {
  const { verifyMasonry } = await import("../src/scenes.js");
  const model = materialYard(12, false, true);
  const summary = {
    speed: 12,
    shattered: [model.bricks[0]],
    shatterCount: 1,
    rubbleHits: 4,
    rubbleCar: 1,
    pressures: model.bricks.map((_, i) => (i === 0 ? 420000 : 0)),
  };
  assert.equal(verifyMasonry({ model, summary }), true);
  for (const change of [
    { speed: 6 },
    { rubbleCar: 0 },
    { shatterCount: 0 },
    { pressures: model.bricks.map(() => 0) },
  ])
    assert.throws(() =>
      verifyMasonry({ model, summary: { ...summary, ...change } }),
    );
});
test("subdivision input keeps all rubble dormant and every child on the parent's centre of mass", () => {
  const m = materialYard(12, false, true),
    { state } = yardInput(m);
  m.bricks.forEach((id, i) => {
    const b = m.parts[id],
      mom = [0, 0, 0];
    let mass = 0;
    for (let j = 0; j < 8; j++) {
      const index = m.rubble + 8 * i + j;
      assert.equal(state[index * 20 + 3], 0);
      assert.equal(state[id * 20 + 11], m.rubble + 8 * i);
      const c = m.parts[index];
      mass += c.m;
      for (let a = 0; a < 3; a++) {
        const delta = ((j >> a) & 1 ? 1 : -1) * c.r;
        assert.equal(Math.abs(delta) + c.r, b.r);
        mom[a] += c.m * delta;
      }
    }
    assert.equal(mass, b.m);
    assert.ok(mom.every((x) => Math.abs(x) < 1e-12));
  });
});
test("staggered interfaces distinguish slip from opening without driver speed labels", () => {
  const a = materialYard(1.5, false, true),
    b = materialYard(12, false, true);
  assert.deepEqual(a.parts, b.parts);
  assert.deepEqual(a.edges, b.edges);
  assert.equal(materialShader(a), materialShader(b));
  const { links } = yardInput(a);
  a.edges.forEach((e, i) =>
    assert.equal(links[i * 16 + 11], Number(e.kind === "mortar")),
  );
});
test("AF nonvehicle strike is independent of the vehicle input and initially clear", () => {
  const a = materialYard(1.5, false, true, true),
    b = materialYard(1.5, false, true);
  assert.deepEqual(a.parts.slice(0, -1), b.parts);
  assert.equal(a.parts.at(-1).kind, "striker");
  assert.equal(yardInput(a).state[(a.parts.length - 1) * 20 + 4], -16);
  const t = a.parts[a.strikeTarget],
    p = a.parts.at(-1);
  assert.ok(p.p[0] - p.r > t.p[0] + t.r);
  assert.equal(p.p[1], t.p[1]);
  assert.equal(p.p[2], t.p[2]);
  assert.match(
    materialShader(a, false, "normal", true, true, true),
    /pressureAt/,
  );
});
test("AF stripe intervals never exclude closed bounds across seams or negative coordinates", () => {
  const wrap = (x) => x & 15;
  for (const x of [-8.5, -4.00001, -0.5, -0.00001, 0, 0.499999, 1, 10.25])
    for (const r of [0.0575, 0.2, 0.25, 0.25001, 0.5])
      for (const t of [0.1, 0.2, 0.5])
        for (const d of [-1, -0.95, 0, 0.95, 1]) {
          const p = x + (r + t) * d,
            c = Math.floor(x * 2);
          const slots = new Set();
          for (
            let i = Math.floor(2 * (p - t - 0.2501));
            i <= Math.floor(2 * (p + t + 0.2501));
            i++
          )
            slots.add(wrap(i));
          assert.ok(
            (r > 0.25 ? [-1, 0, 1] : [0]).some((a) => slots.has(wrap(c + a))),
          );
        }
});
test("AF physical witness rejects a wrong impulse, unrelated break and vehicle contamination", async () => {
  const { verifyBrickStrike } = await import("../src/scenes.js");
  const model = materialYard(1.5, false, true, true),
    id = model.strikeTarget;
  const poses = [{ xyz: model.parts.flatMap((p) => p.p) }],
    summary = { anchors: 0 };
  const first = {
    hits: 0,
    rubbleHits: 1,
    strikerHits: 1,
    shattered: [id],
    shatterCount: 1,
    strikerV: -8,
    strikerImpulse: 40,
    pressures: model.bricks.map((i) => (i === id ? 1920000 : 0)),
  };
  const verify = (extra) =>
    verifyBrickStrike({
      model,
      summary,
      poses,
      rows: [{}, { ...first, ...extra }],
    });
  assert.equal(verify({}).receiver, 64);
  for (const extra of [
    { hits: 1 },
    { strikerImpulse: 39 },
    { shattered: [id - 1] },
    { strikerV: -16 },
    { rubbleHits: 0 },
  ])
    assert.throws(() => verify(extra));
  await assert.rejects(captureMaterialYard({ striker: true }), /Striker/);
  await assert.rejects(captureMaterialYard({ anyImpact: true }), /Striker/);
});
test("AG seats wheels on a finite deck and gives panel mounts transverse resistance", () => {
  const a = materialYard(1.5, false, true, false, "braced");
  for (const i of a.cabin.wheels)
    assert.ok(Math.abs(a.parts[i].p[1] - a.parts[i].r) < 1e-7);
  assert.ok(a.edges.filter((e) => e.kind === "clip").every((e) => e.shear > 0));
});
import { assessSupport, verifySupport } from "../src/scenes.js";
test("AG separates temporary motion from lost support and irreversible strain", async () => {
  const model = materialYard(1.5, false, true, false, "braced");
  model.speed = 0;
  model.probe = "pulse";
  model.pulse = 436;
  const xyz = model.parts.flatMap((p) => p.p);
  const poses = Array.from({ length: 121 }, () => ({ xyz }));
  const rows = poses.map((_, frame) => ({
    frame,
    counts: {},
    stability: {
      postX: frame === 1 ? 0.002 : 0,
      mechanical: 0,
      verticalSpeed: 0,
      kinetic: 0,
      panel: 0,
      chassis: 0,
      passenger: 0,
      rig: 0,
      clip: 0,
      frame: 0,
      mortar: 0,
    },
  }));
  const c = { model, rows, poses };
  assert.equal(verifySupport(c).maximum.postX, 0.002);
  for (const change of [
    { panel: 0.4 },
    { damage: 0.001 },
    { plastic: 0.001 },
    { mechanical: 0.2 },
    { clip: 0.04 },
    { verticalSpeed: 0.5 },
  ]) {
    const old = rows[108].stability;
    rows[108].stability = { ...old, ...change };
    assert.throws(() => verifySupport(c), /Unstable/);
    rows[108].stability = old;
  }
  rows.at(-1).stability.postX = 0.001;
  assert.throws(() => verifySupport(c), /recovery/);
  assert.throws(
    () => assessSupport({ ...c, rows: rows.slice(1) }),
    /uninterrupted/,
  );
  await assert.rejects(captureMaterialYard({ trial: "rest" }), /mapped/);
  await assert.rejects(captureMaterialYard({ support: "fixed" }), /support/);
});
test("AG seat padding retains positive clearance from every capsule at rest", () => {
  const { parts, cabin } = materialYard(12, false, true, false, "braced");
  for (const i of [99, 100]) {
    assert.equal(parts[i].kind, "seat");
    for (const [a, b, r] of cabin.capsules) {
      const d = parts[b].p.map((x, k) => x - parts[a].p[k]);
      const w = parts[i].p.map((x, k) => x - parts[a].p[k]);
      const dot = (x) => x.reduce((v, y, k) => v + y * d[k], 0);
      const t = Math.min(1, Math.max(0, dot(w) / dot(d)));
      assert.ok(Math.hypot(...w.map((x, k) => x - t * d[k])) > parts[i].r + r);
    }
  }
});
import { assessApproach } from "../src/scenes.js";
test("approach audit removes shared translation and stops before the first collision", () => {
  const model = materialYard(1.5, false, true);
  const rows = Array.from({ length: 121 }, (_, frame) => ({
    hits: frame >= 5 ? 10 : 0,
  }));
  const poses = rows.map((_, frame) => ({
    xyz: model.parts.flatMap(({ p }) => [p[0] + frame, p[1], p[2]]),
    failed: [],
  }));
  poses[4].xyz[210 * 3 + 1] += 0.125;
  poses[5].xyz[210 * 3 + 1] += 1;
  assert.equal(assessApproach({ model, rows, poses }).peak.panel, 0.125);
});
import { measureSupport } from "../src/scenes/material-yard.js";
test("AG raw readback accounts for gravity reaction carry, strain and wheel slip", () => {
  const model = materialYard(1.5, false, true, false, "braced");
  model.probe = "roll";
  model.speed = 0.6;
  const { state, links } = yardInput(model);
  const f = new Float32Array(state.length + links.length + 32);
  f.set(state);
  f.set(links, state.length);
  const w = new Uint32Array(f.buffer, f.byteLength - 128, 32);
  const { row } = inspectYard(model, 0, f, w);
  const before = measureSupport(model, f, row);
  assert.ok(before.slip < 1e-6 && before.frame < 1e-6 && before.kinetic < 1e-6);
  assert.ok(
    before.mechanical > 0 && before.damage === 0 && before.plastic === 0,
  );
  f[model.deck * 20 + 19] = 2;
  f[model.deck * 20 + 13] = 0.25;
  assert.equal(inspectYard(model, 0, f, w).row.reaction[1], 128.25);
  f[
    state.length + 16 * model.edges.findIndex((e) => e.kind === "mortar") + 14
  ] = 0.25;
  f[model.cabin.wheels[0] * 20 + 18] = 0;
  const after = measureSupport(model, f, row);
  assert.equal(after.damage, 0.25);
  assert.ok(after.slip > 0.59);
});
test("AG gives the braced cage a compliant crush stroke at every speed", () => {
  const base = materialYard(1.5, false, true).edges;
  for (const speed of [1.5, 6, 12]) {
    const { edges } = materialYard(speed, false, true, false, "braced");
    for (const [i, e] of edges.entries())
      if (e.kind === "crush") {
        assert.deepEqual(e, { ...base[i], k: base[i].k / 2 });
      }
  }
});

test("AH rejects missing wall contact and an unbalanced fragment ledger", async () => {
  const { verifyWallLedger } = await import("../src/scenes.js");
  const rows = Array.from({ length: 121 }, (_, frame) => ({
    frame,
    hits: +!!frame,
    normalImpulse: +!!frame,
  }));
  const zero = [0, 0, 0];
  const ledger = rows.map(({ frame }) => ({
    frame,
    original: zero,
    rubble: [+!!frame, 0, 0],
    gravity: 0,
    vehicle: [+!!frame, 0, 0],
    vehicleRubble: zero,
    deck: zero,
    crates: zero,
  }));
  const hist = Array(3840).fill(0);
  hist[0] = 1;
  const r = { rows, ledger, hist };
  assert.equal(verifyWallLedger(r).first.step, 1);
  ledger[30].rubble = [0, 0, 0];
  assert.throws(() => verifyWallLedger(r), /momentum/);
  ledger[30].rubble = [1, 0, 0];
  hist[0] = 0;
  assert.throws(() => verifyWallLedger(r), /contact/);
});
test("AH rigid yaw preserves lengths but exposes axis-dependent bracing", async () => {
  const { yardYawProbe } = await import("../src/scenes.js");
  assert.equal(yardYawProbe(0).energy, 0);
  const a = yardYawProbe(5);
  assert.ok(
    a.peakLengthError < 1e-12 &&
      a.energy > 1 &&
      a.peakForce > 100 &&
      a.broken === 0,
  );
  assert.ok(Math.abs(a.energy - yardYawProbe(-5).energy) < 1e-7);
  assert.ok(yardYawProbe(30).broken > 0);
  await assert.rejects(
    captureMaterialYard({ ledger: true, benchmark: true }),
    /mapped masonry/,
  );
});
test("AI vehicle uses central links with no global spring axes", () => {
  const m = materialYard(1.5, false, true, false, "truss");
  assert.ok(m.edges.filter((e) => e.a < m.deck).every((e) => e.shear === 0));
});
test("AI rotating and loaded truss retains energy and balances internal forces", async () => {
  const { trussCase } = await import("../src/scenes/truss-audit.js");
  const m = materialYard(12, false, true, false, "truss");
  for (const i of m.cabin.wheels) {
    const arms = m.edges.filter((e) => e.a === i || e.b === i);
    assert.equal(arms.length, 4);
    assert.equal(arms.filter((e) => m.parts[e.b].p[1] > 1).length, 2);
  }
  for (const axis of [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    [1, 2, -3],
  ])
    for (const angle of [0, 5, 45, 90, 175, 180]) {
      const r = trussCase(m, axis, angle);
      assert.ok(r.energy < 1e-20 && r.peakStrain < 1e-12 && r.peak < 1e-7);
      const loaded = trussCase(m, axis, angle, 0.002);
      assert.ok(loaded.energy > 1 && loaded.peak > 1000);
      assert.ok(loaded.net < 1e-8 && loaded.torque < 1e-8);
      assert.ok(
        Math.abs(loaded.energy - trussCase(m, axis, 0, 0.002).energy) < 1e-9,
      );
    }
  assert.throws(
    () =>
      trussCase(materialYard(12, false, true, false, "braced"), [0, 1, 0], 5),
    /Noncentral/,
  );
});
test("AI axial damping distinguishes loss, reversed work and nonreciprocal forces", async () => {
  const { checkRadial } = await import("../src/scenes/truss-audit.js");
  for (const v of [-1, 1]) {
    const n = [0.6, 0.8, 0],
      a = n.map((x) => x * 210 * v),
      b = a.map((x) => -x);
    assert.equal(checkRadial(n, v, 210, a, b), -210);
    for (const [x, y] of [
      [b, a],
      [a, a],
      [
        [0, 0, 0],
        [0, 0, 0],
      ],
    ])
      assert.throws(() => checkRadial(n, v, 210, x, y), /Radial/);
  }
});
test("AJ folding zone spans longitudinal paths without changing the safety cell", () => {
  const ref = materialYard(12, false, true, false, "truss"),
    m = materialYard(12, false, true, false, "fold");
  assert.deepEqual(m.parts, ref.parts);
  assert.ok(m.edges.filter((e) => e.fold).length > 250);
  for (const [i, e] of m.edges.entries())
    if (e.fold) {
      assert.ok(e.yieldAt > 0 && e.shear === 0 && Math.abs(e.d[0]) > 0.2);
      assert.ok([e.a, e.b].some((j) => m.parts[j].kind === "crush"));
    } else assert.deepEqual(e, ref.edges[i]);
  assert.match(materialShader(m), /strokeLimit/);
  assert.doesNotMatch(materialShader(ref), /strokeLimit/);
});
import { sampleCrush, assessCrush } from "../src/scenes/crush-audit.js";
import { yardInput as crushInput } from "../src/scenes/material-yard.js";
test("AJ five rails separate irreversible set, geometric sweep and dissipated work", () => {
  const model = materialYard(12, false, true, false, "fold"),
    { state, links } = crushInput(model);
  model.support = "fold";
  const f = new Float32Array(state.length + links.length);
  f.set(state);
  f.set(links, state.length);
  const start = sampleCrush(model, f);
  assert.ok(Math.abs(start.mass - 735.6) < 0.001);
  assert.ok(Math.abs(start.vehicleJ - 53308.8) < 0.01);
  assert.ok(Math.abs(start.nose - 1.2) < 1e-5);
  const link = model.edges.findIndex((e) => e.a === 30 && e.b === 35);
  assert.ok(model.edges[link].fold);
  f[state.length + 16 * link + 12] = -0.1;
  f[state.length + 16 * link + 14] = 100;
  for (let i = 45; i < 50; i++) f[20 * i] -= 0.25;
  const end = sampleCrush(model, f);
  assert.ok(Math.abs(end.railSet - 0.02) < 1e-6);
  const rows = Array.from({ length: 121 }, (_, frame) => ({
    frame,
    hits: frame,
    energy: frame ? 0.5 : 1,
    normalImpulse: frame * 10,
    crush: frame ? end : start,
  }));
  const a = assessCrush({ model, rows });
  assert.ok(Math.abs(a.endCrush - 0.25) < 1e-6);
  assert.equal(a.plasticJ, 100);
  assert.equal(a.firstStop, null);
  assert.throws(() => assessCrush({ model, rows: [] }), /mapped/);
  assert.throws(
    () => assessCrush({ model, rows: rows.map((r) => ({ ...r, hits: 0 })) }),
    /Missing/,
  );
  f[state.length + 16 * link + 12] = -1;
  assert.equal(sampleCrush(model, f).railSet, null);
});
import { verifyCrush } from "../src/scenes/crush-audit.js";
test("AJ reject spring-back, premature work and no plastic work despite a collision", () => {
  function impact(speed, loss, plasticJ, support = "fold") {
    const crush = {
      mass: 735.6,
      nose: 1.2,
      intrusion: 0,
      vehicleJ: 370.2 * speed * speed,
      wallJ: 0,
      rubbleJ: 0,
      x: 0,
      v: speed,
      plasticJ: 0,
      yields: 0,
      tears: 0,
      railSet: 0,
    };
    const rows = Array.from({ length: 121 }, (_, frame) => ({
      frame,
      speed,
      hits: frame,
      energy: frame ? 0.6 : 1,
      normalImpulse: frame * 10,
      crush: frame
        ? { ...crush, nose: 1.2 - loss, railSet: loss, plasticJ }
        : crush,
    }));
    return { model: { support }, rows, summary: rows.at(-1) };
  }
  const a = impact(1.5, 0.003, 0),
    b = impact(6, 0.06, 600),
    c = impact(12, 0.19, 5000),
    ref = impact(12, 0.01, 0, "truss");
  assert.equal(verifyCrush([a, b, c], ref), true);
  for (const d of [impact(12, 0.01, 5000), impact(12, 0.19, 0)])
    assert.throws(() => verifyCrush([a, b, d], ref), /progressive/);
  assert.throws(
    () => verifyCrush([impact(1.5, 0.01, 10), b, c], ref),
    /Gentle/,
  );
  c.rows[0].crush.plasticJ = 5;
  assert.throws(() => verifyCrush([a, b, c], ref), /history/);
  assert.throws(() => verifyCrush([b, a, c], ref), /ramp/);
});
test("AK barrier has finite supports and keeps vehicle geometry", () => {
  const a = materialYard(12, false, false, false, "fold"),
    b = materialYard(12, false, false, false, "fold", true);
  assert.deepEqual(a.parts.slice(0, a.wall), b.parts.slice(0, b.wall));
  assert.ok(b.parts[b.wall].m > a.parts[a.wall].m);
  const mounts = b.edges.filter((e) => e.kind === "mount");
  assert.ok(mounts.length > 0 && mounts.every((e) => e.k > 1e6 && e.limit < 1));
});
import { verifyYardWork, checkContact } from "../src/scenes/yard-work.js";
test("AK independent contact reconstruction rejects erroneous direction or magnitude", () => {
  const w = {
    normal: [1, 0, 0],
    velocity: [-1, 0, 0],
    depth: 0.01,
    inv: 0.5,
    impulse: 0.67 * (0.21 * 19.2 + 1) * 2,
  };
  assert.ok(checkContact(w) < 1e-6);
  for (const change of [
    { normal: [-1, 0, 0] },
    { impulse: 0 },
    { impulse: w.impulse + 1 },
    { depth: 0 },
  ])
    assert.throws(() => checkContact({ ...w, ...change }), /impulse/);
  assert.throws(() => verifyYardWork({}), /Incomplete/);
});
import { readBudget, workSize } from "../src/scenes/yard-work.js";
test("AK simultaneous work closes against independent state and rejects omitted friction", () => {
  const m = materialYard(12, false, true, false, "fold"),
    { state, links } = crushInput(m);
  const f = new Float32Array(state.length + links.length);
  f.set(state);
  f.set(links, state.length);
  const words = new Uint32Array(workSize(m.parts.length, m.edges.length));
  const initial = readBudget(m, f, words, { frame: 0 });
  const rows = Array.from({ length: 121 }, (_, frame) => ({
    energy: frame ? 1 - 22 / initial.kinetic : 1,
    crush: { vehicleJ: initial.kinetic - 22, nose: 1.2, plasticJ: 0 },
  }));
  const last = {
    ...initial,
    kinetic: initial.kinetic - 22,
    work: [...initial.work],
  };
  last.work[4] = -22;
  const inv = 1 / m.parts[0].m + 1 / m.parts[m.wall].m;
  const w = {
    step: 1,
    i: 0,
    j: m.wall,
    normal: [1, 0, 0],
    velocity: [-2, 0, 0],
    depth: 0.01,
    inv,
    impulse: (0.67 * (0.21 * 19.2 + 2)) / inv,
  };
  const budgets = [
    initial,
    { ...last, witnesses: [w] },
    ...Array(119).fill(last),
  ];
  const ledger = rows.map(() => ({ vehicle: [0], vehicleRubble: [0] }));
  const c = { model: m, rows, budgets, ledger };
  assert.equal(verifyYardWork(c).channels.frictionOther, 22);
  last.work[4] = 0;
  assert.throws(() => verifyYardWork(c), /Kinetic/);
  last.work[4] = -22;
  last.elastic += 1;
  assert.throws(() => verifyYardWork(c), /Mechanical/);
  last.elastic -= 1;
  budgets[1].witnesses = [];
  assert.throws(() => verifyYardWork(c), /Missing contact/);
  words[7725 + 38] = 1;
  assert.throws(() => readBudget(m, f, words, { frame: 0 }), /channel/);
});
import { unwrapBarrier } from "../src/scenes/material-yard.js";
test("AK unwrap signed barrier reaction independently of state momentum", () => {
  const sample = (y) => ({
    deck: [0, y, 0],
    vehicle: [],
    vehicleRubble: [],
    crates: [],
  });
  const next = sample(-32760);
  unwrapBarrier(next, sample(32750));
  assert.equal(next.deck[1], 32776);
  assert.throws(() => unwrapBarrier(sample(17000), sample(0)), /out of range/);
});
test("AL identical WGSL for mapped, metered and resident folding runs", () => {
  const m = materialYard(12, false, true, false, "fold");
  m.support = "fold";
  const code = (ledger, work) =>
    materialShader(m, false, "normal", true, true, true, ledger, work);
  assert.ok(
    code(false, false) === code(true, true) &&
      code(true, false) === code(true, true),
  );
  assert.match(code(true, true), /metering/);
});
import { verifySlip } from "../src/scenes/yard-work.js";
test("AL distinguish rolling, reversed slip, light sliding and Coulomb saturation", () => {
  const tyre = { kind: "wheel", r: 0.25, m: 3 };
  const w = {
    normal: [0, -1, 0],
    velocity: [-1, 0, 0],
    spin: [0, 0, -4],
    impulse: 1,
    inv: 0.5,
    applied: [0, -1, 0],
  };
  assert.equal(verifySlip(w, tyre).error, 0);
  assert.throws(
    () => verifySlip({ ...w, spin: [0, 0, 4] }, tyre),
    /Tangential/,
  );
  for (const sign of [-1, 1])
    for (const speed of [0.1, 8]) {
      const j = Math.min(0.26, speed * 0.48);
      const q = {
        ...w,
        velocity: [sign * speed, 0, 0],
        applied: [-sign * j, -1, 0],
      };
      const result = verifySlip(q, { kind: "brick" });
      assert.equal(result.capped, speed === 8);
      assert.ok(result.error < 1e-8);
      assert.throws(
        () =>
          verifySlip({ ...q, applied: [sign * j, -1, 0] }, { kind: "brick" }),
        /Tangential/,
      );
    }
});
import { assessYardMode } from "../src/scenes/yard-work.js";
test("AL axial mode includes connected nodes and distinguishes independent pair stability", () => {
  const model = materialYard(12, false, false, false, "fold", true);
  model.support = "fold";
  const poses = [{ xyz: model.parts.flatMap((p) => p.p), failed: [] }];
  const m = assessYardMode({ model, poses }, 0);
  assert.equal(m.node, 80);
  assert.equal(m.degree, 31);
  assert.ok(
    m.pair < m.lambda &&
      m.originalIndex < 1 &&
      m.refinedIndex < m.originalIndex,
  );
  assert.ok(m.originalGain < 1 && m.refinedGain < m.originalGain);
  for (const e of model.edges) e.k *= 2;
  assert.ok(assessYardMode({ model, poses }, 0).originalIndex > 1);
  assert.throws(() => assessYardMode({ model, poses }, 2), /mapped/);
});
