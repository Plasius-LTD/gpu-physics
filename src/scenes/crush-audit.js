// Mapped diagnostics only. Never feed pose estimates back into the integrator.
export function sampleCrush(
  { parts, edges, deck, wall, props, rubble, cabin },
  f,
) {
  const sub = (a, b) => [0, 1, 2].map((j) => f[20 * a + j] - f[20 * b + j]);
  const axis = sub(32, 12),
    span = Math.hypot(...axis);
  const project = (a, b) =>
    sub(a, b).reduce((s, x, j) => s + x * axis[j], 0) / span;
  const nose =
    [0, 1, 2, 3, 4].reduce((s, i) => s + project(45 + i, 30 + i), 0) / 5;
  const { front, rear } = cabin.planes;
  const intrusion = parts[front].p[0] - parts[rear].p[0] - project(front, rear);
  let mass = 0,
    x = 0,
    v = 0,
    vehicleJ = 0,
    wallJ = 0,
    rubbleJ = 0,
    plasticJ = 0,
    yields = 0,
    tears = 0,
    railSet = 0;
  for (const [i, b] of parts.entries()) {
    const k = 20 * i,
      m = f[k + 3];
    if (!m) continue;
    let j = 0;
    for (let n = 0; n < 3; n++)
      j += m * (0.5 * f[k + 4 + n] ** 2 + 0.2 * b.r ** 2 * f[k + 16 + n] ** 2);
    if (i < deck) {
      mass += m;
      x += m * f[k];
      v += m * f[k + 4];
      vehicleJ += j;
    }
    if (i >= wall && i < props) wallJ += j;
    if (i >= rubble) rubbleJ += j;
  }
  for (const [i, e] of edges.entries()) {
    const k = 20 * parts.length + 16 * i + 12;
    if (e.a >= 30 && e.a < 45 && e.b === e.a + 5) {
      if (f[k] === -1) railSet = null;
      else if (railSet !== null) railSet -= f[k] / 5;
    }
    if (e.fold) {
      plasticJ += f[k + 2];
      if (f[k + 2] > 0) yields++;
    } else if (e.kind === "crush" && f[k + 2] > 0) yields++;
    if (e.a < 191 && e.b < 191 && f[k] === -1) tears++;
  }
  return {
    railSet,
    nose,
    intrusion,
    vehicleJ,
    wallJ,
    rubbleJ,
    mass,
    x: x / mass,
    v: v / mass,
    plasticJ,
    yields,
    tears,
  };
}
export function assessCrush({ rows, model }) {
  if (
    rows.length !== 121 ||
    rows.some((r, i) => r.frame !== i || !r.crush) ||
    model.probe ||
    model.overload ||
    model.strikeTarget
  )
    throw Error("Need mapped vehicle impact");
  const a = rows.map((r) => r.crush),
    first = a[0],
    last = a.at(-1),
    hit = rows.findIndex((r) => r.hits);
  if (hit < 1) throw Error("Missing wall contact");
  const stop = a.findIndex((s, i) => i >= hit && s.v <= 0);
  const peak = (fn) => Math.max(...a.map(fn));
  const out = {
    mass: first.mass,
    permanentRailSet: last.railSet,
    incidentJ: first.vehicleJ,
    nose: first.nose,
    peakCrush: peak((s) => first.nose - s.nose),
    endCrush: first.nose - last.nose,
    peakIntrusion: peak((s) => s.intrusion - first.intrusion),
    peakWallAndRubbleJ: peak((s) => s.wallJ + s.rubbleJ),
    peakRubbleJ: peak((s) => s.rubbleJ),
    endVehicleJ: last.vehicleJ,
    netMechanicalLossJ: (rows[0].energy - rows.at(-1).energy) * first.vehicleJ,
    peakDecel: peak((s, i) => (i ? (a[i - 1].v - s.v) * 60 : 0)),
    exitSpeed: last.v,
    travelFromHit: last.x - a[hit - 1].x,
    firstStop: stop < 0 ? null : a[stop].x - a[hit - 1].x,
    plasticJ: model.support === "fold" ? last.plasticJ : null,
    yields: last.yields,
    tears: last.tears,
    normalImpulse: rows.at(-1).normalImpulse,
  };
  if (!Object.values(out).every((x) => x === null || Number.isFinite(x)))
    throw Error("Invalid crush measurement");
  return out;
}

// Performance-independent acceptance for this lightweight fixture.
// Require real work and retained deformation, not just brief elastic deflection.
export function verifyCrush(ramp, baseline) {
  if (
    ramp.length !== 3 ||
    ramp.some(
      (r, i) =>
        r.model.support !== "fold" || r.summary.speed !== [1.5, 6, 12][i],
    ) ||
    baseline.model.support !== "truss" ||
    baseline.summary.speed !== 12
  )
    throw Error("Need folding ramp and heavy truss control");
  const [a, b, c, ref] = [...ramp, baseline].map(assessCrush);
  for (const r of ramp) {
    let work = 0;
    for (const { crush: s, hits } of r.rows) {
      if (
        s.plasticJ < work ||
        (!hits && s.plasticJ > 0) ||
        Math.abs(s.mass - ref.mass) > 0.001
      )
        throw Error("Invalid folding history");
      work = s.plasticJ;
    }
  }
  if (a.yields || a.tears || a.plasticJ || Math.abs(a.endCrush) > 0.03)
    throw Error("Gentle load damage");
  if (!(
    c.plasticJ > b.plasticJ &&
    b.plasticJ > 0 &&
    c.plasticJ > 0.05 * c.incidentJ &&
    c.plasticJ <= c.netMechanicalLossJ &&
    c.peakCrush > b.peakCrush &&
    b.peakCrush > a.peakCrush &&
    c.endCrush > ref.endCrush + 0.08 &&
    c.permanentRailSet > 0.05
  ))
    throw Error("Missing progressive crush");
  return true;
}
