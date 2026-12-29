// Compare physical fields, excluding scheduling counts only. A timing
// run must match the audited direct fixture on the same adapter.
export function matchStrike(proof, run) {
  if (
    !run.stateMatch ||
    run.stateSha256 !== proof.stateSha256 ||
    run.reference !== proof.reference ||
    run.trace.length !== 240 ||
    proof.trace.length !== 240 ||
    JSON.stringify(run.adapter) !== JSON.stringify(proof.adapter)
  )
    throw Error("Strike state or adapter mismatch");
  for (const [j, frame] of proof.trace.entries()) {
    for (const k of Object.keys(frame))
      if (
        k !== "dispatches" &&
        k !== "workgroups" &&
        run.trace[j][k] !== frame[k]
      )
        throw Error("Strike trace mismatch at " + frame.ticks + " on " + k);
  }
}

// Exact interior intersection for two equal, axis-aligned spherical
// octants. Same-facing axes clamp both points to the farther plane.
// On opposed axes minimize the larger squared distance on the segment
// between origins. A shared face is tangency. Ignore <= 1 um f32 noise.
export function octantOverlap(a, b, r, i, j) {
  let d1 = 0,
    d2 = 0,
    span = 0;
  for (let k = 0; k < 3; k++) {
    const u = i & (1 << k) ? 1 : -1,
      v = j & (1 << k) ? 1 : -1;
    const d = (b[k] - a[k]) * u + (1 - u * v) * r;
    if (u === v) {
      if (d > 0) d1 += d * d;
      else d2 += d * d;
    } else {
      if (d <= 0.000001) return false;
      span += d * d;
    }
  }
  const t = span ? Math.min(1, Math.max(0, (span + d2 - d1) / (2 * span))) : 0;
  return (
    Math.max(d1 + t * t * span, d2 + (1 - t) * (1 - t) * span) <
    (2 * r - 0.000001) ** 2
  );
}
export function inspectSiblings(mesh, state, step, bits) {
  const first = mesh.rig.cabin.first;
  const { siblings: s } = mesh.fragments;
  const r = mesh.cells[first].r;
  if (bits !== undefined) {
    if (bits >>> 28 !== 3) throw Error("Missing pair ledger " + step);
    s.pairChecks ??= 0;
    s.detected ??= 0;
    s.boundary ??= 0;
  }
  const centres = mesh.cells
    .slice(first)
    .map((c, k) =>
      c.p.map((x, a) =>
        Math.fround(Math.fround(x) + state[32 * (first + k) + a]),
      ),
    );
  for (let i = 0; i < 8; i++)
    for (let j = i + 1; j < 8; j++) {
      const a = centres[i],
        b = centres[j];
      const distance = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      // Circumscribed cubes separate both shapes when outside this bound.
      if (bits !== undefined) {
        const hit = !!(bits & (1 << ((j * (j - 1)) / 2 + i)));
        s.pairChecks++;
        if (hit) s.detected++;
        if (hit || distance <= 2 * r * Math.sqrt(3)) {
          const actual = octantOverlap(a, b, r, i, j);
          if (hit !== actual) {
            const w = siblingContact(a, b, Math.fround(r), i, j);
            if (Math.abs(w.gap) > 1e-6)
              throw Error(
                "Sibling mask mismatch " +
                  JSON.stringify({ step, i, j, a, b, hit, actual, w }),
              );
            s.boundary++;
          }
        }
      }
      if (distance > 2 * r * Math.sqrt(3)) continue;
      const sphere = distance < 2 * r - 0.000001,
        octant = octantOverlap(a, b, r, i, j);
      if (sphere && octant) s.both++;
      if (sphere !== octant) {
        const field = sphere ? "sphereOnly" : "octantOnly";
        s[field]++;
        s.examples[field] ??= {
          step,
          ids: [mesh.cells[first + i].id, mesh.cells[first + j].id],
          a,
          b,
          r,
        };
      }
    }
}

// Local surface samples for cosmetic orthographic silhouettes only.
// The solver and the independent oracle use the analytic octant.
export function octantSurface(bits, r) {
  const sign = [1, 2, 4].map((bit) => (bits & bit ? 1 : -1));
  const vertices = [sign.map((v) => -v * r)];
  for (let i = 0; i <= 8; i++)
    for (let j = 0; j <= 8; j++) {
      const a = (i * Math.PI) / 16,
        b = (j * Math.PI) / 16;
      const n = [
        Math.cos(a) * Math.cos(b),
        Math.sin(a),
        Math.cos(a) * Math.sin(b),
      ];
      vertices.push(n.map((v, k) => sign[k] * r * (2 * v - 1)));
    }
  return vertices;
}

