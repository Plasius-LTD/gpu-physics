import test from "node:test";
import assert from "node:assert/strict";
import { impactMesh, auditImpact, impactWords } from "../src/scenes/impact.js";
import { benchmarkC5Impact } from "../src/scenes.js";
test("C5 shell keeps every structural bond and reciprocal wake route", () => {
  const { cells, tiles, links, edges } = impactMesh();
  assert.equal(cells.length, 215);
  assert.equal(edges, 981);
  assert.ok(tiles.length > 20);
  assert.equal(tiles.flatMap((t) => t.ids).length, 215);
  for (const [i, a] of links.entries())
    for (const e of a) {
      const inverse = links[e.other].find((b) => b.other === i);
      assert.equal(inverse.k, e.k);
      assert.equal(inverse.kind, e.kind);
      if (cells[i].tile !== cells[e.other].tile)
        assert.ok(tiles[cells[e.other].tile].neighbors.includes(cells[i].tile));
    }
  assert.equal(links.flat().filter((e) => e.kind === 1).length, 32);
  assert.equal(links.flat().filter((e) => e.kind === 3).length, 32);
});
test("impact rejects inactive or nonfinite GPU state and invalid options", async () => {
  const mesh = impactMesh();
  const data = new Float32Array(impactWords(mesh, 1));
  assert.throws(() => auditImpact(data, mesh, 2, 1, 1, false), /clock/);
  data[0] = NaN;
  assert.throws(() => auditImpact(data, mesh, 2, 1, 1, false), /Invalid/);
  for (const bad of [
    { copies: 0 },
    { copies: 17 },
    { copies: 1.2 },
    { loadedFraction: -1 },
    { loadedFraction: NaN },
    { reference: 1 },
    { onProgress: 1 },
  ])
    await assert.rejects(benchmarkC5Impact(bad));
});

test("an unloaded shell translates as one frame and rejects hidden forces", () => {
  const mesh = impactMesh();
  const data = new Float32Array(impactWords(mesh, 1));
  data.set([32, 1 / 6, 32, 0], data.length - 4);
  const check = () => auditImpact(data, mesh, 2, 1, 0, false);
  const r = check();
  assert.ok(Math.abs(r.energyRatio - 1) < 1e-12);
  assert.ok(r.momentumError < 1e-12);
  assert.equal(r.solves, 0);
  data[4] = 0.01;
  assert.throws(check, /Free-flight/);
  data[4] = 0;
  data[12] = -1;
  assert.throws(check, /Asymmetric/);
  data[12] = 0;
  const key = mesh.cells.length * 32;
  data[key + 3] = -1;
  assert.throws(check, /Asymmetric/);
  data[key + 3] = 0;
  data[key + 5] = 1;
  assert.throws(check, /Missing bond/);
  data[key + 5] = 0;
  assert.equal(r.workgroups, 1);
  assert.equal(r.bondEvaluations, 0);
  data[8] = 1000;
  assert.throws(check, /balance/);
  data[8] = 0;
  data[9] = 1;
  assert.throws(check, /onset/);
  data[9] = 0;
  data[7] = 3;
  assert.throws(check, /wake/);
});

test("each undirected edge owns a single slot read with opposite signs", () => {
  const { links, edges, bonds, incidence } = impactMesh();
  assert.equal(bonds.length, edges * 8);
  const signs = Array.from({ length: edges }, () => []);
  links.forEach((row, i) =>
    row.forEach((link, j) => {
      const id = incidence[i * 18 + j];
      assert.equal(Math.abs(id), link.edge + 1);
      assert.equal(bonds[8 * link.edge + (id > 0 ? 3 : 7)], i);
      signs[link.edge].push(Math.sign(id));
    }),
  );
  assert.ok(signs.every((s) => s.length === 2 && s[0] === -s[1]));
});

test("rolling impact rejects phantom transfers and spin without torque", async () => {
  const { benchmarkC5RigidImpact } = await import("../src/scenes.js");
  await assert.rejects(benchmarkC5RigidImpact({ miss: 42 }), /workload/);
  const { rigidSetup, auditRigid } =
    await import("../src/scenes/rigid-impact.js");
  const mesh = impactMesh();
  rigidSetup(mesh, false);
  const a = mesh.balls.slice();
  const check = () => auditRigid(a, [0, 0, 0], 0, false, 480);
  assert.throws(check, /transfer/);
  a[8] = 1;
  assert.throws(check, /torque/);
  a[8] = 0;
  a[15] = 0;
  assert.throws(check, /orientation/);
});

