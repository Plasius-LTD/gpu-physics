import { makeScene, audit, body, initial, BARRIER, fragmentComponents } from "./crash.js";
import { GPUCrash } from "./crash-gpu.js";
const check = (ok, m) => {
  if (!ok) throw Error(m);
};
const near = (a, b, t = 0.015) => Math.abs(a - b) < t;
export async function proof(conn, { full = true, onProgress = () => {}, onFrame } = {}) {
  const tests = [];
  const mini = async (particles, bonds, opts, ticks = 1) => {
    const s = new GPUCrash(conn, { particles, bonds });
    try {
      return await s.run(ticks, { gravity: 0, barrier: false, ...opts });
    } finally {
      s.destroy();
    }
  };
  const pair = [body([-0.5, 1, 0], [-3, 0, 0], 0.1, 1, 2), body([0.5, 1, 0], [3, 0, 0], 0.1, 1, 2)],
    bond = { a: 0, b: 1, k: 0.98, rest: 1, kind: 0, limit: 0 };
  for (const skipConstraints of [false, true]) {
    const r = await mini(pair, [bond], { skipConstraints });
    const dist = Math.hypot(...r.bodies[0].p.map((a, j) => a - r.bodies[1].p[j]));
    check(skipConstraints ? dist > 1.04 : near(dist, 1, 0.0002), "Rigid-distance fixture " + dist);
    tests.push({
      case: skipConstraints
        ? "Skipped constraint negative control"
        : "Articulated joint distance constraint",
      pass: true,
      distance: dist,
      dispatches: r.dispatches,
    });
  }
  const br = await mini(
    pair.map((p, i) => ({ ...p, p: [i ? 0.8 : -0.8, 1, 0] })),
    [{ ...bond, kind: 1, limit: 0.2 }],
    {},
  );
  check(br.edgeStates[0][1] === 0, "Tether should fracture");
  tests.push({ case: "Strained tether fractures on compute", pass: true, edge: br.edgeStates[0] });
  const plastic = await mini(
    pair.map((p, i) => ({ ...p, p: [i ? 0.23 : -0.23, 1, 0], v: [0, 0, 0] })),
    [{ ...bond, kind: 2, limit: 0.15 }],
    {},
  );
  check(plastic.edgeStates[0][0] < 0.9 && plastic.edgeStates[0][1] === 1, "Plastic rail shortening");
  tests.push({
    case: "Plastic compression changes rest length",
    pass: true,
    edge: plastic.edgeStates[0],
  });
  const obstacle = await mini(
    [body([3.23, 1, 0], [9, 0, 0], 0.25, 1, 3, 0.5)],
    [],
    { barrier: true },
    1,
  );
  check(
    obstacle.bodies[0].hits[0] === 1 && obstacle.bodies[0].v[0] < -4.4,
    "Wall reflection failed " + JSON.stringify(obstacle),
  );
  tests.push({ case: "Debris reflects from fixed barrier", pass: true, body: obstacle.bodies[0] });
  const fixture = [body([0, 1, 0], [5, 0, 0], 0.25, 0.3, 3), body([0.52, 1, 0], [0, 0, 0], 0.25, 1, 4)];
  const hit = await mini(fixture, [], {});
  const no = await mini(fixture, [], { skipContacts: true });
  check(
    hit.bodies[1].v[0] > 0.1 && hit.bodies[0].hits[3] > 0 && near(no.bodies[1].v[0], 0, 0.0002),
    "Debris fixture failed " + JSON.stringify({ hit, no }),
  );
  tests.push({
    case: "Debris transfers momentum to movable world prop; skipped-contact control fails",
    pass: true,
    propVelocity: hit.bodies[1].v,
    negativePropVelocity: no.bodies[1].v,
    contacts: hit.bodies[0].hits[3],
  });
  // A moving floor made from 3x3 real voxel AABBs. A sphere would pass
  // through the centre of the cell spacing if proxy geometries were sparse.
  const tiles = [];
  for (let x = -1; x <= 1; x++)
    for (let z = -1; z <= 1; z++)
      tiles.push(body([x * 0.4, 0.5, z * 0.4], [2, 0, 0], 0.209, 1000, 1, 0.05, 1, 1));
  const occupant = body([0.2, 1.22, 0.2], [2, -3, 0], 0.13, 1, 2, 0.1);
  const fixtureFloor = [...tiles, occupant];
  const supported = await mini(fixtureFloor, [], {}, 32);
  const unsupported = await mini(fixtureFloor, [], { skipContacts: true }, 32);
  const top = supported.bodies[4].p[1] + supported.bodies[4].r;
  const aDummy = supported.bodies.at(-1),
    bDummy = unsupported.bodies.at(-1);
  check(
    aDummy.p[1] - aDummy.r >= top - 0.025 &&
      aDummy.measure[0] > 0 &&
      aDummy.measure[2] < 0.005 &&
      bDummy.p[1] < top - 0.1,
    "Moving voxel floor failed " + JSON.stringify({ aDummy, bDummy, top }),
  );
  tests.push({
    case: "Moving voxel floor supports a falling dummy; skipped collisions fall through",
    pass: true,
    top,
    supported: aDummy,
    negative: bDummy,
  });
  // All six face orientations: a long limb strikes a solid moving
  // voxel between its endpoints. Neither joint sphere can touch the box.
  // The exact same scene with capsule contacts disabled must miss.
  for (let axis = 0; axis < 3; axis++)
    for (const sign of [-1, 1]) {
      const along = (axis + 1) % 3,
        base = [0, 1.5, 0],
        dir = [0, 0, 0];
      dir[axis] = sign;
      const center = base.map((x, k) => x + dir[k] * 0.24);
      const p1 = [...base],
        p2 = [...base];
      p1[along] -= 0.45;
      p2[along] += 0.45;
      const v = dir.map((x) => x * 8),
        cubeV = dir.map((x) => x * 2);
      const particles = [
        body(p1, v, 0.05, 1, 2),
        body(p2, v, 0.05, 1, 2),
        body(center, cubeV, 0.12, 3, 1, 0.05, 1),
      ];
      const links = [{ a: 0, b: 1, rest: 0.9, k: 0.995, kind: 0, limit: 0, capsuleRadius: 0.1 }];
      const yes = await mini(particles, links, {}, 3),
        no = await mini(particles, links, { skipLimbs: true }, 3);
      const proj = (b) => b.v[axis] * sign;
      const delta = proj(yes.bodies[2]) - proj(no.bodies[2]);
      check(
        delta > 0.1 && proj(yes.bodies[0]) < proj(no.bodies[0]) - 0.1,
        "Mid-limb contact must transfer motion: " + JSON.stringify({ axis, sign, delta, yes, no }),
      );
      tests.push({
        case:
          "Mid-limb collision " +
          ["X", "Y", "Z"][axis] +
          (sign === 1 ? "+" : "-") +
          " transfers motion; endpoint-only negative misses",
        pass: true,
        cubeVelocity: proj(yes.bodies[2]),
        negativeCubeVelocity: proj(no.bodies[2]),
        limbVelocity: proj(yes.bodies[0]),
        negativeLimbVelocity: proj(no.bodies[0]),
      });
    }
  // Independent articulated island tests. No cabin, gravity or world
  // constraint can make these pass; disabled-rig controls use identical inputs.
  const rigRun = async (scene, skipRig, ticks = 3) => {
    const g = new GPUCrash(conn, scene);
    try {
      return await g.run(ticks, { gravity: 0, barrier: false, skipContacts: true, skipRig });
    } finally {
      g.destroy();
    }
  };
  const interior = (bs, ids) => {
    const [a, b, c] = ids.map((i) => bs[i].p),
      u = a.map((q, k) => q - b[k]),
      v = c.map((q, k) => q - b[k]);
    return (
      (Math.acos(
        Math.max(
          -1,
          Math.min(
            1,
            u.reduce((sum, q, k) => sum + q * v[k], 0) / (Math.hypot(...u) * Math.hypot(...v)),
          ),
        ),
      ) *
        180) /
      Math.PI
    );
  };
  const rad = (d) => (d * Math.PI) / 180;
  const angleSpec = (ids, min, max, rest, spring) => ({
    ids,
    min,
    max,
    restCos: Math.cos(rad(rest)),
    loCos: Math.cos(rad(max)),
    hiCos: Math.cos(rad(min)),
    spring,
  });
  for (const start of [25, 170]) {
    const base = [0, 3, 0],
      a = [-1, 3, 0],
      c = [-Math.cos(rad(start)), 3 + Math.sin(rad(start)), 0];
    const pts = [a, base, c].map((p) => body(p, [0, 0, 0], 0.03, 1, 2));
    const bonds = [
      { a: 0, b: 1, rest: 1, k: 0.995, kind: 0, limit: 0 },
      { a: 1, b: 2, rest: 1, k: 0.995, kind: 0, limit: 0 },
    ];
    const scene = { particles: pts, bonds, angles: [angleSpec([0, 1, 2], 75, 150, 110, 0.02)] };
    const yes = await rigRun(scene, false, 3),
      no = await rigRun(scene, true, 3),
      angleOn = interior(yes.bodies, [0, 1, 2]),
      angleOff = interior(no.bodies, [0, 1, 2]);
    check(
      angleOn >= 74 && angleOn <= 151 && Math.abs(angleOff - start) < 0.2,
      "Hard mechanical angle stop failed " + JSON.stringify({ start, angleOn, angleOff }),
    );
    tests.push({
      case:
        start === 25
          ? "Flexion stop: prevents joint collapse"
          : "Extension stop: prevents overextension",
      pass: true,
      range: [75, 150],
      angleOn,
      angleOff,
    });
  }
  const hingePts = [
    [0, 3, 0],
    [0.05, 3, 1],
    [-0.5, 3, -0.5],
    [-0.5, 3, 0.5],
  ].map((p) => body(p, [0, 0, 0], 0.03, 1, 2));
  const hingeScene = {
    particles: hingePts,
    bonds: [],
    hinges: [{ ids: [0, 1, 2, 3], lo: -0.15, hi: 0.15, rest: 0 }],
  };
  const hingeDot = (bs) => {
    const [a, b, l, r] = bs.map((q) => q.p),
      x = b.map((q, k) => q - a[k]),
      y = r.map((q, k) => q - l[k]);
    return x.reduce((sum, q, k) => sum + q * y[k], 0) / (Math.hypot(...x) * Math.hypot(...y));
  };
  const hOn = hingeDot((await rigRun(hingeScene, false)).bodies),
    hOff = hingeDot((await rigRun(hingeScene, true)).bodies);
  check(
    Math.abs(hOn) < 0.151 && Math.abs(hOff) > 0.9,
    "Hinge plane fixture failed " + JSON.stringify({ hOn, hOff }),
  );
  tests.push({
    case: "Sideways hinge deflection resisted; disabled control rotates out of plane",
    pass: true,
    axisDotOn: hOn,
    axisDotOff: hOff,
    allowedDot: 0.15,
  });
  const torsoPts = [
    [0, 3, 0],
    [0.5, 3, 0],
    [0, 3, 0.5],
    [0.1, 3.5, 0.1],
  ].map((p, i) => body(p, i === 3 ? [9, -8, 2] : [0, 0, 0], 0.03, 1, 2));
  const torsoBonds = [];
  for (let a = 0; a < 4; a++)
    for (let b = a + 1; b < 4; b++)
      torsoBonds.push({
        a,
        b,
        rest: Math.hypot(...torsoPts[a].p.map((x, k) => x - torsoPts[b].p[k])),
        k: 0.995,
        kind: 0,
        limit: 0,
      });
  const torsoFixture = {
    particles: torsoPts,
    bonds: torsoBonds,
    angles: [angleSpec([0, 1, 2], 5, 175, 45, 0)],
  };
  const strain = (bs) =>
    Math.max(
      ...torsoBonds.map(
        (e) => Math.abs(Math.hypot(...bs[e.a].p.map((x, k) => x - bs[e.b].p[k])) - e.rest) / e.rest,
      ),
    );
  const torsoOn = strain((await rigRun(torsoFixture, false, 1)).bodies),
    torsoOff = strain((await rigRun(torsoFixture, true, 1)).bodies);
  check(
    torsoOn < 0.003 && torsoOn < torsoOff,
    "Serial solve should stiffen braced torso " + JSON.stringify({ torsoOn, torsoOff }),
  );
  tests.push({
    case: "Rigid tetrahedral torso under impulse; serial constraints vs disabled",
    pass: true,
    torsoOn,
    torsoOff,
  });
  // Mount and material bonds must be independently falsifiable.
  const panel = [
    body([-0.75, 1, 0], [0, 0, 0], 0.1, 4, 1),
    ...Array.from({ length: 3 }, (_, i) => body([i * 0.25, 1, 0], [0, 0, 0], 0.1, 0.3, 3, 0.2, 1)),
  ];
  const mount = { a: 0, b: 1, rest: 0.25, k: 0.96, kind: 1, limit: 0.105 };
  const cohesion = [
    { a: 1, b: 2, rest: 0.25, k: 0.98, kind: 3, limit: 0.2 },
    { a: 2, b: 3, rest: 0.25, k: 0.98, kind: 3, limit: 0.2 },
  ];
  const detached = await mini(panel, [mount, ...cohesion], { skipContacts: true });
  check(
    detached.edgeStates[0][1] === 0 && detached.edgeStates.slice(1).every((s) => s[1] === 1),
    "Mount vs panel failure not independent",
  );
  tests.push({
    case: "Overloaded mount detaches cohesive 3-voxel panel intact",
    pass: true,
    edgeStates: detached.edgeStates,
  });
  const crack = await mini(
    panel.map((b, i) => (i === 3 ? { ...b, p: [0.9, 1, 0] } : b)),
    cohesion,
    { skipContacts: true },
  );
  check(
    crack.edgeStates[0][1] === 1 && crack.edgeStates[1][1] === 0,
    "Material crack should break only overloaded internal bond",
  );
  tests.push({
    case: "Material overload splits a panel rather than every mount failing",
    pass: true,
    edgeStates: crack.edgeStates,
  });
  // Same material failure and parent state; one has brittle subdivision
  // enabled by threshold, one is tougher and must remain a full-size voxel.
  const splitFixture = async (threshold) => {
    const parent = body([0, 1, 0], [2, 0, 0], 0.2, 2, 3, 0.2, 1),
      other = body([0.82, 1, 0], [0, 0, 0], 0.2, 2, 3, 0.2, 1);
    const particles = [parent, other],
      children = [];
    for (let i = 0; i < 8; i++) {
      children.push(particles.length);
      particles.push(body(parent.p, parent.v, 0.1, 0.25, 0, 0.2, 1));
    }
    const scene = {
      particles,
      bonds: [{ a: 0, b: 1, rest: 0.4, k: 0.98, kind: 3, limit: 0.2 }],
      subdivision: [{ parent: 0, children, threshold }],
    };
    const s = new GPUCrash(conn, scene);
    try {
      return await s.run(1, { gravity: 0, barrier: false, skipContacts: true, skipConstraints: true });
    } finally {
      s.destroy();
    }
  };
  const shattered = await splitFixture(0.3),
    tough = await splitFixture(2.0);
  const ch = shattered.bodies.slice(2);
  const mass = ch.reduce((sum, b) => sum + 1 / b.invMass, 0);
  const volume = ch.reduce((sum, b) => sum + (2 * b.r) ** 3, 0);
  const momentum = ch.reduce((sum, b) => sum + b.v[0] / b.invMass, 0);
  check(
    shattered.bodies[0].group === 0 &&
      ch.every((b) => b.group === 3) &&
      near(mass, 2, 0.00001) &&
      near(volume, 0.064, 0.00001) &&
      near(momentum, 4 * 0.999, 0.0002),
    "Subdivision must conserve parent mass, volume and momentum " +
      JSON.stringify({ mass, volume, momentum }),
  );
  check(
    tough.edgeStates[0][1] === 0 &&
      tough.bodies[0].group === 3 &&
      tough.bodies.slice(2).every((b) => b.group === 0),
    "Tougher voxel must not subdivide on same material-link failure",
  );
  tests.push({
    case: "Brittle voxel becomes eight half-edge voxels; mass volume momentum conserved; tough control stays whole",
    pass: true,
    activeChildren: ch.length,
    childRadius: ch[0].r,
    mass,
    volume,
    momentum,
    expectedMomentum: 4 * 0.999,
    parentActive: false,
    toughParentActive: tough.bodies[0].group === 3,
    toughActiveChildren: tough.bodies.slice(2).filter((b) => b.group === 3).length,
  });

  // Opposite sides of an eight-slot block boundary, with a dormant gap.
  // A 48 m/s sphere travels 0.4 m in one tick and ends inside the face.
  // This tests a discrete contact, without relying on swept collision.
  const acrossBlock = async (height, skipContacts = false) => mini([
    body([0, 1, 0], [0, 0, 0], .25, 1, 1, .1, 1),
    ...Array.from({length: 7}, () => body([0, 1, 0], [0, 0, 0], .1, 1, 0)),
    body([-.8, height, 0], [48, 0, 0], .25, 1, 3),
  ], [], {skipContacts});
  const impact = await acrossBlock(1);
  const skipped = await acrossBlock(1, true);
  const miss = await acrossBlock(1.501);
  const boundaryControl = {
    impactVelocity: impact.bodies[0].v[0],
    skippedVelocity: skipped.bodies[0].v[0],
    missVelocity: miss.bodies[0].v[0],
  };
  check(boundaryControl.impactVelocity > 1 && impact.bodies[8].v[0] < 47 &&
    near(boundaryControl.skippedVelocity, 0) && near(boundaryControl.missVelocity, 0),
    "High-speed cross-block contact or clearance failed " + JSON.stringify(boundaryControl));
  // Crossing word 31/32 must not drop a moving pair. The dormant prefix
  // and mixed dense cluster also exercise clamped spatial bins.
  const dense = Array.from({ length: 40 }, (_, i) =>
    body([i < 31 ? -12 : -12 + (i - 31) * 0.04, 1, 0], [i === 31 ? 6 : 0, 0, 0],
      0.12, 1, i < 31 ? 0 : 4));
  const overlap = await mini(dense, [], {});
  const omitted = await mini(dense, [], { skipContacts: true });
  const spread = (r) => r.bodies[39].p[0] - r.bodies[31].p[0];
  check(overlap.bodies.every(b => [...b.p, ...b.v].every(Number.isFinite)) &&
    spread(overlap) > spread(omitted) + 0.1, "Dense cross-word contacts failed");
  const cross = dense.slice(0,33);
  cross[32].p[0] = -11.73;
  const crossed = await mini(cross, [], {});
  check(crossed.bodies[32].v[0] > 0.1, "Cross-word moving pair missed");
  const samples = [];
  if (full) {
    const scene = makeScene();
    const geometry = onFrame && structuredClone({ ...scene, barrier: BARRIER });
    const engine = new GPUCrash(conn, scene);
    try {
      for (let tick = 0; tick <= 480; tick += 5) {
        const state = tick === 0 ? initial(scene) : await engine.run(5);
        const sample = { ticks: state.ticks, dispatches: state.dispatches, ...audit(scene, state) };
        samples.push(sample);
        onFrame?.({
          ...state,
          metrics: structuredClone(sample),
          fragments: fragmentComponents(scene, state),
        }, geometry);
        onProgress({ ...sample, jointAngles: { ...sample.jointAngles } });
      }
      const result = assessCrash(samples);
      check(result.pass, "C5 four-second crash failed " + JSON.stringify(result));
      tests.push(result);
    } finally {
      engine.destroy();
    }
  }
  return { adapter: conn.details, pass: tests.every((t) => t.pass), tests, samples, boundaryControl };
}

