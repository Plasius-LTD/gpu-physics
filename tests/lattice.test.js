import { test } from "node:test";
import assert from "node:assert/strict";
import { benchmarkVoxelLattice, inspectLattice, latticeBonds } from "../src/scenes/lattice.js";
test("lattice requires bounded whole cubic islands and a meaningful comparison mode", async () => {
  for (const cells of [0, 63, 65, 4097, Infinity, NaN, null])
    await assert.rejects(benchmarkVoxelLattice({ cells }), RangeError);
  for (const loadedFraction of [-0.1, 1.1, Infinity, NaN])
    await assert.rejects(benchmarkVoxelLattice({ loadedFraction }), RangeError);
  await assert.rejects(benchmarkVoxelLattice({ reference: 1 }), RangeError);
  await assert.rejects(benchmarkVoxelLattice({ onProgress: true }), TypeError);
});
test("reciprocal cubic topology with two lengths and mixed stiffness", () => {
  const bonds = latticeBonds();
  const links = new Map(),
    lengths = [0, 0, 0],
    stiffness = new Set();
  for (let i = 0; i < 64; i++)
    for (let k = 0; k < 18; k++) {
      const index = (i * 18 + k) * 4;
      const [x, y, z, s] = bonds.slice(index, index + 4);
      if (!s) continue;
      const j = i + x + 4 * y + 16 * z;
      links.set(i + "-" + j, s);
      lengths[x * x + y * y + z * z]++;
      stiffness.add(s);
    }
  assert.equal(links.size, 720);
  for (const [pair, k] of links) assert.equal(links.get(pair.split("-").reverse().join("-")), k);
  assert.deepEqual(lengths, [0, 288, 432]);
  assert.equal(stiffness.size, 2);
});
test("lattice audits reject missed wakes, one-sided loads and non-finite output", () => {
  const data = new Float32Array(8 + 64 * 8);
  data.set([10 / 1024, 10, 0, 0]);
  assert.equal(inspectLattice(data, 10, 1, 0, false).solves, 0);
  assert.throws(() => inspectLattice(data, 10, 1, 1, false), /count/);
  data.set([0.01, 2, 32], 2);
  assert.throws(() => inspectLattice(data, 10, 1, 1, false), /contact/);
  data[8] = NaN;
  assert.throws(() => inspectLattice(data, 10, 1, 1, false), /Invalid/);
});