// Reconstruct the support plane in f64. Intersection is independently
// checked by octantOverlap's minimax feasibility test above.
export function siblingContact(a, b, r, i, j) {
  const s = a.map((_, k) => (i & (1 << k) ? 1 : -1)),
    R = 2 * r;
  const flip = s.map((_, k) => Boolean((i ^ j) & (1 << k)));
  const d = b.map((x, k) => (x - a[k]) * s[k] + (flip[k] ? R : 0));
  const o = d.map((x, k) => (flip[k] ? x : 0));
  const p = d.map((x, k) => Math.max(x - o[k], 0)),
    q = d.map((x, k) => Math.min(x - o[k], 0));
  const A = Math.hypot(...p),
    B = Math.hypot(...q),
    L = Math.hypot(...o);
  const ha = Math.sqrt(Math.max(0, R * R - A * A)),
    hb = Math.sqrt(Math.max(0, R * R - B * B));
  const planes = [];
  for (let k = 0; k < 3; k++)
    if (flip[k]) planes.push([o[k], s.map((_, l) => (l === k ? -1 : 0))]);
  if (A) planes.push([R - A, p.map((x) => x / A)]);
  if (B) planes.push([R - B, q.map((x) => x / B)]);
  if (ha && hb && L) {
    const g = o.map((x, k) => x / L + p[k] / ha + q[k] / hb),
      n = Math.hypot(...g);
    planes.unshift([(ha + hb - L) / n, g.map((x) => x / n)]);
  }
  const [gap, u] = planes.reduce((best, v) => (v[0] < best[0] ? v : best));
  return {
    depth: Math.max(0, gap),
    gap: -gap,
    normal: u.map((x, k) => x * s[k]),
  };
}

export function auditGeometry(input, out) {
  if (!out.every(Number.isFinite) || out.length !== input.length + 24)
    throw Error("Invalid geometry output");
  const impulses = [0.011, 0.009, 0].map((depth, k) => {
    const [x, y, z, d] = out.slice(4 * k, 4 * k + 4);
    if (
      Math.abs(d - depth) > 1e-7 ||
      Math.abs(x + depth * 192) > 1e-5 ||
      y ||
      z ||
      x + 2 * out[12 + 4 * k] ||
      out[13 + 4 * k] ||
      out[14 + 4 * k]
    )
      throw Error("Invalid signed sphere contact " + k);
    return { depth: d, x };
  });
  let hits = 0;
  const a = [0, 0, 0];
  for (let t = 0; t < input.length; t += 4) {
    const b = Array.from(input.slice(t, t + 3)),
      i = input[t + 3] >> 3,
      j = input[t + 3] & 7;
    const actual = out.slice(24 + t, 28 + t),
      d = actual[3];
    if (d > 0 !== octantOverlap(a, b, 0.5, i, j))
      throw Error("Wrong sibling classification " + t);
    if (d > 0) {
      hits++;
      const n = actual.slice(0, 3);
      if (
        Math.abs(Math.hypot(...n) - 1) > 1e-5 ||
        octantOverlap(
          a,
          b.map((v, k) => v + d * n[k]),
          0.5,
          i,
          j,
        )
      )
        throw Error("Sibling normal failed to separate " + t);
    }
  }
  return { impulses, pairs: input.length / 4, hits };
}

// A ball on the positive diagonal intersects the spherical proxy but
// clears the octant's radial cap. Check both kernels on identical inputs.
export function auditProxyControl(values) {
  const expected = 0.6 - 0.27 * Math.sqrt(3);
  if (
    values.length !== 8 ||
    !values.every(Number.isFinite) ||
    !values.slice(0, 3).every((v) => v > 0) ||
    Math.abs(values[3] - expected) > 1e-6 ||
    values.slice(4).some((v) => v !== 0)
  )
    throw Error("Invalid proxy-only control");
  return {
    sphereDepth: values[3],
    clippedDepth: values[7],
    clearance: 0.77 * Math.sqrt(3) - 1.1,
  };
}
