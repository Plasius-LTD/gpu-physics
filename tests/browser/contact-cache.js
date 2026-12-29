// Historical G diagnostic only. Run from e2af976 with its matching solver and test.
// Standalone diagnostic for an isolated WebGPU test page. The production
// solver never disables its movement guard or records these counters.
import { GPUCrash, connect } from "../../src/scenes/crash-gpu.js";
import { body } from "../../src/scenes/crash.js";

function check(ok, message) {
  if (!ok) throw Error(message);
}

// Count per-tick candidate visits and invalidated receivers in a spare
// readback field. The test oracle bypasses all geometric candidate pruning.
async function diagnostic(mode) {
  const proto = GPUDevice.prototype;
  const original = proto.createShaderModule;
  proto.createShaderModule = function (desc) {
    let code = desc.code;
    function patch(from, to) {
      check(code.split(from).length === 2, "Missing instrumentation point " + from);
      code = code.replace(from, to);
    }
    patch("b.tags.y=0u;", "b.tags.y=0u;b.measure.w=0.0;");
    patch("if(j>=u.n){break;}", "if(j>=u.n){break;} b.measure.w+=1.0;");
    patch(
      "let first=select(0u,adjacent",
      "if(invalid){b.measure.w+=16384.0;} let first=select(0u,adjacent",
    );
    if (mode === "unprotected") patch("guardMotion(lane,64u);", "");
    if (mode === "oracle") {
      patch("mask=candidates(k,lo,hi);", "mask=0xffffffffu;");
      patch("for(var k=first/32u;", "for(var k=0u;");
      patch("if(any(sep>reach+vec3f(pos.w))){continue;}", "");
    }
    return original.call(this, { ...desc, code });
  };
  try {
    return await connect();
  } finally {
    proto.createShaderModule = original;
  }
}

