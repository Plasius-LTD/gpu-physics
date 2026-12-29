import { siblingContact, inspectSiblings } from "./strike-check.js";
import { transferOracle } from "./fragment-oracle.js";
// Geometry only. No integration or correction on the host.
export function subdivisionControl() {
  const parent = 0.115,
    r = parent / 2,
    d = 0.1875;
  const probe = Array(3).fill(d / Math.sqrt(3));
  const octantGap = Math.min(
    ...Array.from({ length: 8 }, (_, i) => {
      const c = probe.map((_, k) => ((i >> k) & 1 ? r : -r));
      return distance(probe, closestOctant(probe, c, r, i)) - r;
    }),
  );
  const childDepth = 2 * r - (d - r * Math.sqrt(3));
  return {
    parentGap: d - parent - r,
    childDepth,
    octantGap,
    supportJump: Math.abs(octantGap - (d - parent - r)),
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
import { closestOctant } from "./fragment-oracle.js";
export { closestOctant };
function surface(mesh, state, i) {
  const p = point(mesh, state, i),
    r = mesh.cells[i].r;
  const shift = f(10 * f(state[32 * i + 7] * f(1 / 1920)));
  return { floorGap: p[1] - r, wallGap: mesh.wall - (p[0] + shift + r) };
}
function pair(mesh, state, i, j) {
  const { octants, first } = mesh.rig.cabin;
  const clipped = octants && i < first && j >= first;
  const a = point(mesh, state, i),
    centre = point(mesh, state, j),
    b = clipped ? closestOctant(a, centre, mesh.cells[j].r, j - first) : centre,
    length = distance(a, b);
  if (mesh.rig.cabin.clipped && i >= first)
    return {
      ...siblingContact(a, centre, f(mesh.cells[i].r), i - first, j - first),
      support: [surface(mesh, state, i), surface(mesh, state, j)],
    };
  const gap = clipped
    ? length - f(mesh.cells[i].r)
    : length - f(f(mesh.cells[i].r) + f(mesh.cells[j].r));
  return {
    depth: Math.max(0, -gap),
    gap,
    normal: b.map((x, k) => (x - a[k]) / Math.max(length, 1e-7)),
    support: [surface(mesh, state, i), surface(mesh, state, j)],
  };
}
// Check every vehicle contact at release, even if there is no penetration.
// Compare the original spherical support with the eight
// independently observed child displacements for the released geometry.
export function birthSurface(mesh, state) {
  const { parent, first, start, octants } = mesh.rig.cabin;
  const { cells } = mesh;
  let jump = 0,
    nearest = null;
  for (let i = 0; i < first; i++) {
    if (i === parent || (i >= start && i < start + 15)) continue;

    const sphereGap = pair(mesh, state, i, parent).gap;
    let gap = Infinity,
      index = first;
    for (let j = first; j < cells.length; j++) {
      const g = pair(mesh, state, i, j).gap;
      if (g < gap) {
        index = j;
        gap = g;
      }
    }
    const previous = sphereGap;
    jump = Math.max(jump, previous - gap);
    if (!nearest || gap < nearest.gap)
      nearest = {
        ids: [cells[i].id, cells[index].id],
        gap,
        previous,
        sphereGap,
      };
  }
  if (octants && jump > 1e-6) throw Error("Octant support expanded at release");
  return { jump, nearest };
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
      const depth = mesh.rig.cabin.octants
        ? pair(mesh, before, i, j).depth
        : cells[i].r + cells[j].r - distance(p, point(mesh, before, j));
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
  if (!row.releaseSubstep && !mesh.fragments.transfer) return;
  const report = mesh.fragments,
    size = mesh.cells.length * 32,
    maskWords = mesh.rack ? 2 * (mesh.rack.count + 2) : 0,
    extra = mesh.rig.cabin.clipped ? 4 + maskWords : 2,
    span = size + extra + (report.transfer ? mesh.balls.length : 0);
  for (let j = 0; j < 32; j++) {
    const step = (row.ticks - 2) * 16 + j + 1;

    const offset = j * span,
      depth = samples[offset + size + 1];

    const before = samples.subarray(offset, offset + size);
    const after =
      j === 31 ? final : samples.subarray(offset + span, offset + span + size);
    if (report.transfer) {
      const b = samples.subarray(offset + size + extra, offset + span);
      transferOracle(
        mesh,
        step,
        before,
        after,
        mesh.priorBalls ?? mesh.balls,
        b,
        maskWords
          ? samples.subarray(offset + size + 4, offset + size + extra)
          : undefined,
      );
      mesh.priorBalls = b.slice();
    }
    if (!row.releaseSubstep || step < row.releaseSubstep) continue;
    if (report.siblings) {
      inspectSiblings(
        mesh,
        before,
        step,
        extra >= 4
          ? new Uint32Array(
              samples.buffer,
              samples.byteOffset + 4 * (offset + size + 3),
              1,
            )[0]
          : undefined,
      );
      const r = report.siblings;
      const a = mesh.rig.cabin.first + 2,
        b = a + 1;
      if (mesh.cells[a].id !== 284 || mesh.cells[b].id !== 285)
        throw Error("Unexpected sibling topology");
      const pre = pair(mesh, before, a, b);
      const age = step - row.releaseSubstep;
      if (pre.depth > 0) {
        r.touches++;
        if (pre.support.some((s) => s.wallGap <= 0.00002)) r.platen++;
      }
      if (pre.depth > r.peak || age < 16) {
        const speed = (v) =>
          pre.normal.reduce(
            (s, n, k) => s + n * (v[b * 32 + 4 + k] - v[a * 32 + 4 + k]),
            0,
          );
        const event = {
          step,
          age,
          pre,
          post: pair(mesh, after, a, b),
          normalSpeedBefore: speed(before),
          normalSpeedAfter: speed(after),
        };
        if (pre.depth > r.peak) {
          r.peak = pre.depth;
          r.witness = event;
        }
        if (age < 16) r.releaseWindow.push(event);
      }
    }
    if (mesh.fragments.probe) {
      const [i, k] = mesh.fragments.probe;
      const pre = pair(mesh, before, i, k);
      if (pre.depth > 0) {
        const r = report.pinned;
        r.touches++;
        if (
          pre.support[1].wallGap <= 0.00002 &&
          pre.support[1].floorGap <= 0.00002
        )
          r.corner++;
        if (pre.depth > r.peak) {
          r.peak = pre.depth;
          r.witness = {
            step,
            age: step - row.releaseSubstep,
            pre,
            post: pair(mesh, after, i, k),
          };
        }
      }
    }
    if (step !== row.releaseSubstep && depth <= report.peak) continue;
    const event = childWitness(
      mesh,
      before,
      after,
      step,
      row.releaseSubstep,
      depth,
    );
    if (step === row.releaseSubstep) {
      report.birth = event;
      report.surface = birthSurface(mesh, before);
    }
    if (depth > report.peak) {
      report.peak = depth;
      report.records.push(event);
    }
  }
  if (report.peak !== row.childDepth) throw Error("Missing GPU child record");
}
