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
    async function capture(count, stride = 1) {
      if (disposed || busy) throw new Error("Scene disposed or busy");
      if (
        !Number.isInteger(count) ||
        count < 1 ||
        count > 12 ||
        !Number.isInteger(stride) ||
        stride < 1 ||
        count * stride > 120
      )
        throw new RangeError(
          "Expected 1–12 frames and a positive integer stride totalling at most 120 ticks",
        );
      busy = true;
      try {
        const frames = await gpu.capture(count, stride, spec.settings);
        return frames.map((raw) => {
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
        });
      } catch (error) {
        dispose();
        throw error;
      } finally {
        busy = false;
      }
    }
    return {
      id,
      scene: structuredClone(spec.scene),
      adapter: conn.details,
      initial: structuredClone(spec.describe(spec.start)),
      dispose,
      capture,
      async step(ticks = 1) {
        return (await capture(1, ticks))[0];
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

import { runBenchmark } from "./scenes/benchmark.js";

export async function benchmarkPhysicsScene(id, { onProgress } = {}) {
  const spec = prepare(id, {});
  if (onProgress !== undefined && typeof onProgress !== "function")
    throw new TypeError("Expected an onProgress callback");
  const conn = await (id === "crash" ? connect(true) : connectGPU(true));
  try {
    return await runBenchmark(id, conn, spec, onProgress);
  } finally {
    conn.device.destroy();
  }
}
export {benchmarkVoxelIslands} from "./scenes/islands.js";
export { benchmarkVoxelLattice } from "./scenes/lattice.js";
export { benchmarkC5Impact, benchmarkC5Cabin, captureC5Cabin, profileC5Grid, diagnoseC5Cabin, diagnoseC5Fragments, verifyC5DebrisStrike, captureC5DebrisStrike, benchmarkC5DebrisStrike, diagnoseC5Grid, benchmarkC5RigidImpact, diagnoseC5GroundTorque, captureC5SharedWorld, benchmarkC5SharedWorld, verifyC5MissingContact, verifyC5ClippedContacts, verifyC5ClippedStrike, captureC5ClippedStrike, benchmarkC5ClippedStrike, verifyRollingFloor } from "./scenes/impact.js";
export { openImpactSparks, benchmarkImpactSparks, verifyImpactSparks } from "./scenes/sparks.js";
export { yardYawProbe, verifyWallLedger, assessApproach, assessSupport, verifySupport, verifyBrickStrike, verifyMasonry, verifyDeckOverload, captureMaterialYard, compareMaterialYard, verifyYardRamp, verifyYardOpening } from "./scenes/material-yard.js";
export {verifyYardTruss} from "./scenes/truss-audit.js";
export {assessCrush,verifyCrush} from "./scenes/crush-audit.js";
export {verifyYardWork,assessYardMode} from "./scenes/yard-work.js";
