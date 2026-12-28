// Geometry only. No integration or correction on the host.
export function subdivisionControl() {
  const parent = 0.115,
    r = parent / 2,
    d = 0.1875;
  return {
    parentGap: d - parent - r,
    childDepth: 2 * r - (d - r * Math.sqrt(3)),
    axialDepth: Math.max(0, 2 * r - (d - r)),
    diagonalExtent: r * (Math.sqrt(3) + 1),
  };
}

const f = Math.fround;
function point(mesh, state, i) {
  return mesh.cells[i].p.map((p, k) => f(f(p) + state[i * 32 + k]));
}
function distance(a, b) {
  return Math.hypot(...b.map((x, k) => x - a[k]));
}
function surface(mesh, state, i) {
  const p = point(mesh, state, i),
    r = mesh.cells[i].r;
  const shift = f(10 * f(state[32 * i + 7] * f(1 / 1920)));
  return { floorGap: p[1] - r, wallGap: mesh.wall - (p[0] + shift + r) };
}
function pair(mesh, state, i, j) {
  const a = point(mesh, state, i),
    b = point(mesh, state, j),
    length = distance(a, b);
  const gap = length - f(f(mesh.cells[i].r) + f(mesh.cells[j].r));
  return {
    depth: Math.max(0, -gap),
    gap,
    normal: b.map((x, k) => (x - a[k]) / Math.max(length, 1e-7)),
    support: [surface(mesh, state, i), surface(mesh, state, j)],
  };
}
// Reconstruct only record-setting events from frozen GPU snapshots.
// The authoritative witness is the measured per-substep atomic maximum.
// Preserve ties rather than attributing symmetric contacts arbitrarily.
export function childWitness(mesh, before, after, step, birth, measured) {
  const {
    cells,
    rig: {
      cabin: { first, parent, start },
    },
  } = mesh;
  let peak = 0;
  const candidates = [];
  for (let i = 0; i < cells.length; i++) {
    if (i === parent || (i >= start && i < start + 15)) continue;
    const p = point(mesh, before, i);
    for (let j = Math.max(first, i + 1); j < cells.length; j++) {
      const depth =
        cells[i].r + cells[j].r - distance(p, point(mesh, before, j));
      if (depth > 0) {
        peak = Math.max(peak, depth);
        candidates.push({ i, j, depth });
      }
    }
  }
  // F32 proxy radius/length operations may round differently in WGSL.
  if (!(Math.abs(peak - measured) <= 1e-6))
    throw Error("Unmatched GPU child depth at " + step);
  const pairs = candidates
    .filter((v) => peak - v.depth <= 1e-6)
    .map(({ i, j }) => {
      const pre = pair(mesh, before, i, j);
      const axis = pre.normal.map(Math.abs);
      return {
        indices: [i, j],
        ids: [cells[i].id, cells[j].id],
        kind: i >= first ? "siblings" : "vehicle-child",
        axis: "xyz"[axis.indexOf(Math.max(...axis))],
        pre,
        post: pair(mesh, after, i, j),
        parentGapAtBirth:
          step === birth && i < first
            ? pair(mesh, before, i, parent).gap
            : null,
      };
    });
  return { substep: step, age: step - birth, measured, pairs };
}

export function observeFragments(mesh, samples, final, row) {
  if (!row.releaseSubstep) return;
  const report = mesh.fragments,
    size = mesh.cells.length * 32,
    span = size + 2;
  for (let j = 0; j < 32; j++) {
    const step = (row.ticks - 2) * 16 + j + 1;
    if (step < row.releaseSubstep) continue;
    const offset = j * span,
      depth = samples[offset + size + 1];
    if (step !== row.releaseSubstep && depth <= report.peak) continue;
    const before = samples.subarray(offset, offset + size);
    const after =
      j === 31 ? final : samples.subarray(offset + span, offset + span + size);
    const event = childWitness(
      mesh,
      before,
      after,
      step,
      row.releaseSubstep,
      depth,
    );
    if (step === row.releaseSubstep) report.birth = event;
    if (depth > report.peak) {
      report.peak = depth;
      report.records.push(event);
    }
  }
  if (report.peak !== row.childDepth) throw Error("Missing GPU child record");
}