// Acceptance follows the sampled C5 verification harness. An intact panel
// may split later, so evaluate peak counts across the entire trajectory.
export function assessCrash(samples) {
  const max = (key) => Math.max(...samples.map((s) => s[key]));
  const last = samples.at(-1);
  const peaks = {
    peakCabinEscape: max("cabinEscape"),
    peakSpherePenetration: max("cabinPenetration"),
    peakLimbPenetration: max("limbPenetration"),
    peakJointError: max("maxJointError"),
    peakTorsoStrain: max("torsoStrain"),
    peakAngleViolation: max("angleViolation"),
    peakHingeViolation: max("hingeViolation"),
    peakAngleDeflection: max("maxAngleDeflection"),
    peakCrush: max("crushDistance"),
    peakBelow: max("maxBelowFloor"),
    peakMicro: max("microFragments"),
    peakIntactChunks: max("detachedIntactPanels"),
  };
  const finite = samples.every((s) => s.finite);
  const pass =
    samples.length === 97 &&
    samples.every((s, i) => s.ticks === 5 * i) &&
    finite &&
    peaks.peakCabinEscape < 0.005 &&
    peaks.peakSpherePenetration < 0.04 &&
    peaks.peakLimbPenetration < 0.04 &&
    peaks.peakJointError < 0.15 &&
    peaks.peakTorsoStrain < 0.04 &&
    peaks.peakAngleViolation < 8 &&
    peaks.peakHingeViolation < 0.12 &&
    peaks.peakMicro > 0 &&
    peaks.peakIntactChunks > 0 &&
    last.barrierHits > 0 &&
    last.debrisObjectHits > 0;
  return {
    case: "Full 4-second articulated crash",
    pass,
    finite,
    ...peaks,
    last,
    tickInterval: 5,
    samples: samples.length,
  };
}
