# @plasius/gpu-physics

[![npm version](https://img.shields.io/npm/v/@plasius/gpu-physics.svg)](https://www.npmjs.com/package/@plasius/gpu-physics)
[![Build Status](https://img.shields.io/github/actions/workflow/status/Plasius-LTD/gpu-physics/ci.yml?branch=main&label=build&style=flat)](https://github.com/Plasius-LTD/gpu-physics/actions/workflows/ci.yml)
[![coverage](https://img.shields.io/codecov/c/github/Plasius-LTD/gpu-physics)](https://codecov.io/gh/Plasius-LTD/gpu-physics)
[![License](https://img.shields.io/github/license/Plasius-LTD/gpu-physics)](./LICENSE)
[![Code of Conduct](https://img.shields.io/badge/code%20of%20conduct-yes-blue.svg)](./CODE_OF_CONDUCT.md)
[![Security Policy](https://img.shields.io/badge/security%20policy-yes-orange.svg)](./SECURITY.md)
[![Changelog](https://img.shields.io/badge/changelog-md-blue.svg)](./CHANGELOG.md)

Framework-ready physics bridge package for Plasius GPU migration paths.

## WebGPU qualification scenes

Use the opt-in `@plasius/gpu-physics/scenes` entry in a secure WebGPU context.
The candidate is available from a local pack of this branch. The previous
registry release does not contain this entry.

```js
import { openPhysicsScene, verifyPhysicsScenes } from "@plasius/gpu-physics/scenes";

const session = await openPhysicsScene("crash", { speed: 10, belt: false });
try {
  console.log(session.adapter, session.scene, session.initial);
  const frame = await session.step(5);
  console.log(frame.ticks, frame.metrics, frame.fragments);
} finally {
  session.dispose();
}

const report = await verifyPhysicsScenes({ full: true });
console.table(report.tests);
```

Choose `closed`, `open` or `no-contacts` for 200 spheres with an unsigned
32-bit seed (default 47019). The last choice disables pair resolution in a
closed chamber. For `crash`, speed is 7–13 m/s and independent `mountScale`
and `materialScale` each range from 0.75 to 1.5 (default 1). The restraint
is optional. Each session owns its device. Await one batch of 1–120 ticks at
a time, each tick lasting 1/120 s. Missing WebGPU, invalid readback or a batch
that fails to advance rejects. Reopen after a device or execution failure.

For playback use `await session.capture(5, 1)` to get five successive states
with one submission and one map. Each state has the same format as `step()`.
The first argument is the number of frames (1–12), the second the fixed
ticks per frame (default 1), with at most 120 ticks total. For example,
`capture(6, 2)` returns every second tick over 12 ticks. Await completion
before another batch. Buffer frames for smooth viewing. Simulated seconds
advance by ticks divided by 120 regardless of device throughput.

Use `full: false` for isolated checks. The default full proof additionally
samples both ten-second chambers and the four-second C5 crash. Optional
synchronous callbacks `onFrame(frame, scene)` and `onProgress(sample)` receive
the default crash trajectory including the initial state. A replay can draw
`frame.bodies`, `frame.edgeStates` and `frame.fragments.free` (a Set) directly.
This is an axis-aligned, position-based test model with sampled bounds. It
does not certify general continuous collision detection, calibrated angular
inertia, physical GPU performance or authoritative PVOX behavior.

## Portable collision queries

Use `@plasius/gpu-physics/collision` for pure CPU geometry in Node or a browser,
without importing React or a renderer. The same exports are available from the
root and browser entries. ESM and CommonJS are supported.

```js
import { sweepSphereAabb, integrateKinematic } from '@plasius/gpu-physics/collision';

const contact = sweepSphereAabb(
  { center: [-10, 0, 0], radius: 1 },
  [20, 0, 0],
  { min: [-1, -1, -1], max: [1, 1, 1] },
);
// contact.time === 0.4; contact.position is [-2, 0, 0].
const next = integrateKinematic(
  { position: [0, 0, 0], velocity: [2, 0, 0] },
  [0, -9.81, 0],
  1 / 60,
);
```

`intersectSpheres`, `intersectSphereAabb` and `intersectAabbs` return a contact
or `null`. `sweepSphere`, `sweepSphereAabb` and `sweepAabb` return the first
contact over a displacement against a stationary target: `time` in [0,1],
moving-centre `position`, stationary-surface `point`, outward `normal`,
`penetration` and `startsInContact`. Touching includes endpoints and time zero.
Normals point from the target toward the moving shape. Interior box ties select
X/Y/Z in order, lower face first; coincident spheres select positive X.

`collisionLimits` documents finite input bounds and the 1e-8 contact tolerance.
Coordinates, displacement and radii are at most 1,000,000 units in magnitude;
radii are nonnegative and box minima must not exceed maxima. Path endpoints must
stay in coordinate bounds. Velocity is at most 100,000 units/s, acceleration
1,000,000 units/s² and integration steps 0–0.25 seconds. Invalid input or an
out-of-bounds integrated state throws. Inputs are not mutated. Hosts choose a
fixed step and own contact response, world scheduling and authority.

### Deterministic streamed capsule traversal (V1)

```js
import { createCharacterControllerV1 } from '@plasius/gpu-physics/collision';

const controller = createCharacterControllerV1({
  schemaVersion: 1, radiusM: 0.4, heightM: 1.8, tileSizeM: 4,
  fixedStepSeconds: 1 / 60, gravityMps2: 9.81,
  maxHorizontalSpeedMps: 6, maxFallSpeedMps: 40,
}, [2, 0.9, 2]);

const frame = controller.step({ horizontalVelocityMps: [3, 0] }, {
  schemaVersion: 1, revision: 0,
  tiles: [{
    tx: 0, tz: 0, revision: 0, quality: 'detail',
    colliders: [{ min: [0, -1, 0], max: [4, 0, 4] }],
  }],
});
```

The capsule centre, velocity and tick are authoritative only for this portable
fixed-step controller. The host supplies complete x/z collision columns from its
world collision state (the Origin Shard's atlas uses 1,000m tiles; a finer
collision grid can use a smaller configured size). Use continuous, unwrapped
collision coordinates at world wrapping boundaries; this API does not choose
atlas addresses or fetch data. A column covers its full configured horizontal
footprint and all heights. Split/clip colliders to every intersected column as
needed. Empty **present** columns certify known empty collision. Missing columns
are unknown, not empty. Both detail and coarse columns must be authoritative
collision data from the same revision, never visual LOD meshes.

Every step checks the entire swept capsule footprint, and holds position,
velocity and tick on missing or stale collision or newly overlapping geometry;
blocked frames report no certified grounding. A valid newer snapshot with
missing data advances the revision watermark, preventing delayed older retrieval
from resuming motion. Query revisions may be reused while the world is unchanged
and residency changes; geometry edits require a newer revision. Resume from
the same safe state when current columns become available. A host must reconcile
new geometry overlapping the actor; the controller does not teleport it.

The first V1 slice is static AABB collision only: deterministic x-then-z
horizontal movement, vertical gravity and terminal fall speed, continuous
upright capsule sweeps, wall sliding, floor support, exact tangency and seam
handling. It does not implement slopes, step-up, jumping, crouching, moving
colliders, buoyancy/swimming or multiplayer authority. No GPU/renderer,
ambient clock or save dependency. See [ADR-0010](docs/adrs/adr-0010-streamed-capsule-controller.md)
for limits and evidence.

See [collision design](docs/design/arcade-collisions.md) and
[ADR-0008](docs/adrs/adr-0008-portable-spatial-collision-queries.md).

The package targets Node.js 24 and currently consumes the stable
`@plasius/gpu-shared` 1.x runtime line (`^1.0.12`). Development tooling is
validated against TypeScript 7 and the current ESLint 10 release.

## Why

`@plasius/gpu-physics` provides a stable physics API surface while renderer code migrates away from direct legacy integration points. It is framework-neutral and keeps call sites isolated from any specific scene runtime.

## Install

```bash
npm install @plasius/gpu-physics
```

## Usage

```tsx
import { PhysicsRoot, StaticRigidBody } from "@plasius/gpu-physics";

<PhysicsRoot gravity={[0, -9.81, 0]}>
  <StaticRigidBody colliders="trimesh">
    {/* scene mesh */}
  </StaticRigidBody>
</PhysicsRoot>
```

## Demo

`@plasius/gpu-physics` now ships a browser-backed 3D harbor demo instead of only a
CLI export example. The scene uses GLTF ships with collision metadata, exposes
the stable `worldSnapshot` handoff, and keeps cloth, fluid, and lighting as
downstream visual consumers of the resolved physics state.

The shared harbor runtime is now sourced from the public
`@plasius/gpu-shared` package surface, and the browser-safe physics planning surface
is also available as a dedicated subpath:

```js
import {
  createPhysicsSimulationPlan,
  createPhysicsWorldSnapshot,
  getPhysicsWorkerManifest,
} from "@plasius/gpu-physics/browser";
```

```bash
npm run demo
```

Open `http://localhost:8000/gpu-physics/demo/` after starting the server.

The original CLI export example remains available at
`demo/example.mjs` when you only need a quick package sanity check.

For static browser demos, prefer the dedicated `@plasius/gpu-physics/browser`
subpath for planning, manifest, and snapshot helpers so consumers avoid any
React-bound surface while still using the published package contract.

## Worker Governance

`@plasius/gpu-physics` now publishes worker-governance manifests so physics
consumers can feed authoritative and degradable jobs into
`@plasius/gpu-performance` without recreating package-local policy.

```ts
import { createWorkerJobBudgetAdaptersFromManifest } from "@plasius/gpu-performance";
import { createGpuDebugSession } from "@plasius/gpu-debug";
import { getPhysicsWorkerManifest } from "@plasius/gpu-physics";

const manifest = getPhysicsWorkerManifest("cinematic");
const debug = createGpuDebugSession({ enabled: true });

const workerBudgetAdapters = createWorkerJobBudgetAdaptersFromManifest(manifest);
const solverJob = manifest.jobs.find((job) => job.key === "solver");

debug.recordQueue({
  owner: manifest.owner,
  queueClass: solverJob.worker.queueClass,
  depth: 4,
  frameId: "frame-128",
});
```

The default `gameplay` profile keeps broadphase, narrowphase, and solver work
authoritative across all budget levels. Visual sync, contact presentation, cloth
assist, and fracture preview jobs remain degradable.

Physics worker manifests also publish `schedulerMode: "dag"` plus stage
priorities and dependencies:

- `broadphase -> narrowphase -> solver`
- visual and assistive jobs unlock after `solver`

This preserves authoritative ordering while still letting downstream packages
scale visual follow-up work under pressure.

## Stable World Snapshots

`@plasius/gpu-physics` now exports a stable simulation-to-visual handoff
contract. Downstream packages should consume the normalized world snapshot
instead of reading raw in-flight solve state.

```js
import {
  createPhysicsSimulationPlan,
  createPhysicsWorldSnapshot,
  physicsSimulationPlans,
} from "@plasius/gpu-physics";

const plan = createPhysicsSimulationPlan("cinematic");
const cinematicContract = physicsSimulationPlans.cinematic;
const snapshot = createPhysicsWorldSnapshot({
  frameId: "frame-240",
  tick: 240,
  simulationTimeMs: 4000,
  authoritativeTransformRevision: 240,
  secondarySimulationRevision: 240,
  animationInputRevision: 240,
  bodyCount: 1824,
});

console.log(plan.snapshotStageId);
console.log(snapshot.stability);
console.log(cinematicContract.secondarySimulationStageIds);
```

Both `@plasius/gpu-physics` and `@plasius/gpu-physics/browser` export the
read-only `physicsSimulationPlans` catalog. Each profile (`gameplay` or
`cinematic`) exposes `description`, `snapshotStageId`,
`secondarySimulationStageIds` and `stages`. Use `createPhysicsSimulationPlan`
when you also need `profile`, `stageOrder` or `snapshotStability`.

## Exports

- `DEFAULT_GRAVITY`
- `PhysicsRoot`
- `StaticRigidBody`
- `DynamicRigidBody`
- `KinematicRigidBody`
- `physicsDebugOwner`
- `physicsWorkerQueueClasses`
- `defaultPhysicsWorkerProfile`
- `physicsWorkerManifests`
- `physicsWorkerProfileNames`
- `getPhysicsWorkerManifest(profile?)`
- `physicsSimulationStageOrder`
- `physicsSimulationPlans`
- `createPhysicsSimulationPlan(profile?)`
- `createPhysicsWorldSnapshot(input)`
- `@plasius/gpu-physics/browser`

## Worker Profiles

- `gameplay`: preserves authoritative rigid-body stability and scales visual
  transform sync plus contact presentation.
- `cinematic`: keeps authoritative rigid-body work stable while adding
  degradable cloth-assist and fracture-preview jobs.

## Development Checks

```sh
npm run lint
npm run typecheck
npm run test:coverage
npm run build
npm run pack:check
```

## Architecture Docs

- `docs/adrs/adr-0004-authoritative-worker-budget-manifests.md`
- `docs/adrs/adr-0005-stable-world-snapshot-contract.md`
- `docs/tdrs/tdr-0001-authoritative-worker-budget-levels.md`
- `docs/tdrs/tdr-0002-stable-world-snapshot-and-scene-prep-contract.md`
- `docs/design/physics-worker-governance.md`
- `docs/design/stable-world-snapshot-architecture.md`

## License

Apache-2.0

<!-- BEGIN PLASIUS RELEASE INTEGRITY -->
## Release integrity

CI keeps the administrative contributor registry outside Git and npm package
artifacts using exact, case-normalised path checks. CI runs trusted repository
branch pushes (including `main`) and manual branch
validation on `Public CI - Quarantined` with literal `[self-hosted, Linux, X64]`
labels. Both jobs reject pull requests, fork repositories and tags; there is no
caller-controlled runner selector. Package-manager caching and checkout credential
persistence are disabled. Per-ref concurrency and bounded job timeouts constrain
runner use. A feature branch must have an approved immutable-source admission in
the runner group before it can execute; never widen the group or use hosted CI
as a fallback. See [ADR-0007](docs/adrs/adr-0007-trusted-push-self-hosted-ci.md).
Mandatory coverage and artifact admission do not depend on the remote
`platform.public-artifact-integrity.enabled` distribution flag. Disabling that
flag stops staged distribution, not integrity validation.
Publication uses the GitHub-hosted `production` job with Node 24 and a pinned
npm 11.6.2 client. It is token-free and proceeds only while the prepared SHA
is the exact `main` head after successful push-triggered CI. Do not dispatch CD
until the npm trusted-publisher binding is verified.
<!-- END PLASIUS RELEASE INTEGRITY -->

For a device-specific 60 Hz frame budget, call
`await benchmarkPhysicsScene("crash")` from the scenes entry. Choose
`"closed"` for the chamber. Each mode warms up separately, then times
240 two-tick frames from a fresh scene. Resident mode retains state on
the device and checks a final snapshot outside the measured interval.
Readback mode waits for completion and includes mapping and diagnostics.
Both require identical final GPU bytes. Timestamp queries are optional.
Queue wait includes GPU work, so do not add them. A strict pass requires
every frame under 5 ms. Averages per tick divide frame cost by two.

The default C5 fixture uses a reinforced lower service cover with breakaway
clips opposite a brittle panel. Both can still fail under load. The intact
release, brittle fracture and eight-child checks remain mandatory.

The full crash uses the D reference shader. The physically exact K
control was rejected for speed. The alternative structural test below
does not replace the crash verifier.

```js
import { benchmarkC5Impact } from "@plasius/gpu-physics/scenes";
const options = { copies: 2, loadedFraction: 0.5 };
const selective = await benchmarkC5Impact(options);
const full = await benchmarkC5Impact({ ...options, reference: true });
if (selective.stateSha256 !== full.stateSha256) throw Error("Impact drift");
console.log(selective.work, selective.resident.summary.totalMs);
```

Each copy models 215 C5 shell and panel cells, 981 bonds and an infinite
frontal platen. One of these two shells hits the platen while the other
translates freely. Each cell can move in three dimensions. The GPU sweeps each shell through the next frame and compacts loaded
shells for indirect dispatch. One lane owns each bond's force and history.
The test checks both endpoint witnesses against that history, momentum
balance, energy and free flight.
See [the design notes](docs/design/scenes.md) for the experimental force
law, the active tiles and the omitted occupant and secondary contacts.

For an independent scaling test, run the following in a secure WebGPU page.

```js
import { benchmarkVoxelIslands } from "@plasius/gpu-physics/scenes";
const options = { cells: 256, loadedFraction: 0.25 };
const queued = await benchmarkVoxelIslands(options);
const full = await benchmarkVoxelIslands({ ...options, reference: true });
if (queued.stateSha256 !== full.stateSha256) throw Error("Island state diverged");
console.log(queued.work, queued.resident.summary.totalMs);
```

Each detached 16-cell bar translates on its own track. Opposing platens
compress selected bars after eight ticks. The GPU enqueues local constraint
work under compression even though net force and torque cancel. This
isolated axial test has no rotation, inter-bar collisions or fracture.
Use the full crash proof and timing separately. A passing bar benchmark
does not qualify C5 or authoritative PVOX.

For 3D deformation, replace both calls above with `benchmarkVoxelLattice`
from the same entry. Use 256 cells and a loaded fraction of 1 to exercise
both flat and spherical punches. Each 4×4×4 lattice has a compliant seam
and stiff blocks. Check `work.sphericalContacts`, both peak strains and
the final-state hash. The fixture uses prescribed supports and four local
iterations. C5 retains its own 16 iterations and two ticks per display frame.

### Moving rigid bodies in the shell experiment

Call `benchmarkC5RigidImpact()` from `@plasius/gpu-physics/scenes` for a
glancing collision, or pass `{miss:true}` for a clear path. Repeat each
with `reference:true` and compare `stateSha256` and the physical fields
of every trace row on the same adapter. The second ball must roll without
a direct shell hit. See [the fixture and limits](docs/design/scenes.md).
This opt-in experiment leaves the full crash scene unchanged.

The rolling benchmark reports per-body torque errors in kg m²/s and the
number of exchange and reduction groups per frame. To diagnose the previous
N shader, call `diagnoseC5GroundTorque()` separately. It replays N and throws
on the first failed two-tick sample. Use the corrected
`benchmarkC5RigidImpact()` for current hardware measurements.

Pass `{articulated:true}` to the rolling benchmark to include the C5
torso and a sprung neck. The seat rig returns neck angle, head velocity
and torso strain at every displayed frame. The seat and shoulder braces
transmit reaction forces back to the shell. This is a mechanical fixture
with no injury calibration or occupant-to-cabin collision model.

`verifyRollingFloor()` checks one ground step for positive and negative
motion, both below and above the Coulomb cap. `diagnoseC5GroundTorque()`
also retains N's individual substeps to identify the first violation.

### Coupled cabin benchmark

Call `benchmarkC5Cabin()` from `@plasius/gpu-physics/scenes` for the
coupled shell, wheel supports, passenger and loose bodies. Run again with
`{split:false}` for the same scenario without subdivision. Repeat both
with `reference:true` on the same device. See the [design](docs/design/scenes.md)
for proxy shapes, numerical limits and the physical comparison protocol.
This is an experimental mechanical test, with no injury calibration.

`captureC5Cabin()` records the rest pose and 240 mapped display frames.
Serve [cabin.html](tests/browser/cabin.html) beside a browser bundle of
the installed scenes entry exported as `window.api`. Choose Record P,
then open its JSON in [replay.html](tests/browser/replay.html). Use
Record with stage timings for a separate, instrumented run. Use Wall
response only to isolate the experimental child impulse on P. See the design
before interpreting the remaining overlap or timing a run.

The default coupled benchmark and recording use P. Q failed on Apple
Metal. Use `diagnoseC5Cabin({split:false,left:"q-ground",right:"q",rightReference:false})`
to compare identical Q shaders with only the initial scheduling changed.
Inspect `runs[].passed`, `runs[].error`, `compared` and `first` before
using a recording. See the [experiment table](docs/design/scenes.md#r--baseline-and-isolation).

### Coupled scheduling experiments

Use `benchmarkC5Cabin({mode:"partitioned",replicas:2})` to measure a pair
of independent complete cabins in one submission. Each contains its own
shell, rolling supports, articulated passenger, breakable panel and loose
spheres. Choose 1, 2, 4 or 8 replicas. The default remains one P cabin.
The schedule selector in the browser harness also exposes R fused and
the separate fused-wall physical law. Timing is for the entire batch.
Compare `batch` totals and per-cabin `work`, and see the
[experiment protocol](docs/design/scenes.md#s--partitioned-exchange-and-batch-scaling).

For subdivision diagnostics, call `diagnoseC5Fragments()` on P and
`diagnoseC5Fragments({mode:"wall"})` separately. Match each digest and
trace against the corresponding uninstrumented recording. Inspect
`birth` and `records.at(-1)` for the first and deepest child contacts.
Do not use the extra readback passes for performance measurements.

For a single dispatch grid across independent cabins use
`benchmarkC5Cabin({mode:"grid",replicas:4})` or the fused control
`mode:"grid-fused"`. Check `batch.replicaMatch` and `stateMatch`.
Run `diagnoseC5Grid({replicas:4})` separately to test alternating split
and intact rows against single-cabin results on the same device.

For larger independent batches, use `mode:"grid-fused"` with up to 64
replicas. Compare `grid-clock`, `grid-dual` and `grid-mask` individually
before testing their combination `grid-fast`. This experimental name
does not imply a speed result. `await profileC5Grid({mode:"grid-fused"})`
returns a compact 25-frame diagnostic with the 240-frame audit and final
state digest. Use the ordinary benchmark for the latency decision.

For the experimental response to floor and platen support compare
`diagnoseC5Fragments({mode:"support"})` with the baseline diagnostic.
Inspect `birth`, `surface`, `pinned` and the last peak record. Use
`benchmarkC5Cabin({mode:"grid-support"})` for the matching fused schedule.
The separate `octants` and `combined` geometry experiments failed the
secondary-body transfer audit in development. They are diagnostic
controls only. A rejected fragment diagnostic may attach partial
`fragmentEvidence` to the thrown error. See the
[fragment protocol](docs/design/scenes.md#w--release-geometry-and-supported-response).

To inspect substep contact truth use `diagnoseC5Fragments({mode:"support"})`.
The `siblings.releaseWindow` field contains the first 16 substeps after
release. `transfer` compares the secondary body's measured impulse with
the impulses predicted from GPU snapshots. The separate
`verifyC5DebrisStrike()` fixture requires a direct debris impact after
sphere-to-sphere transfer. Use `{reference:true}` for exhaustive checks.
An ordinary transfer benchmark still rejects every direct secondary hit.

For the separate direct debris fixture, use `captureC5DebrisStrike()`
for 241 frames including the initial state and `benchmarkC5DebrisStrike()`
for resident and readback timings. Each call requires a complete impulse
audit. Benchmark timings exclude the audit run and are returned only if
its digest and 240 physical rows match. Use `{reference:true}` for
exhaustive contacts. The independent `{response:"supported"}` sibling
experiment retains the strike requirements. See `audit.siblings` for
geometric disagreements between spherical and clipped contacts.

Run `await verifyC5ClippedContacts()` for isolated GPU checks. The
experimental `{response:"clipped"}` strike path resolves siblings as
axis-aligned octants and uses a signed nearest exit for an embedded ball.
Use the earlier responses only as baselines for this fixture. They use
spherical siblings and assume sphere centres stay outside the solid.
The clipped solver can change the first striker. A different first
fragment rejects the original test and returns diagnostic evidence via
`error.fragmentEvidence`. No timing or accepted replay is implied.

Use `verifyC5ClippedStrike()` for a separate predicted-contact test,
`captureC5ClippedStrike()` for its replay and `benchmarkC5ClippedStrike()`
for grid timing. All accept `{reference:true}` to disable pruning. The
package checks each live octant against the secondary sphere before
reading the next state. The first closing prediction must agree with
the first witnessed impact. Inspect `forecast.first` and the transfer
residuals. The child-288 regression above remains independently enforced.

### Shared impact yard

From the opt-in `@plasius/gpu-physics/scenes` entry, call
`captureC5SharedWorld({layout:"rack"})` for six additional rolling bodies
or use `"dense"` for fifteen. The car, belted rig, fracture octet, original
sphere pair and all targets interact in one world. The reference is
`captureC5ClippedStrike()`. Use `reference:true` for exhaustive comparisons,
`verifyC5MissingContact()` for the omitted-pair control and
`benchmarkC5SharedWorld({layout:"dense"})` for audited grid timing.
Inspect `audit.world.pairs` for the first contact and cumulative impulse of
each sphere pair and each cell-to-target pair. See the
[fixture protocol](docs/design/shared-world.md) for units and limitations.

### Impact sparks

In a WebGPU secure context, use the installed scenes entry. The existing
vehicle solver first records four seconds of the dense yard. Then GPU sparks
advance live over those recorded poses. A 16:9 canvas overlays the yard.
See [fixture and limits](docs/design/impact-sparks.md) and
[the browser example](tests/browser/sparks.html).

```js
import { captureC5SharedWorld, openImpactSparks } from "@plasius/gpu-physics/scenes";
const scene = await captureC5SharedWorld({layout:"dense"});
const sparks = await openImpactSparks(scene, {canvas});
try {
  for (let frame = 0; frame < 240; frame++) {
    await new Promise(requestAnimationFrame);
    await sparks.next();
  }
} finally {
  sparks.close();
}
```

### Finite impact yard (draft, opt-in)

The [material yard](docs/design/material-yard.md) uses a yielding deck and
breakable posts, wall and crates. The existing fixed platen and spark scenes
remain controlled regression tests. Run this in a secure WebGPU browser with
the **candidate** installed.

```js
import { captureMaterialYard, verifyYardRamp } from "@plasius/gpu-physics/scenes";
const shots = [];
for (const speed of [1.5, 6, 12]) shots.push(await captureMaterialYard({ speed }));
verifyYardRamp(shots);
console.table(shots.map(({ summary }) => summary));
```

The [material yard controls](docs/design/material-yard.md) include optional
axis masks and a separate overloaded deck corner. The original search is
the default. The overload uses a real initial impulse and a falling receiver.
Use the optional `masonry: true` scene and `tests/browser/brickwork.html` for staggered courses and direct-impact shattering.

In the material yard, `striped:true` selects an experimental spatial search.
`masonry:true, anyImpact:true` applies the pressure test to any incident
body. For the separate falling-block test add `speed:1.5, striker:true`.
The original search and vehicle-only reference remain available.

### Vehicle stability before contact

In the [material yard](docs/design/material-yard.md), select **Elastic bracing**
and **Gravity**, **Roll** or **Top brick**. Use **Side cutaway** to see the
occupant. The original and wheel-only variants isolate the effect of bracing.
The API defaults to the previous vehicle for reproducibility. This example
uses a physical WebGPU device when one is available.

```js
import { captureMaterialYard, verifySupport } from "@plasius/gpu-physics/scenes";
const trace = await captureMaterialYard({
  speed: 1.5, masonry: true, anyImpact: true, striped: true,
  support: "braced", trial: "rest"
});
console.log(verifySupport(trace));
```

For the [material yard](docs/design/material-yard.md), add `ledger: true` to a
mapped masonry impact and call `verifyWallLedger(capture)` from `/scenes`.
This distinguishes signed momentum transfer including rubble from the older
normal impulse counter. Use `yardYawProbe(5)` to quantify the straight-line
model's resistance to rigid yaw. Neither diagnostic changes the load ramp.

For the experimental vehicle, choose **Experimental axial truss** in the
[material yard](docs/design/material-yard.md) or pass `support: "truss"`.
Run `await verifyYardTruss()` from `@plasius/gpu-physics/scenes` for the
isolated WebGPU spring checks. The default vehicle and AG braced reference
remain available. This experiment does not provide rotating brick colliders.

Choose **Progressive crush** in the [material yard](docs/design/material-yard.md)
to compare the same body with sacrificial rail, diagonal and hood links.
The package reports instantaneous nose length, permanent rail shortening
and plastic work separately. This is a numerical experiment with illustrative
materials. It does not predict vehicle safety.

```js
import { captureMaterialYard, assessCrush } from "@plasius/gpu-physics/scenes";
const run = await captureMaterialYard({
  speed: 12, masonry: true, anyImpact: true, striped: true,
  support: "fold", ledger: true
});
console.log(assessCrush(run));
```

For a separate mechanism audit, add `energyAudit: true` to the mapped
ledger example and call `verifyYardWork(run)` from the same entry.
The [work ledger](docs/design/material-yard.md) separates contact, damping,
retained deformation and numerical terms. For the supported steel witness
choose 6 m/s. The earlier 12 m/s steel stress case failed energy balance. See the AL integration and qualification notes.


## Authoritative solid bond fracture settlement (V1)

Use `@plasius/gpu-physics/fracture` for portable, renderer-independent
settlement of a **previously accepted** physical bond-severance decision.
It is not a damage or spell-force solver, PVOX byte decoder, catalog editor,
or a replacement for the existing GPU scene simulation.

```ts
import { createPvoxFractureSettlementV1 } from '@plasius/gpu-physics/fracture';
import type { PvoxFractureSourceV1, PvoxFractureCommitV1 } from '@plasius/gpu-physics/fracture';

// Provided by the authenticated host after PVOX solid collision, reviewed
// physical inventory/mass/bond evidence, and placement journal validation.
declare const verifiedSolidProjection: PvoxFractureSourceV1;
declare const acceptedBondChange: PvoxFractureCommitV1;

const settlement = createPvoxFractureSettlementV1(verifiedSolidProjection);
const result = settlement.apply(acceptedBondChange);
const fragments = result.snapshot.fragments;
```

The host owns authorization, asset/journal attestation validation, actual
physical force and bond-failure decisions, and correspondence between the
accepted severance and canonical collision edit. The source is an explicit
`geometryMode: 'solid'` and `occupancyKind: 'verified-solid-collision'`
projection of complete occupied cubic cells, reviewed material region
inventory, positive quantized cell masses and explicit face-neighbour bonds.
Shell/render LOD occupancy cannot establish physical interiors. The current
released shell-only compiler is not a complete solid/destruction source.

The settlement checks exact placement/base/page-set/grid identity, current
revision/root/previous journal hash, and sequential resulting link. It removes
only existing active bonds explicitly accepted by the host. Adjacent cells
without a reviewed bond are not welded. A cut through a cycle does not split
a body while another bond path survives. An exact recent operation replay
does not sever twice; stale, conflicting, foreign or already severed requests
fail closed. Precommit cancellation or malformed input leaves the in-memory
state unchanged.

Each component contains the original ascending occupied cell indices, remaining
bond pairs, stable minimum cell index anchor (within source placement), exact
mass in integer microkilograms, exact material-region mass/count ledger, cell
bounds, metric centre of mass and symmetric inertia tensor about the centroid
`[xx, yy, zz, xy, xz, yz]` in kg m². No cell is deleted or duplicated.
The placement link is the source journal anchor for the fracture transaction,
not a claim that every newly detached fragment still belongs to that canonical
placement. The host chooses distinct fragment placements, reconciles dirty
collision occupancy and transfers momentum through its authoritative dynamics.
The returned dirty bond bounds cover severance endpoints only, not the complete
world dirty region after moving fragments.

This first slice is deterministic, bounded, CPU topology/physical-property
settlement. It does not compute break thresholds, impulses, dynamic body
motions, material phase changes, canonical roots/patches or signatures, and
does not publish or persist the result. The host retains the accepted
operation history for durable replay. See [ADR-0011](docs/adrs/adr-0011-pvox-fracture-settlement.md).

### Occupied voxel capsule contact

`createOccupiedVoxelCapsuleColliderV1` from `@plasius/gpu-physics/collision`
compiles a bounded, immutable union of independently validated occupied-cell
profiles (`schemaVersion: 1`, local grid origin/dimensions, cell size, dense
linear occupied indices). It checks a world-space upright capsule sweep using
the same native physics sphere/AABB kernels, uniform scale, yaw and explicit
mirrored-Z placement. The result reports blocked, actual positive initial
overlap and the explicitly opted-in legacy retreat. Geometry and transform
must come from trusted authoring/host data; neither renderer visibility nor a
client contact claim establishes authority. Legacy retreat is strictly
outward from the fixed local asset centre, only if already overlapping, and
never authorizes a fresh incoming sweep or contact with any other object.
No scheduler, GPU, permission or save mutation is performed by this pure
portable query. The maximum single displacement is 16m; streaming callers
must still admit known local occupancy and bound actual simulation steps.
