// Opt-in qualification fixtures. No browser globals are needed at import time.
import {
  STEP,
  ARENA,
  RADIUS,
  FLOOR,
  seededBalls,
  audit as ballAudit,
  connectGPU,
  ChamberGPU,
  runProof,
} from "./scenes/chamber.js";
import {
  BARRIER,
  makeScene,
  initial,
  audit,
  fragmentComponents,
} from "./scenes/crash.js";
import { connect, GPUCrash } from "./scenes/crash-gpu.js";
import { proof } from "./scenes/crash-proof.js";
export { STEP };

function bounded(value, lo, hi, name) {
  if (!Number.isFinite(value) || value < lo || value > hi)
    throw new RangeError("Invalid " + name);
  return value;
}
function prepare(id, options) {
  if (id === "crash") {
    const {
      speed = 10,
      belt = false,
      mountScale = 1,
      materialScale = 1,
    } = options;
    bounded(speed, 7, 13, "speed");
    bounded(mountScale, 0.75, 1.5, "mountScale");
    bounded(materialScale, 0.75, 1.5, "materialScale");
    if (typeof belt !== "boolean") throw new RangeError("Invalid belt");
    const scene = makeScene(speed, belt, { mountScale, materialScale });
    return {
      scene: { ...scene, barrier: BARRIER },
      start: initial(scene),
      create: (conn) => new GPUCrash(conn, scene),
      describe: (state) => ({
        ...state,
        metrics: audit(scene, state),
        fragments: fragmentComponents(scene, state),
      }),
    };
  }
  if (!["closed", "open", "no-contacts"].includes(id))
    throw new RangeError("Invalid scene");
  const { seed = 47019 } = options;
  if (!Number.isInteger(seed)) throw new RangeError("Invalid seed");
  const balls = seededBalls(bounded(seed, 0, 0xffffffff, "seed"));
  const open = id === "open";
  return {
    scene: { arena: ARENA, radius: RADIUS, floor: FLOOR },
    start: {
      balls,
      open,
      ticks: 0,
      dispatches: 0,
      collisionDispatches: 0,
      pairHits: 0,
      wallHits: 0,
      floorHits: 0,
      escapes: 0,
    },
    create: (conn) => new ChamberGPU(conn, balls),
    settings: { open, skipCollision: id === "no-contacts" },
    describe: (state) => ({ ...state, metrics: ballAudit(state.balls) }),
  };
}
function positions(state) {
  return (state.bodies ?? state.balls).flatMap((body) =>
    body.p.map(Math.fround),
  );
}
export async function openPhysicsScene(id, options = {}) {
  const spec = prepare(id, options);
  const conn = await (id === "crash" ? connect() : connectGPU());
  let gpu,
    disposed = false,
    busy = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    try {
      gpu?.destroy();
    } finally {
      conn.device.destroy();
    }
  }
  try {
    gpu = spec.create(conn);
    let last = positions(spec.start);
    return {
      id,
      scene: structuredClone(spec.scene),
      adapter: conn.details,
      initial: structuredClone(spec.describe(spec.start)),
      dispose,
      async step(ticks = 1) {
        if (disposed || busy) throw new Error("Scene disposed or busy");
        if (!Number.isInteger(ticks) || ticks < 1 || ticks > 120)
          throw new RangeError("Expected 1–120 ticks");
        busy = true;
        try {
          const raw = await gpu.run(ticks, spec.settings);
          const next = positions(raw);
          if (
            !raw.dispatches ||
            next.every((x, i) => x === last[i]) ||
            next.every((x) => x === 0)
          )
            throw new Error("WebGPU readback did not advance");
          const result = spec.describe(raw);
          if (!result.metrics.finite)
            throw new Error("Non-finite WebGPU readback");
          last = next;
          return result;
        } catch (error) {
          dispose();
          throw error;
        } finally {
          busy = false;
        }
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
export async function verifyPhysicsScenes({
  full = true,
  onFrame,
  onProgress,
} = {}) {
  const chamber = await connectGPU();
  let spheres;
  try {
    spheres = await runProof(chamber, { full });
  } finally {
    chamber.device.destroy();
  }
  const crash = await connect();
  try {
    const result = await proof(crash, { full, onFrame, onProgress });
    if (
      !result.pass ||
      !spheres.pass ||
      result.tests.some((t) => !t.pass) ||
      (full && result.samples.length !== 97)
    )
      throw new Error("Incomplete physics verification");
    return {
      ...result,
      chamberAdapter: spheres.adapter,
      tests: [...spheres.tests, ...result.tests],
    };
  } finally {
    crash.device.destroy();
  }
}