test("rigid audit checks both endpoints, rest control and kinetic energy", async () => {
  const { rigidSetup, auditRigid } =
    await import("../src/scenes/rigid-impact.js");
  const mesh = impactMesh();
  rigidSetup(mesh, true);
  const state = mesh.balls.slice(),
    p = [0, 0, 0];
  assert.equal(auditRigid(state, p, 0, true, 480).energy, 0);
  assert.deepEqual(p, [0, 0, 0]);
  state[11] = 1;
  assert.throws(
    () => auditRigid(state, p, 0, true, 480),
    /Unexpected transfer/,
  );
  state[21] = 1;
  assert.throws(() => auditRigid(state, p, 0, false, 10), /Nonreciprocal/);
  state[53] = 1;
  state[20] = 1;
  assert.throws(() => auditRigid(state, p, 0, false, 10), /Nonreciprocal/);
  state[4] = 2;
  state[36] = -1;
  const momentum = [0, 0, 0];
  assert.equal(auditRigid(state, momentum, 1, false, 10).energy, 76);
  assert.deepEqual(momentum, [58, 0, 0]);
  state[22] = 0.03;
  assert.throws(() => auditRigid(state, p, 1, false, 10), /overlap/);
});

test("ground impulse reconstruction is independent of agreement between omega and stored momentum", async () => {
  const { rigidSetup, auditRigid } =
    await import("../src/scenes/rigid-impact.js");
  const mesh = impactMesh();
  rigidSetup(mesh, false);
  const data = new Float32Array(64 + 128);
  data.set(mesh.balls);
  data[65] = 0.01;
  const check = () =>
    auditRigid(data, [0, 0, 0], 0, false, 2, { sum: new Float64Array(6) });
  assert.throws(
    check,
    /Ground torque imbalance.*primary.*ticks.*2.*independent/,
  );
  data[24] = -data[3] * data[65];
  data[8] = data[24] / (0.4 * data[7] * data[3] ** 2);
  assert.ok(check().fields.primaryTorqueError < 1e-7);
  data[8] += 0.01;
  assert.throws(check, /Ground torque imbalance.*primary.*ticks.*2.*omega/);
});

test("seat rig uses the six C5 torso nodes and reciprocal head springs", () => {
  const m = impactMesh(true);
  assert.equal(m.cells.length, 222);
  assert.equal(m.links[m.rig.head].length, 4);
  assert.equal(m.rig.torso.length, 6);
  for (const i of m.rig.torso)
    assert.ok(
      m.links[i].some((e) => m.cells[e.other].material?.startsWith("seat")),
    );
});

test("seat rig checks the rest angle, excessive neck bending and false work before wake", async () => {
  const { rigidSetup, rigidShader } =
    await import("../src/scenes/rigid-impact.js");
  const mesh = impactMesh(true);
  rigidSetup(mesh, true);
  assert.equal(mesh.lead, 0);
  assert.match(rigidShader(false, mesh.rig), /neckImpulse/);
  assert.doesNotMatch(rigidShader(false), /neckImpulse/);
  mesh.journal = true;
  const data = new Float32Array(impactWords(mesh, 1));
  data.set([32, 1 / 6, 32, 0], data.length - 260);
  data.set(mesh.balls, data.length - 256);
  const check = () =>
    auditImpact(data, mesh, 2, 1, 1, false, { sum: new Float64Array(6) });
  const row = check();
  assert.ok(Math.abs(row.neckDegrees - 170.074) < 0.001);
  assert.ok(row.torsoStrain < 1e-10);
  assert.equal(row.frameReductions, 0);
  data[data.length - 1] = 1;
  assert.throws(check, /exchange counters/);
  data[data.length - 1] = 0;
  data[mesh.rig.head * 32] = 0.4;
  assert.throws(check, /Rig response/);
  data[mesh.rig.head * 32] = 0;
  data[mesh.rig.head * 32 + 4] = 1e-5;
  assert.throws(check, /Unforced seat motion/);
});

test("floor oracle rejects wrong direction and excessive friction", async () => {
  const { auditFloor } = await import("../src/scenes/rigid-impact.js");
  const b = new Float32Array(32);
  b[7] = 35;
  b[3] = 0.42;
  b[4] = (0.002 * 5) / 7;
  b[10] = b[4] / b[3];
  assert.throws(() => auditFloor(b, 0.002, -0.02), /floor impulse/);
  b[10] *= -1;
  assert.ok(auditFloor(b, 0.002, -0.02).uncapped);
  assert.throws(() => auditFloor(b, 1, -35), /floor impulse/);
});
