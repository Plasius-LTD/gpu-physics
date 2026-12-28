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
export function inspectSiblings(mesh, state, step) {
  const first = mesh.rig.cabin.first;
  const { siblings: s } = mesh.fragments;
  const r = mesh.cells[first].r;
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
