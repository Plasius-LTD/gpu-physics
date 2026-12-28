## Package-owned WebGPU qualification
Add an opt-in typed @plasius/gpu-physics/scenes subpath. Preserve existing root, browser and collision entry points. Use the supplied C5 and chamber references. All scene setup, GPU commands, integration, contacts, articulation, damage, splitting and numerical acceptance stay inside the package. The independent installed page can select scenes, pass options, play back package readbacks and draw only. No CPU simulation or silent fallback. No live data, telemetry, app routes, paid resources or service changes.

Test red first. Require real WebGPU dispatch and readback, rejecting absence and no-op. Compare 200-ball closed/open and disabled contacts, rigid and articulated stops, capsule contacts, debris/movable world, braced torso, separate mount/material failure and eight-child subdivision. Verify default crash through 480 steps with 97 sampled states, reference metrics and negative controls. Document axis-aligned PBD, sampled penetration, uncalibrated inertia and lack of general continuous collision detection. Not authoritative PVOX or streamed-world work. Bound input sizes, report errors and dispose GPU resources. Run package tests, lint/types/build, coverage >=80%, pack and exercise actual installed public entries with no workspace links. Provide reproducible proof and self-contained accessible local review HTML. Preserve release controls. Candidate PR only, no merge or publication.

Existing remote gpu-demo.scene-fidelity.enabled governs downstream demo adoption. Enabled permits reviewed adoption only. Missing or disabled retains existing demos. Roll back adoption by restoring their previous package pin. No flag mutation, product access or capability change. Offline verification is independent of rollout. Follow FLAGS_AND_CAPABILITIES.md, NFR.md, AGENTS.md and WORKFLOW.md. No workflow or runtime dependency changes intended.

### Model and measurements

The seeded chamber uses equal spheres, 120 fixed ticks per second and four
pair passes per tick. A closed and an open run each span 1,200 ticks, sampling
every 120. Require finite results, over 100 pair, wall and floor hits each,
sampled overlap below 0.10 m, floor clearance above −0.00002 m and speeds below
60 m/s. Only the open run permits and requires escapes. Check the normal impulse
and energy independently at restitution 1 and 0.5. At tick 120 the otherwise
identical closed control must exceed 0.10 m overlap with zero pair dispatches.

C5 uses 338 slots and 1,021 edges. Project constraints, fit the core, resolve
voxel, particle and limb contacts, and update material state on the GPU.
Read back active groups and surviving bonds to classify connected parts.
The 20 isolated cases include disabled passes, six directed mid-limb hits,
moving supports, a rigid torso impulse, joint stops, debris transfer, an
intact detached panel, a cracked panel and conservative eight-child splitting.
The default 10 m/s unbelted run samples tick zero then every five ticks to 480.
Require finite samples, maximum escape under 5 mm, sphere and limb penetration
under 40 mm, joint error under 0.15, torso strain under 4%, angle violation
under 8 degrees and hinge violation under 0.12 in axis dot product. Require
actual barrier and debris-to-object hits, an intact free panel and child voxels.
These sampled limits cannot exclude between-frame crossings. The cabin uses
axis-aligned cells and position-based dynamics without calibrated per-body
angular inertia or general continuous collision detection.

### Independent consumer

Build with the pinned Node version, run npm pack and install that archive in a
fresh directory outside the checkout. Bundle the README example there. Verify
the bundler consumes the installed dist/scenes.js. Use localhost in a WebGPU
browser. Record the browser and adapter, the report and raw frames. In isolated
test contexts remove navigator.gpu, then separately suppress dispatchWorkgroups.
Both the chamber and C5 first step and the fixture suite must reject. A mapped
buffer alone proves nothing. No camera or page state is part of acceptance.
A full run returns 29 checks. The shorter suite returns 26 with no C5 trajectory.
Do not infer physical GPU throughput from software adapter timings.

### Bounded capture and contact cost

A capture encodes one pass per requested snapshot. Consecutive fixed steps
inside a snapshot share a pass. All snapshots use one queue submission and
one mapping of a reusable staging buffer. The public limit is 12 snapshots
and 120 total ticks per call. Readback arrays belong to callers. The serial
dummy projection uses its current state in place, avoiding a full buffer copy
on each of 16 iterations. The sole invocation already reads and writes that
same state for both serial sweeps.

Each contact workgroup rebuilds conservative bounds on contiguous groups
of eight slots from its current source, including newly activated children.
All invocations participate in the barrier before out-of-range slots return.
The capacity is 512 slots and the fixed C5 scene uses 338. Traverse candidates
in original order. Skip only disjoint groups and the already excluded car
prefix for car-to-car contacts. Rebuild for limb contacts after body contact
resolution. Cache up to 64 segment bounds, using the ordinary narrow phase
for any additional segments. Keep the same time step, contact shapes, order,
iteration count, fracture tests and dispatch counts. A 48 m/s cross-block
fixture compares direct impact, disabled contacts and a 1 mm near miss. It
tests a sampled impact, so it does not establish continuous detection.

### Performance observations for PR #49

Chromium 156.0.8078.79 on Google SwiftShader (software WebGPU) ran the original
C5 solver, the packed bb66803 package and this revision in separate pages on
the same machine. The original adapter uses the same audit, fragment analysis
and drawing functions as the consumer. Each C5 session advanced 104 ticks,
warmed up four single steps and recorded 24 one-tick samples through tick
132. Each seeded closed chamber warmed up four two-tick steps, then ran
40 two-tick samples. Each cell reports median / nearest-rank p95 in ms.

| Workload | Public step | GPU pass | Wait for map | Decode + audit | Separate canvas draw |
|---|---:|---:|---:|---:|---:|
| Original C5 | 205.1 / 250.7 | 199.2 / 244.7 | 200.8 / 245.8 | 4.3 / 6.4 | 11.9 / 18.2 |
| C5 bb66803 | 225.5 / 276.4 | 218.7 / 266.5 | 219.5 / 268.6 | 4.6 / 10.2 | 11.5 / 23.6 |
| C5 revised | 89.1 / 100.7 | 82.6 / 96.4 | 83.6 / 97.2 | 3.5 / 5.5 | 11.0 / 17.8 |
| Chamber bb66803 | 17.0 / 24.5 | 14.8 / 21.3 | 16.2 / 23.5 | 0.7 / 1.4 | 14.2 / 18.5 |
| Chamber revised | 12.0 / 15.1 | 10.3 / 13.3 | 11.4 / 14.4 | 0.5 / 0.6 | 11.2 / 14.5 |

GPU pass times use optional WebGPU timestamp queries in the test harness.
Wall measurements use performance.now. Mapping waits include queued compute,
so adding the two columns would double count work. Median command encoding
and submission each took at most 0.1 ms. Draw includes a one-pixel flush of
a 960 × 540 canvas. Instrumentation, load and run order affect these numbers.
The original and bb66803 shaders are identical, as are the chamber shaders
before and after. Differences between those identical kernels are not a
measure of JavaScript module overhead.

The revised C5 sustained 11.19 simulated ticks per wall second excluding
drawing, versus 4.33 before. A separate five-frame capture test reached
11.30 ticks per second and cut five mappings to one. At 120 simulated ticks
per second this adapter still requires buffering or offline playback. No
physical GPU or real-time browser frame rate is certified by these tests.