export async function verifyCache() {
  const conn = await diagnostic("guarded");
  const cases = [];
  const cell = (x, group = 1, vx = 0) => body([x, 1, 0], [vx, 0, 0], 0.125, 1, group, 0.1, 1);
  const edge = (a, b) => ({ a, b, rest: 0.5, k: 0.98, kind: 0 });
  const sheet = Array.from({ length: 256 }, (_, i) =>
    body([(i % 16) * 0.5 - 4, 1, Math.floor(i / 16) * 0.5 - 4], [0, 0, 0], 0.125, 1, 1, 0.1, 1),
  );
  const mesh = sheet.flatMap((_, i) => [
    ...(i % 16 ? [edge(i - 1, i)] : []),
    ...(i >= 16 ? [edge(i - 16, i)] : []),
  ]);
  const impulse = { particles: [cell(-0.02, 3), cell(0, 3), cell(0.36, 3)], bonds: [] };
  impulse.particles[0].m = 1000;
  async function run(device, scene, ticks, reuseContacts) {
    const solver = new GPUCrash(device, scene);
    try {
      const rows = await solver.capture(ticks, 1, { gravity: 0, barrier: false, reuseContacts });
      let visits = 0,
        fallbacks = 0;
      for (const r of rows)
        for (const b of r.bodies) {
          if (!b.group) continue;
          const count = b.measure[3];
          visits += count % 16384;
          fallbacks += Math.floor(count / 16384);
          b.measure[3] = 0;
        }
      return { rows, visits, fallbacks };
    } finally {
      solver.destroy();
    }
  }
  let oracle, unsafe;
  try {
    oracle = await diagnostic("oracle");
    unsafe = await diagnostic("unprotected");
    async function compare(name, scene, ticks) {
      const cached = await run(conn, scene, ticks, true);
      const fresh = await run(conn, scene, ticks, false);
      const brute = await run(oracle, scene, ticks, false);
      check(
        JSON.stringify(cached.rows) === JSON.stringify(fresh.rows),
        name + " diverged from fresh grid",
      );
      check(
        JSON.stringify(cached.rows) === JSON.stringify(brute.rows),
        name + " diverged from exhaustive candidates",
      );
      cases.push({
        name,
        ticks,
        cached: cached.visits,
        fresh: fresh.visits,
        exhaustive: brute.visits,
        fallbacks: cached.fallbacks,
      });
      return cached;
    }
    const staticRegion = await compare("attached sheet", { particles: sheet, bonds: mesh }, 3);
    check(
      staticRegion.fallbacks === 0 &&
        staticRegion.rows.at(-1).bodies.every((b) => b.v.every((x) => x === 0)),
      "Sheet drift",
    );
    const local = body([0, 1.27, 0], [0, -6, 0], 0.125, 1, 4);
    const hit = await compare(
      "local external contact",
      { particles: [...sheet, local], bonds: mesh },
      4,
    );
    check(
      hit.rows[0].bodies[136].v[1] < 0 && hit.visits < cases[1].fresh,
      "Contact or pruning missing",
    );
    const debris = await compare(
      "loose debris enters next tick",
      { particles: [cell(0), cell(0.64, 3, -12)], bonds: [] },
      6,
    );
    check(
      debris.rows[0].bodies[0].v[0] === 0 && debris.rows[5].bodies[0].v[0] < 0,
      "Tick rebuild missed debris",
    );
    const pushed = await compare("projection exceeds allowance", impulse, 1);
    const missed = await run(unsafe, impulse, 1, true);
    check(
      pushed.fallbacks > 0 &&
        pushed.rows[0].bodies[2].v[0] > 0 &&
        missed.rows[0].bodies[2].v[0] === 0,
      "Stale mask negative did not miss",
    );
    // Each middle voxel moves less than the allowance. Their combined
    // approach exceeds one allowance and must still result in contact.
    const squeeze = [cell(-0.215, 3), cell(0, 3), cell(0.31, 3), cell(0.525, 3)];
    squeeze[0].m = squeeze[3].m = 1000;
    const middle = await compare(
      "both participants move inside allowance",
      { particles: squeeze, bonds: [] },
      1,
    );
    check(middle.fallbacks === 0 && middle.rows[0].bodies[1].p[0] < 0.034, "Two-sided margin lost");
    const boundary = await compare(
      "displaced pair across mask words",
      {
        particles: [...Array.from({ length: 30 }, () => cell(2, 0)), ...impulse.particles],
        bonds: [],
      },
      1,
    );
    check(
      boundary.rows[0].bodies[32].v[0] === pushed.rows[0].bodies[2].v[0],
      "Cross-word impulse lost",
    );
    const support = body([0, 0.5, 0], [0, 4, 0], 0.2, 100, 1, 0.1, 1, 1);
    const rider = body([0, 0.95, 0], [0, 0, 0], 0.12, 1, 2);
    const lift = await compare("moving support", { particles: [support, rider], bonds: [] }, 6);
    check(lift.rows.at(-1).bodies[1].measure[0] > 0, "Support failed");
    const chain = Array.from({ length: 4 }, (_, i) => cell(i * 0.5, 3, i === 0 ? -24 : 0));
    const links = [edge(0, 1), edge(1, 2), { ...edge(2, 3), kind: 3, limit: 0.002 }];
    const rupture = await compare("remote material rupture", { particles: chain, bonds: links }, 3);
    check(rupture.rows.at(-1).edgeStates[2][1] === 0, "Remote impulse lost");
    const parent = body([0, 1, 0], [2, 0, 0], 0.2, 2, 3, 0.2, 1);
    const split = await compare(
      "subdivision and first child contact",
      {
        particles: [
          parent,
          cell(0.82, 3),
          ...Array.from({ length: 8 }, () => body(parent.p, parent.v, 0.1, 0.25, 0, 0.2, 1)),
          cell(0.32, 4),
        ],
        bonds: [{ ...edge(0, 1), rest: 0.4, kind: 3, limit: 0.2 }],
        subdivision: [{ parent: 0, children: [2, 3, 4, 5, 6, 7, 8, 9], threshold: 0.3 }],
      },
      2,
    );
    check(
      split.rows[0].bodies[0].group === 0 && split.rows[0].bodies[10].v[0] > 0,
      "Child did not hit obstacle on activation",
    );
    return {
      cases,
      guardedVelocity: pushed.rows[0].bodies[2].v[0],
      staleVelocity: missed.rows[0].bodies[2].v[0],
    };
  } finally {
    for (const c of [conn, oracle, unsafe]) c?.device.destroy();
  }
}
