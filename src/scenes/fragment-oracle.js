// Independent double-precision geometry from frozen GPU samples. No state
// updates and no substitute for either the GPU solver or its transfer gate.
const xyz = [0, 1, 2];
const dot = (a, b) => a.reduce((s, x, k) => s + x * b[k], 0);
const f = Math.fround;
export function closestOctant(point, centre, r, bits) {
  const sign = centre.map((_, i) => (bits & (1 << i) ? 1 : -1));
  const origin = centre.map((x, i) => x - r * sign[i]);
  const positive = point.map((x, i) =>
    sign[i] * (x - origin[i]) > 0 ? x - origin[i] : 0,
  );
  const scale = Math.max(1, Math.hypot(...positive) / (2 * r));
  return origin.map((x, i) => x + positive[i] / scale);
}
export function sphereWitness(a, b) {
  const d = b.p.map((x, k) => x - a.p[k]);
  const distance = Math.hypot(...d),
    normal = d.map((x) => x / Math.max(distance, 1e-7));
  const depth = Math.max(0, a.r + b.r - distance);
  const rate = dot(
    b.v.map((x, k) => x - a.v[k]),
    normal,
  );
  const impulse =
    depth > 0
      ? Math.max(0, 0.15 * 1920 * depth - rate) / (1 / a.m + 1 / b.m)
      : 0;
  return { depth, normal, rate, impulse };
}
function ball(b, j) {
  return {
    p: xyz.map((k) => b[j + k]),
    v: xyz.map((k) => b[j + 4 + k]),
    r: b[j + 3],
    m: b[j + 7],
  };
}
function cell(c, a, i, shift) {
  return {
    p: xyz.map((k) => f(f(c.p[k]) + f(a[32 * i + k] + (k ? 0 : shift)))),
    v: xyz.map((k) => f(a[32 * i + 4 + k] + (k ? 0 : 10))),
    r: f(c.r),
    m: f(c.m),
  };
}
export function transferOracle(mesh, step, state, next, old, b) {
  const {
    cells,
    rig: {
      cabin: { first, parent },
    },
  } = mesh;
  const log = mesh.fragments.transfer;
  const secondary = ball(old, 32);
  const shift = f(10 * f(f(1 / 1920) * state[7]));
  const events = [];
  for (let i = 0; i < cells.length; i++) {
    if (
      (i === parent && state[32 * i + 3] < 0) ||
      (i >= first && state[32 * i + 3] === 0)
    )
      continue;
    log.tested++;
    const c = cells[i];
    const reach = secondary.r + c.r + 0.00001;
    if (
      Math.abs(f(f(c.p[0]) + f(state[32 * i] + shift)) - secondary.p[0]) >
        reach ||
      Math.abs(f(f(c.p[2]) + state[32 * i + 2]) - secondary.p[2]) > reach
    )
      continue;
    const body = cell(c, state, i, shift);
    const sphere = sphereWitness(body, secondary);
    let octant = null;
    if (i >= first) {
      const q = closestOctant(secondary.p, body.p, body.r, i - first);
      octant = mesh.rig.cabin.clipped
        ? ballOctant(body, secondary, i - first)
        : sphereWitness({ ...body, p: q, r: 0 }, secondary);
    }
    const w = (mesh.rig.cabin.strike && octant) || sphere;
    if (w.impulse > 0)
      events.push({
        id: c.id,
        material: c.material,
        body,
        sphereDepth: sphere.depth,
        octantDepth: octant?.depth ?? null,
        ...w,
        cellHits: next[i * 32 + 31] - state[i * 32 + 31],
      });
  }
  const count = b[52] - old[52];
  if (count !== events.length || events.some((e) => e.cellHits < 1))
    throw Error("Secondary impulse count disagreement at " + step);
  log.steps++;
  if (!count) return;
  const pair = sphereWitness(ball(old, 0), secondary);
  const expected = xyz.map((k) =>
    events.reduce((s, e) => s + e.normal[k] * e.impulse, 0),
  );
  // Subtract both support/gravity impulse and any independent sphere
  // collision. This reads the actual momentum change, not the hit ledger.
  const observed = xyz.map(
    (k) =>
      secondary.m * (b[36 + k] - old[36 + k]) -
      (b[48 + k] - old[48 + k]) -
      pair.impulse * pair.normal[k],
  );
  const error = Math.hypot(...observed.map((x, k) => x - expected[k]));
  if (!Number.isFinite(error) || error > 0.001)
    throw Error(
      "Secondary momentum disagreement at " + step + " (" + error + ")",
    );
  log.hits += count;
  log.maxError = Math.max(log.maxError, error);
  log.records.push({ step, secondary, events, expected, observed, error });
}

// A distinct positive experiment requires all witnessed impulses to be
// from released debris, with an earlier primary-to-secondary collision.
export function verifyStrikeReport(report) {
  const { transfer: t, trace } = report;
  const first = t.records[0],
    last = trace.at(-1);
  if (
    t.steps !== 7680 ||
    trace.length !== 240 ||
    !first ||
    t.hits !== last.secondaryShellHits ||
    !trace.some(
      (row) => row.ticks * 16 < first.step && row.secondaryPairHits > 0,
    ) ||
    !(t.maxError <= 0.001) ||
    t.hits !== t.records.reduce((n, r) => n + r.events.length, 0) ||
    t.records.some(
      (r) =>
        r.step <= report.birth.substep ||
        !r.events.length ||
        r.events.some(
          (e) =>
            !Number.isInteger(e.id) ||
            e.id < 282 ||
            e.id > 289 ||
            e.material !== "micro" ||
            !(e.octantDepth > 0 && e.impulse > 0 && e.cellHits > 0),
        ),
    ) ||
    first.events[0].id !== 288 ||
    !(first.events[0].rate < 0)
  )
    throw Object.assign(
      Error("Expected independently verified debris strike"),
      { fragmentEvidence: { ...report, accepted: false } },
    );
  return report;
}

export function ballOctant(a, b, bits) {
  const sign = xyz.map((k) => (bits & (1 << k) ? 1 : -1));
  const local = xyz.map((k) => (b.p[k] - a.p[k]) * sign[k] + a.r);
  const len = Math.hypot(...local),
    cap = 2 * a.r - len;
  if (Math.min(...local, cap) < 0) {
    const p = closestOctant(b.p, a.p, a.r, bits);
    return {
      ...sphereWitness({ ...a, p, r: 0 }, b),
      gap: Math.hypot(...p.map((x, k) => x - b.p[k])) - b.r,
    };
  }
  const exit = Math.min(cap, ...local),
    axis = local.indexOf(exit);
  const normal = xyz.map((k) =>
    axis < 0 ? (sign[k] * local[k]) / len : k === axis ? -sign[k] : 0,
  );
  const depth = b.r + exit,
    rate = dot(
      b.v.map((x, k) => x - a.v[k]),
      normal,
    );
  return {
    gap: -depth,
    depth,
    normal,
    rate,
    impulse: Math.max(0, 0.15 * 1920 * depth - rate) / (1 / a.m + 1 / b.m),
  };
}
