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
