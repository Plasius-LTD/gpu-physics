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
export function transferOracle(mesh, step, state, next, old, b, mask) {
  const {
    cells,
    rig: {
      cabin: { first, parent },
    },
  } = mesh;
  const log = mesh.fragments.transfer;
  const secondary = ball(old, 32);
  const shift = f(10 * f(f(1 / 1920) * state[7]));
  // Freeze the full octet forecast before consulting either post-step buffer.
  const predicted = mesh.fragments.forecast
    ? predictReleased(mesh, state, step, secondary, shift)
    : undefined;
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
  if (
    predicted &&
    (predicted.length !== events.length ||
      predicted.some((p, k) => !sameHit(p, events[k])))
  )
    throw Error("Octant prediction disagreement at " + step);
  const worldJ = mesh.fragments.world
    ? rackOracle(mesh, step, state, old, b, shift, mask)
    : null;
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
      (worldJ ? worldJ[k] : pair.impulse * pair.normal[k]),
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
  return requireStrike(report, 288);
}
function requireStrike(report, expectedFirst) {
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
    first.events[0].id !== expectedFirst ||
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

// Decompose the point distance into the forbidden half-space components
// and excess radial length. No GPU output, pair IDs or contact counters.
export function forecastOctant(a, b, bits) {
  const signs = xyz.map((k) => (bits & (1 << k) ? 1 : -1));
  const relative = xyz.map((k) => b.p[k] - a.p[k]);
  const q = relative.map((x, k) => x * signs[k] + a.r);
  const positive = q.map((x) => Math.max(0, x)),
    length = Math.hypot(...positive);
  const excess = length - 2 * a.r;
  const outside = q.map(
    (x, k) =>
      Math.min(x, 0) + (positive[k] * Math.max(0, excess)) / (length || 1),
  );
  const distance = Math.hypot(...outside);
  const exit = Math.min(...q, -excess);
  const axis = q.indexOf(exit);
  const normal = xyz.map(
    (k) =>
      signs[k] *
      (distance > 0
        ? outside[k] / distance
        : axis < 0
          ? q[k] / length
          : axis === k
            ? -1
            : 0),
  );
  const depth = Math.max(0, b.r - (distance || -exit));
  const rate = dot(
    normal,
    xyz.map((k) => b.v[k] - a.v[k]),
  );
  const impulse =
    depth > 0 ? (Math.max(0, 288 * depth - rate) * a.m * b.m) / (a.m + b.m) : 0;
  return {
    normal,
    depth,
    rate,
    impulse,
    sphereDepth: Math.max(0, a.r + b.r - Math.hypot(...relative)),
  };
}

function predictReleased(mesh, state, step, secondary, shift) {
  const forecast = mesh.fragments.forecast,
    first = mesh.rig.cabin.first;
  const candidates = [];
  for (let i = first; i < mesh.cells.length; i++) {
    if (state[32 * i + 3] === 0) continue;
    const c = mesh.cells[i],
      body = cell(c, state, i, shift);
    const hit = forecastOctant(body, secondary, i - first);
    forecast.checks++;
    if (hit.sphereDepth > 0 && hit.depth === 0) forecast.sphereOnly++;
    if (hit.impulse > 0) candidates.push({ id: c.id, body, ...hit });
  }
  if (!forecast.first && candidates.some((x) => x.rate < 0))
    forecast.first = { step, secondary, candidates };
  return candidates;
}

export function verifyClippedReport(report) {
  const forecast = report.forecast;
  const first = forecast?.first;
  const actual = report.transfer.records[0];
  const n = 7681 - report.birth.substep;
  if (
    report.response !== "clipped" ||
    !actual ||
    !first ||
    first.step !== actual.step ||
    first.candidates.length !== actual.events.length ||
    forecast.checks !== 8 * n ||
    report.siblings.pairChecks !== 28 * n ||
    !(report.siblings.detected > 0) ||
    !report.trace.every(
      (r) =>
        r.cabinEscape === 0 &&
        r.angleViolation === 0 &&
        r.massError <= 1e-6 &&
        r.birthError === 0 &&
        r.momentumError <= 0.001 &&
        r.energyRatio <= 1.025,
    ) ||
    report.trace.at(-1)?.children !== 8 ||
    first.candidates.some((e, k) => !sameHit(e, actual.events[k])) ||
    !first.candidates.some((e) => e.rate < 0)
  )
    throw Object.assign(
      Error("Clipped forecast or physical invariant failed"),
      { fragmentEvidence: { ...report, accepted: false } },
    );
  return requireStrike(report, first.candidates[0].id);
}
function sameHit(p, e) {
  return (
    e &&
    p.id === e.id &&
    p.depth > 0 &&
    Math.abs(p.depth - e.octantDepth) < 1e-7 &&
    Math.abs(p.rate - e.rate) < 1e-6 &&
    Math.abs(p.impulse - e.impulse) < 1e-6 &&
    p.normal.every((x, k) => Math.abs(e.normal[k] - x) < 1e-6)
  );
}

// Derive the entire rigid contact graph from frozen positions. Independent
// of solver ordering and pruning. Subtract floor, gravity and platen
// impulses from the measured momentum of each added body.
export function rackOracle(mesh, step, state, old, next, shift, mask) {
  const report = mesh.fragments.world;
  const bodies = Array.from({ length: old.length / 32 }, (_, i) =>
    ball(old, 32 * i),
  );
  const sum = bodies.map(() => [0, 0, 0]),
    hits = bodies.map(() => 0);
  const add = (j, w, sign = 1) => {
    for (const k of xyz) sum[j][k] += sign * w.normal[k] * w.impulse;
  };
  const note = (a, b, w) => {
    let row = report.pairs.find((p) => p.a === a && p.b === b);
    if (!row) {
      row = {
        a,
        b,
        step,
        hits: 0,
        total: 0,
        peak: 0,
        first: {
          position: bodies[b - 1000].p.map((x,k) => x - bodies[b - 1000].r * w.normal[k]),
          depth: w.depth,
          rate: w.rate,
          normal: w.normal,
          impulse: w.impulse,
        },
      };
      report.pairs.push(row);
    }
    row.hits++;
    row.total += w.impulse;
    row.peak = Math.max(row.peak, w.depth);
  };
  for (let i = 0; i < bodies.length; i++)
    for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i],
        b = bodies[j];
      const seen = !!(mask[i * 2] & (1 << j));
      if (seen !== !!(mask[j * 2] & (1 << i)))
        throw Error("Nonreciprocal pair mask");
      const overlap = !!(mask[2 * i + 1] & (1 << j));
      if (overlap !== !!(mask[2 * j + 1] & (1 << i)) || (seen && !overlap))
        throw Error(
          "Asymmetric rigid geometry " +
            JSON.stringify({ step, i, j, seen, overlap, mask: [...mask] }),
        );
      if (!overlap && Math.abs(a.p[2] - b.p[2]) > a.r + b.r + 0.000001)
        continue;
      const w = sphereWitness(a, b);
      const gap = Math.hypot(...xyz.map((k) => a.p[k] - b.p[k])) - a.r - b.r;
      if (overlap !== gap < 0) {
        if (Math.abs(gap) > 1e-6)
          throw Object.assign(
            Error(
              "Rigid pair geometry mismatch " +
                JSON.stringify({ step, i, j, gap, seen, w }),
            ),
            {
              missingPair: {
                step,
                body: i,
                other: j,
                expected: Number(w.impulse > 0),
                observed: Number(seen),
              },
            },
          );
        report.boundary = (report.boundary ?? 0) + 1;
      }
      if (!overlap) continue;
      // Near the separating velocity threshold the 0.15/dt bias amplifies
      // a single f32 distance ulp. Count sign changes separately, and still
      // check the complete independently predicted force against momentum.
      const bias = 288 * w.depth - w.rate;
      if (seen !== bias > 0) {
        if (Math.abs(bias) > 288 * 1e-6 + 1e-6)
          throw Error("Rigid response sign mismatch " + step);
        report.biasBoundary = (report.biasBoundary ?? 0) + 1;
      }
      w.impulse = Math.max(0, bias) / (1 / a.m + 1 / b.m);
      add(i, w, -1);
      add(j, w);
      if (!seen) continue;
      hits[i]++;
      hits[j]++;
      note(1000 + i, 1000 + j, w);
    }
  const { first, parent } = mesh.rig.cabin;
  for (let j = 0; j < bodies.length; j++) {
    const offset = 32 * j;
    if (next[offset + 21] - old[offset + 21] !== hits[j])
      throw Error("Rigid contact count mismatch " + step + " body " + j);
  }
  for (let j = 2; j < bodies.length; j++) {
    const b = bodies[j],
      offset = 32 * j;
    let direct = 0;
    for (let i = 0; i < mesh.cells.length; i++) {
      const c = mesh.cells[i];
      if (
        (i === parent && state[32 * i + 3] < 0) ||
        (i >= first && state[32 * i + 3] === 0)
      )
        continue;
      if (
        Math.abs(f(f(c.p[2]) + state[32 * i + 2]) - b.p[2]) >
        c.r + b.r + 0.00001
      )
        continue;
      const a = cell(c, state, i, shift),
        w = i < first ? sphereWitness(a, b) : ballOctant(a, b, i - first);
      if (
        !w.impulse ||
        !w.normal.some((x) => Math.abs(x * w.impulse) * 1048576 >= 0.5)
      )
        continue;
      direct++;
      add(j, w);
      note(c.id, 1000 + j, w);
    }
    if (next[offset + 20] - old[offset + 20] !== direct)
      throw Error("Unmatched shell-to-rack contact " + step);
    const residual = Math.hypot(
      ...xyz.map(
        (k) =>
          b.m * (next[offset + 4 + k] - b.v[k]) -
          (next[offset + 16 + k] - old[offset + 16 + k]) -
          sum[j][k],
      ),
    );
    if (!(residual <= 0.001))
      throw Error(
        "Rack impulse imbalance " + JSON.stringify({ step, j, residual }),
      );
    report.maxError = Math.max(report.maxError, residual);
  }
  report.steps++;
  return sum[1];
}
