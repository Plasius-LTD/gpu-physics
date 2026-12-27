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
