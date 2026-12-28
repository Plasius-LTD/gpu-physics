// C5 crash geometry and independent diagnostics. Audits never move particles.
export const DT = 1 / 120;
export const BARRIER = { lo: [3.5, 0, -2.65], hi: [4.15, 2.5, 2.65] };
export const GROUP = { CAR: 1, DUMMY: 2, DEBRIS: 3, PROP: 4 };
function rng(s) {
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
export function body(p, v, r, m, group, elastic = 0.25, shape = 0, floor = 0) {
  return { p: [...p], v: [...v], r, m, group, elastic, shape, floor };
}
export function makeScene(speed = 10, belt = false, { mountScale = 1, materialScale = 1 } = {}) {
  const particles = [],
    bonds = [],
    faces = [],
    wheels = [],
    dummyLinks = [],
    fragments = [],
    props = [],
    car = [],
    dummy = [],
    voxels = [],
    floorIds = [],
    frontIds = [],
    referenceIds = [],
    coreIds = [],
    panels = [],
    subdivision = [],
    microIds = [],
    cells = new Map();
  const offset = -7.1,
    v = [speed, 0, 0],
    random = rng(6152);
  function add(p, r, m, group, elastic = 0.25, vel = v, shape = 0, floor = 0) {
    const id = particles.length;
    particles.push(
      body([p[0] + (group === 4 ? 0 : offset), p[1], p[2]], vel, r, m, group, elastic, shape, floor),
    );
    if (group === 1) car.push(id);
    if (group === 2) dummy.push(id);
    if (shape) voxels.push(id);
    if (floor) floorIds.push(id);
    return id;
  }
  const edgeKeys = new Set();
  function bond(a, b, k = 0.95, kind = 0, limit = 0, capsuleRadius = 0) {
    if (a === b) return;
    const key = Math.min(a, b) + ":" + Math.max(a, b);
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    const rest = Math.hypot(...particles[a].p.map((x, i) => x - particles[b].p[i]));
    bonds.push({ a, b, rest, k, kind, limit, capsuleRadius });
  }
  // 10 x 5 occupied cells form a real load-bearing floor. The identical AABBs
  // are rendered and used as collision geometry. Side/front cells build the chassis.
  const spacing = 0.4,
    half = 0.209;
  function cell(x, y, z, material = "core", support = 0) {
    const key = [x, y, z].join(",");
    if (cells.has(key)) return cells.get(key).id;
    const id = add(
      [-1.8 + x * spacing, 0.62 + y * spacing, -0.8 + z * spacing],
      half,
      material === "crush" ? 1.2 : 4,
      1,
      0.1,
      v,
      1,
      support,
    );
    particles[id].material = material;
    if (x <= 6) coreIds.push(id);
    cells.set(key, { id, x, y, z, material });
    if (x === 9) frontIds.push(id);
    if (x === 6) referenceIds.push(id);
    return id;
  }
  for (let x = 0; x < 10; x++) for (let z = 0; z < 5; z++) cell(x, 0, z, x >= 7 ? "crush" : "floor", 1);
  for (let x = 0; x < 10; x++) for (const z of [0, 4]) cell(x, 1, z, x >= 7 ? "crush" : "side");
  for (const x of [0, 1, 7, 8, 9]) for (let z = 1; z < 4; z++) cell(x, 1, z, x >= 7 ? "crush" : "rear");
  for (const x of [8, 9]) for (let z = 0; z < 5; z++) cell(x, 2, z, "crush");
  // Seat slab immediately above the floor (solid collision voxels).
  for (const x of [3, 4]) for (const z of [1, 2, 3]) cell(x, 1, z, "seat", 2);
  for (const z of [1, 2, 3]) cell(2, 2, z, "seatback");
  // Closed passenger cell: structural door and window volume, roof,
  // rear bulkhead and dashboard/firewall. All are real bonded voxels.
  // The cutaway only changes opacity, never collision.
  for (let x = 2; x <= 6; x++)
    for (let y = 2; y <= 4; y++) for (const z of [0, 4]) cell(x, y, z, "side");
  for (const x of [1, 6])
    for (let y = 1; y <= 4; y++)
      for (let z = 1; z <= 3; z++) cell(x, y, z, x === 1 ? "rear" : "dashboard");
  for (let x = 1; x <= 6; x++) for (let z = 0; z < 5; z++) cell(x, 5, z, "roof");
  for (let y = 2; y <= 4; y++) for (const z of [0, 4]) cell(1, y, z, "side");
  const values = [...cells.values()];
  for (let i = 0; i < values.length; i++)
    for (let j = i + 1; j < values.length; j++) {
      const a = values[i],
        b = values[j],
        dx = Math.abs(a.x - b.x),
        dy = Math.abs(a.y - b.y),
        dz = Math.abs(a.z - b.z);
      if (Math.max(dx, dy, dz) > 1 || dx + dy + dz > 2) continue;
      const crush = dx > 0 && Math.max(a.x, b.x) >= 7;
      bond(a.id, b.id, crush ? 0.95 : 0.99, crush ? 2 : 0, crush ? 0.055 : 0);
    }
  for (const [x, z] of [
    [-1.36, -1.03],
    [-1.36, 1.03],
    [1.16, -1.03],
    [1.16, 1.03],
  ]) {
    const id = add([x, 0.42, z], 0.4, 3, 1, 0.1);
    wheels.push(id);
    const near = values
      .filter((c) => c.y === 0)
      .map((c) => ({
        id: c.id,
        d: Math.hypot(...particles[c.id].p.map((p, k) => p - particles[id].p[k])),
      }))
      .sort((a, b) => a.d - b.d);
    for (const a of near.slice(0, 4)) bond(id, a.id, 0.98);
  }
  const nodes = {
    pelvis: add([-0.48, 1.45, 0.12], 0.21, 2.2, 2, 0.12),
    chest: add([-0.55, 1.85, 0.12], 0.22, 2.5, 2, 0.12),
    head: add([-0.55, 2.16, 0.12], 0.23, 1.4, 2, 0.18),
    shoulderL: add([-0.6, 1.82, -0.12], 0.12, 0.65, 2),
    shoulderR: add([-0.6, 1.82, 0.36], 0.12, 0.65, 2),
    elbowL: add([-0.18, 1.63, -0.13], 0.125, 0.7, 2),
    elbowR: add([-0.18, 1.63, 0.37], 0.125, 0.7, 2),
    handL: add([0.14, 1.82, -0.13], 0.12, 0.45, 2),
    handR: add([0.14, 1.82, 0.37], 0.12, 0.45, 2),
    hipL: add([-0.46, 1.39, -0.03], 0.12, 0.65, 2),
    hipR: add([-0.46, 1.39, 0.27], 0.12, 0.65, 2),
    kneeL: add([0.19, 1.34, -0.03], 0.15, 0.9, 2),
    kneeR: add([0.19, 1.34, 0.27], 0.15, 0.9, 2),
    footL: add([0.22, 1.02, -0.03], 0.135, 0.6, 2),
    footR: add([0.22, 1.02, 0.27], 0.135, 0.6, 2),
  };
  const connect = (a, b, visible = true, k = 0.995) => {
    const r = visible ? Math.min(particles[nodes[a]].r, particles[nodes[b]].r) * 0.85 : 0;
    bond(nodes[a], nodes[b], k, 0, 0, r);
    if (visible) dummyLinks.push([nodes[a], nodes[b], r]);
  };
  for (const [a, b, visible] of [
    ["pelvis", "chest", true],
    ["chest", "head", true],
    ["chest", "shoulderL", true],
    ["chest", "shoulderR", true],
    ["shoulderL", "shoulderR", false],
    ["shoulderL", "elbowL", true],
    ["shoulderR", "elbowR", true],
    ["elbowL", "handL", true],
    ["elbowR", "handR", true],
    ["pelvis", "hipL", true],
    ["pelvis", "hipR", true],
    ["hipL", "hipR", false],
    ["hipL", "kneeL", true],
    ["hipR", "kneeR", true],
    ["kneeL", "footL", true],
    ["kneeR", "footR", true],
    ["chest", "hipL", false],
    ["chest", "hipR", false],
  ])
    connect(a, b, visible);
  // Six-point rigid torso/pelvis frame: a complete distance graph,
  // whose rest distances are solved together (not tethered to world).
  const torsoIds = ["pelvis", "chest", "shoulderL", "shoulderR", "hipL", "hipR"].map((n) => nodes[n]);
  for (let i = 0; i < torsoIds.length; i++)
    for (let j = i + 1; j < torsoIds.length; j++) bond(torsoIds[i], torsoIds[j], 0.999, 0);
  const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0),
    sub = (a, b) => a.map((x, i) => x - b[i]),
    norm = (a) => a.map((x) => x / Math.hypot(...a));
  const cosine = (a, b, c) =>
    dot(norm(sub(particles[a].p, particles[b].p)), norm(sub(particles[c].p, particles[b].p)));
  const rad = (d) => (d * Math.PI) / 180,
    angles = [],
    hinges = [];
  // These are tunable mechanical dummy limits, not biological injury
  // thresholds. Angle is interior a-b-c; spring is the per-iteration
  // positional compliance towards the mechanical rest setting.
  function angle(name, a, b, c, min, max, spring) {
    const ids = [a, b, c].map((n) => nodes[n]);
    angles.push({
      name,
      ids,
      min,
      max,
      restCos: cosine(...ids),
      loCos: Math.cos(rad(max)),
      hiCos: Math.cos(rad(min)),
      spring,
    });
  }
  for (const side of ["L", "R"]) {
    angle("elbow" + side, "shoulder" + side, "elbow" + side, "hand" + side, 75, 165, 0.045);
    angle("knee" + side, "hip" + side, "knee" + side, "foot" + side, 65, 155, 0.045);
    angle("shoulder" + side, "hip" + side, "shoulder" + side, "elbow" + side, 20, 100, 0.025);
    angle("hip" + side, "shoulder" + side, "hip" + side, "knee" + side, 80, 150, 0.035);
  }
  angle("neck", "pelvis", "chest", "head", 150, 178, 0.06);
  // Constrain upper and lower hinge segments in relation to their
  // moving shoulder/pelvis transverse axis. All endpoints are dynamic.
  function hinge(name, a, b, l, r, tolerance) {
    const ids = [a, b, l, r].map((n) => nodes[n]);
    const [A, B, L, R] = ids.map((i) => particles[i].p),
      rest = dot(norm(sub(B, A)), norm(sub(R, L)));
    hinges.push({
      name,
      ids,
      rest,
      lo: Math.max(-0.95, rest - tolerance),
      hi: Math.min(0.95, rest + tolerance),
    });
  }
  for (const side of ["L", "R"]) {
    hinge("upper arm " + side, "shoulder" + side, "elbow" + side, "shoulderL", "shoulderR", 0.24);
    hinge("forearm " + side, "elbow" + side, "hand" + side, "shoulderL", "shoulderR", 0.24);
    hinge("thigh " + side, "hip" + side, "knee" + side, "hipL", "hipR", 0.18);
    hinge("shin " + side, "knee" + side, "foot" + side, "hipL", "hipR", 0.18);
  }
  // Temporary seat anchor, or optional non-breakable restraint.
  const seats = values
    .filter((c) => c.material === "seat")
    .map((c) => c.id)
    .sort(
      (a, b) =>
        Math.hypot(...particles[a].p.map((p, k) => p - particles[nodes.pelvis].p[k])) -
        Math.hypot(...particles[b].p.map((p, k) => p - particles[nodes.pelvis].p[k])),
    );
  if (belt) for (const a of seats.slice(0, 2)) bond(nodes.pelvis, a, 0.76, 0);
  if (belt) bond(nodes.chest, seats[0], 0.8);
  // Eight cohesive three-voxel panels. Two mount bonds connect each
  // panel to the chassis. Internal material bonds are independent and
  // stronger by default; a detached chunk can remain intact or split later.
  for (let p = 0; p < 8; p++) {
    const ids = [];
    for (let q = 0; q < 3; q++) {
      let x, y, z;
      if (p < 4) {
        x = 2.14;
        y = 0.62 + Math.floor(p / 2) * 0.42;
        z = (p % 2 ? 0.49 : -0.49) + (q - 1) * 0.245;
      } else {
        const side = p % 2 ? 1 : -1;
        x = (p < 6 ? 0.77 : 1.44) + (q - 1) * 0.245;
        y = 1.22;
        z = side * 1.12;
      }
      const id = add([x, y, z], 0.115, 0.28, 3, 0.43, v, 1, 0);
      particles[id].material = "fragment";
      particles[id].panel = p;
      fragments.push(id);
      ids.push(id);
    }
    // Lower service cover uses the side-panel material with lighter clips.
    // The opposite panel remains brittle. All bonds use the same load law.
    const serviceCover = p === 0;
    const clip = (serviceCover ? 0.06 : 0.11) * mountScale;
    const cohesion = (serviceCover ? 0.32 : p < 2 ? 0.1 : p < 4 ? 0.16 : 0.32) * materialScale;
    bond(ids[0], ids[1], 0.98, 3, cohesion);
    bond(ids[1], ids[2], 0.98, 3, cohesion);
    // A second internal link is omitted deliberately: material cracks can
    // split into a two-cell chunk plus a single voxel, or three singles.
    for (const id of [ids[0], ids[2]]) {
      const near = values
        .filter((c) => c.material === "crush" || c.material === "side")
        .map((c) => ({
          j: c.id,
          d: Math.hypot(...particles[c.id].p.map((p, k) => p - particles[id].p[k])),
        }))
        .sort((a, b) => a.d - b.d);
      bond(id, near[0].j, 0.96, 1, clip);
    }
    panels.push(ids);
    if (p < 4)
      for (const parent of ids)
        subdivision.push({ parent, threshold: (p < 2 ? 0.16 : 0.26) * materialScale, children: [] });
  }
  for (const [x, y, z, r] of [
    [2.35, 0.32, 1.15, 0.32],
    [2.4, 0.3, -1.18, 0.3],
    [3.1, 0.3, 1.84, 0.3],
    [3.05, 0.32, -1.86, 0.32],
    [1.1, 0.28, 2.08, 0.28],
    [1.3, 0.28, -2.2, 0.28],
    [5.3, 0.28, 3.0, 0.28],
    [5.35, 0.31, -3.0, 0.31],
  ])
    props.push(add([x, y, z], r, 0.65, 4, 0.43, [0, 0, 0]));
  // Children occupy no volume until their parent actually fractures. Each
  // eligible brittle voxel has eight half-edge children, preallocated
  // inactive to avoid GPU allocation in the collision loop.
  for (const item of subdivision) {
    const parent = particles[item.parent];
    for (let k = 0; k < 8; k++) {
      const id = particles.length;
      const child = body(parent.p, parent.v, parent.r * 0.5, parent.m / 8, 0, parent.elastic, 1, 0);
      child.material = "micro";
      child.parent = item.parent;
      particles.push(child);
      voxels.push(id);
      microIds.push(id);
      item.children.push(id);
    }
  }
  const floorGrid = Array.from({ length: 10 }, (_, x) =>
    Array.from({ length: 5 }, (_, z) => cells.get([x, 0, z].join(",")).id),
  );
  const at = (x, y, z) => cells.get([x, y, z].join(",")).id;
  const cabin = {
    rear: at(1, 3, 2),
    front: at(6, 3, 2),
    left: at(4, 3, 0),
    right: at(4, 3, 4),
    floor: at(4, 0, 2),
    roof: at(4, 5, 2),
    axisX: [at(2, 0, 2), at(6, 0, 2)],
    axisZ: [at(4, 0, 0), at(4, 0, 4)],
  };
  return {
    cabin,
    torsoIds,
    angles,
    hinges,
    particles,
    bonds,
    faces,
    wheels,
    dummyLinks,
    fragments,
    props,
    car,
    dummy,
    nodes,
    belt,
    speed,
    voxels,
    floorIds,
    frontIds,
    referenceIds,
    floorGrid,
    coreIds,
    panels,
    mountScale,
    materialScale,
    subdivision,
    microIds,
  };
}
export function fragmentComponents(scene, state) {
  const frags = new Set(
      [...(scene.fragments ?? []), ...(scene.microIds ?? [])].filter(
        (id) => state.bodies[id]?.group === 3,
      ),
    ),
    adj = new Map([...frags].map((i) => [i, []])),
    mounted = new Set();
  scene.bonds.forEach((e, i) => {
    if (!(state.edgeStates[i]?.[1] > 0)) return;
    const a = frags.has(e.a),
      b = frags.has(e.b);
    if (a && b) {
      adj.get(e.a).push(e.b);
      adj.get(e.b).push(e.a);
    } else if (a && state.bodies[e.b].group === 1) mounted.add(e.a);
    else if (b && state.bodies[e.a].group === 1) mounted.add(e.b);
  });
  const seen = new Set(),
    parts = [],
    free = new Set();
  for (const id of frags) {
    if (seen.has(id)) continue;
    const stack = [id];
    seen.add(id);
    const ids = [];
    let attached = false;
    while (stack.length) {
      const x = stack.pop();
      ids.push(x);
      attached ||= mounted.has(x);
      for (const y of adj.get(x) ?? [])
        if (!seen.has(y)) {
          seen.add(y);
          stack.push(y);
        }
    }
    if (!attached) for (const x of ids) free.add(x);
    parts.push({ ids, attached });
  }
  return {
    parts,
    free,
    chunks: parts.filter((p) => !p.attached && p.ids.length > 1).length,
    singles: parts.filter((p) => !p.attached && p.ids.length === 1).length,
    detachedIntactPanels: (scene.panels ?? []).filter((panel) =>
      parts.some(
        (p) => !p.attached && p.ids.length === panel.length && panel.every((x) => p.ids.includes(x)),
      ),
    ).length,
  };
}
export function audit(scene, state) {
  const { bodies, edgeStates } = state;
  const total = {
    finite: true,
    broken: 0,
    crumpled: 0,
    maxJointError: 0,
    fragmentsFree: 0,
    barrierHits: 0,
    floorHits: 0,
    pairHits: 0,
    debrisObjectHits: 0,
    debrisFloorHits: 0,
    propDisplacement: 0,
    maxDebrisSpeed: 0,
    carSpeed: 0,
    mountFailures: 0,
    materialFailures: 0,
    detachedChunks: 0,
    looseVoxels: 0,
    detachedIntactPanels: 0,
    coreMaxStrain: 0,
    coreRmsStrain: 0,
    subdividedParents: 0,
    microFragments: 0,
    activeBodies: 0,
    activeDebris: 0,
    floorSupports: 0,
    maxFloorOverlap: 0,
    maxBelowFloor: 0,
    crushDistance: 0,
  };
  for (let i = 0; i < bodies.length; i++) {
    const b = bodies[i];
    if (b.group !== 0) total.activeBodies++;
    if (b.group === 3) total.activeDebris++;
    total.finite &&= [...b.p, ...b.v].every(Number.isFinite);
    if (b.group === 2 && b.measure) {
      total.floorSupports += b.measure[0];
      total.maxFloorOverlap = Math.max(total.maxFloorOverlap, b.measure[1]);
      total.maxBelowFloor = Math.max(total.maxBelowFloor, b.measure[2]);
    }
    total.barrierHits += b.hits[0];
    total.floorHits += b.hits[1];
    total.pairHits += b.hits[2];
    total.debrisObjectHits += b.hits[3];
    if (b.group === 3 || scene.particles[i].group === 3) {
      total.debrisFloorHits += b.hits[1];
      total.maxDebrisSpeed = Math.max(total.maxDebrisSpeed, Math.hypot(...b.v));
    }
    if (b.group === 4)
      total.propDisplacement = Math.max(
        total.propDisplacement,
        Math.hypot(...b.p.map((p, k) => p - scene.particles[i].p[k])),
      );
    if (b.group === 1) total.carSpeed += b.v[0] / scene.car.length;
  }
  const core = new Set(scene.coreIds ?? []);
  let strainSquares = 0,
    coreLinks = 0;
  scene.bonds.forEach((e, i) => {
    const s = edgeStates[i];
    if (core.has(e.a) && core.has(e.b)) {
      const len = Math.hypot(...bodies[e.a].p.map((x, k) => x - bodies[e.b].p[k]));
      const strain = Math.abs(len - e.rest) / e.rest;
      total.coreMaxStrain = Math.max(total.coreMaxStrain, strain);
      strainSquares += strain * strain;
      coreLinks++;
    }
    total.finite &&= s.every(Number.isFinite);
    if (s[1] === 0) {
      total.broken++;
      if (e.kind === 3) total.materialFailures++;
      if (e.kind === 1 && (bodies[e.a].group === 3 || bodies[e.b].group === 3)) total.mountFailures++;
    }
    if (e.kind === 2 && s[0] < e.rest * 0.95) total.crumpled++;
    if (bodies[e.a].group === 2 && bodies[e.b].group === 2) {
      const d = Math.hypot(...bodies[e.a].p.map((p, k) => p - bodies[e.b].p[k]));
      total.maxJointError = Math.max(total.maxJointError, Math.abs(d - e.rest) / e.rest);
    }
  });
  const components = fragmentComponents(scene, state);
  total.fragmentsFree = components.free.size;
  total.detachedChunks = components.chunks;
  total.looseVoxels = components.singles;
  total.detachedIntactPanels = components.detachedIntactPanels;
  total.subdividedParents = (scene.subdivision ?? []).filter(
    (q) => state.bodies[q.parent].group === 0,
  ).length;
  total.microFragments = (scene.microIds ?? []).filter((q) => state.bodies[q].group === 3).length;
  total.coreRmsStrain = Math.sqrt(strainSquares / Math.max(coreLinks, 1));
  const avg = (ids, bs) =>
    [0, 1, 2].map((k) => ids.reduce((sum, i) => sum + bs[i].p[k], 0) / Math.max(ids.length, 1));
  const length = (bs) =>
    Math.hypot(...avg(scene.frontIds, bs).map((p, k) => p - avg(scene.referenceIds, bs)[k]));
  if (scene.frontIds?.length)
    total.crushDistance = Math.max(0, length(scene.particles) - length(bodies));
  total.sampledBelowFloor = 0;
  total.sampledFloorOverlap = 0;
  total.sampledEnvelopeBelow = 0;
  for (const id of scene.dummy ?? []) {
    const b = bodies[id];
    for (const j of scene.floorIds ?? []) {
      const c = bodies[j];
      if (c.floor !== 1) continue;
      if (Math.abs(b.p[0] - c.p[0]) <= c.r && Math.abs(b.p[2] - c.p[2]) <= c.r) {
        total.sampledBelowFloor = Math.max(total.sampledBelowFloor, c.p[1] + c.r - b.p[1]);
        total.sampledFloorOverlap = Math.max(total.sampledFloorOverlap, c.p[1] + c.r + b.r - b.p[1]);
      }
    }
  }

  // Independent coverage check over the connected floor footprint, including
  // cell seams: interpolate the top of adjacent voxel centres in x/z.
  // This is diagnostic only; it never moves particles.
  if (scene.floorGrid) {
    const triHeight = (P, A, B, C) => {
      const u = B.p[0] - A.p[0],
        v = B.p[2] - A.p[2],
        r = C.p[0] - A.p[0],
        s = C.p[2] - A.p[2],
        dx = P[0] - A.p[0],
        dz = P[2] - A.p[2],
        den = u * s - v * r;
      if (Math.abs(den) < 1e-8) return -Infinity;
      const k = (dx * s - dz * r) / den,
        l = (u * dz - v * dx) / den;
      if (k < -0.0001 || l < -0.0001 || k + l > 1.0001) return -Infinity;
      return (1 - k - l) * (A.p[1] + A.r) + k * (B.p[1] + B.r) + l * (C.p[1] + C.r);
    };
    for (const id of scene.dummy ?? []) {
      const b = bodies[id],
        g = scene.floorGrid;
      let top = -Infinity;
      for (let x = 0; x < g.length - 1; x++)
        for (let z = 0; z < g[x].length - 1; z++) {
          const A = bodies[g[x][z]],
            B = bodies[g[x + 1][z]],
            C = bodies[g[x][z + 1]],
            D = bodies[g[x + 1][z + 1]];
          top = Math.max(top, triHeight(b.p, A, B, C), triHeight(b.p, B, D, C));
        }
      if (Number.isFinite(top))
        total.sampledEnvelopeBelow = Math.max(total.sampledEnvelopeBelow, top - b.p[1]);
    }
  }
  total.cabinEscape = 0;
  total.cabinPenetration = 0;
  total.limbPenetration = 0;
  total.cabinContacts = 0;
  if (scene.cabin) {
    const C = scene.cabin,
      sub = (a, b) => a.map((q, k) => q - b[k]),
      dot = (a, b) => a.reduce((n, q, k) => n + q * b[k], 0),
      norm = (a) => a.map((q) => q / Math.hypot(...a)),
      cross = (a, b) => [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
      ],
      X = norm(sub(bodies[C.axisX[1]].p, bodies[C.axisX[0]].p)),
      Z0 = norm(sub(bodies[C.axisZ[1]].p, bodies[C.axisZ[0]].p)),
      Y = norm(cross(Z0, X)),
      Z = cross(X, Y);
    // Test outside the outer shell (not inner surfaces, which are separately checked for penetration).
    const planes = [
      [C.rear, X, -1],
      [C.front, X, 1],
      [C.left, Z, -1],
      [C.right, Z, 1],
      [C.floor, Y, -1],
      [C.roof, Y, 1],
    ];
    const checkOutside = (p, r) => {
      for (const [id, axis, dir] of planes) {
        const b = bodies[id],
          half = b.r * axis.reduce((t, v) => t + Math.abs(v), 0);
        total.cabinEscape = Math.max(total.cabinEscape, dir * dot(sub(p, b.p), axis) + r - half);
      }
    };
    const vox = scene.coreIds.filter((i) => bodies[i].shape === 1).map((i) => bodies[i]);
    const penetration = (p, r) => {
      let max = 0;
      for (const b of vox) {
        const d = p.map((q, k) => Math.abs(q - b.p[k]) - b.r);
        if (d.some((x) => x > r)) continue;
        const signed = d.every((x) => x <= 0)
          ? Math.max(...d)
          : Math.hypot(...d.map((q) => Math.max(0, q)));
        max = Math.max(max, r - signed);
      }
      return max;
    };
    for (const id of scene.dummy) {
      const b = bodies[id];
      checkOutside(b.p, b.r);
      const v = penetration(b.p, b.r);
      total.cabinPenetration = Math.max(total.cabinPenetration, v);
      if (v > 0.001) total.cabinContacts++;
    }
    for (const [a, b, r] of scene.dummyLinks) {
      const A = bodies[a].p,
        B = bodies[b].p;
      checkOutside(A, r);
      checkOutside(B, r);
      for (let n = 0; n <= 16; n++) {
        const q = A.map((x, k) => x + ((B[k] - x) * n) / 16);
        total.limbPenetration = Math.max(total.limbPenetration, penetration(q, r));
      }
    }
  }
  total.torsoStrain = 0;
  total.angleViolation = 0;
  total.hingeViolation = 0;
  total.maxAngleDeflection = 0;
  total.jointAngles = {};
  if (scene.torsoIds) {
    const q = new Set(scene.torsoIds);
    for (const e of scene.bonds) {
      if (q.has(e.a) && q.has(e.b)) {
        const len = Math.hypot(...bodies[e.a].p.map((x, k) => x - bodies[e.b].p[k]));
        total.torsoStrain = Math.max(total.torsoStrain, Math.abs(len - e.rest) / e.rest);
      }
    }
  }
  for (const a of scene.angles ?? []) {
    const [A, B, C] = a.ids.map((i) => bodies[i].p),
      u = A.map((x, k) => x - B[k]),
      v = C.map((x, k) => x - B[k]);
    const cos = Math.max(
      -1,
      Math.min(1, u.reduce((s, x, k) => s + x * v[k], 0) / (Math.hypot(...u) * Math.hypot(...v))),
    );
    const degrees = (Math.acos(cos) * 180) / Math.PI,
      rest = (Math.acos(a.restCos) * 180) / Math.PI;
    total.jointAngles[a.name] = degrees;
    total.angleViolation = Math.max(total.angleViolation, a.min - degrees, degrees - a.max);
    total.maxAngleDeflection = Math.max(total.maxAngleDeflection, Math.abs(degrees - rest));
  }
  for (const a of scene.hinges ?? []) {
    const [A, B, L, R] = a.ids.map((i) => bodies[i].p),
      u = B.map((x, k) => x - A[k]),
      v = R.map((x, k) => x - L[k]);
    const d = u.reduce((s, x, k) => s + x * v[k], 0) / (Math.hypot(...u) * Math.hypot(...v));
    total.hingeViolation = Math.max(total.hingeViolation, a.lo - d, d - a.hi);
  }
  return total;
}

// Tick zero is the configured state, before the first compute dispatch.
export function initial(scene) {
  return {
    ticks: 0,
    dispatches: 0,
    bodies: scene.particles.map((b) => ({
      ...b,
      p: [...b.p],
      v: [...b.v],
      invMass: 1 / b.m,
      hits: [0, 0, 0, 0],
      measure: [0, 0, 0, 0],
      flags: 0,
    })),
    edgeStates: scene.bonds.map((b) => [b.rest, 1, 0, 0]),
  };
}
