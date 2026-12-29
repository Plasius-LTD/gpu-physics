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

The current full solver is D (17302b4). Sections on later queue, fusion
and cache experiments describe historical controls only. See the final
section for the independent structural benchmark.

A capture encodes one pass per requested snapshot. Consecutive fixed steps
inside a snapshot share a pass. All snapshots use one queue submission and
one mapping of a reusable staging buffer. The public limit is 12 snapshots
and 120 total ticks per call. Readback arrays belong to callers.

Each sweep schedules distance, angle and hinge operations in dependency
layers. Each endpoint's next operation must follow its preceding operation.
At most eight independent operations share a layer, with a storage barrier
between layers. Repeated endpoints in a hinge still combine their gradients.
The split path runs two sweeps, sixteen contact iterations and 68 dispatches per C5 tick with fused contacts.

The workgroup builds per-axis occupancy masks over the current positions.
Each word covers 32 consecutive body IDs. Mark every cell touched by each
active body's bounds. The cell mapping is monotonic and clamps overflow to
its end cells. Intersect the three axis masks and visit set bits in ascending
order, then use the original narrow phase. Clamping can admit extra pairs
but cannot exclude an intersecting interval. An expanded box check filters
coarse-cell candidates before the connectivity lookup. Dormant children
enter the masks immediately upon activation. Capacity remains 512 slots.

The following queue describes the rejected I experiment. K uses the
full ordered path at every occupancy. Limb evaluation reads the
newly projected bodies directly. A 256-lane
workgroup builds up to 16 capsule bounds and visits each slot once for
candidate generation. An active voxel reserves an ordered run of jobs
with one atomic addition. Each job uses the reference twelve-step search and scalar weight expression
for each of its three receivers.
Joint receivers gather positive bits in ascending edge and voxel order.
Voxels gather by edge order. No floating-point atomics or host contact
filter participate. If the candidate count exceeds 192 or there are more
than 16 capsules, every receiver evaluates the full ordered list instead.
The queue never limits the number of physical contacts.

For C5 both contact phases share one group. A two-tick frame submits
164 workgroups over 72 dispatches. The returned submitted
counts cover the 480 measured ticks of one benchmark mode. These counts
cannot measure occupancy or the latency of a single larger workgroup.
Core fit and sequential dependencies remain. Test cases at 1, 191, 192,
193 and 256 simultaneous candidates compare joint and voxel velocities to
the pre-queue solver.

For each fused core fit, 256 lanes gather positions and rest data into at most
16 KiB of workgroup memory. Mass and covariance sums retain ascending
slot order and the same polar iterations.
Controls include a dense overlapping cluster beyond the grid boundary,
a pair spanning bit 31 and the next word, and 48 m/s impact, near miss
and disabled-contact cases. These are discrete tests, not continuous detection.

### Intact release across devices

An Apple M2 Max run of 1825a89 reached tick 480 with no sampled complete
detached panel. Two-cell debris did not satisfy the existing three-cell
requirement. The original lower front panels used weaker cohesion (0.10)
than their clips (0.11). A small trajectory change could produce cracking
before detachment. The revised negative-Z lower cover uses the same 0.32
cohesion as the side panels and 0.06 clips. The other lower panel retains
0.10 and 0.11. The scales remain independent. All failures still require
measured load. No time trigger, unconditional detachment or relaxation of
the sampled acceptance rules is used. These dimensionless limits describe
a constructed test fixture, not calibrated material properties.

### Physical baseline and frame budget

With four warm-up frames and 236 measured two-tick frames through tick
480, Chrome on an Apple M2 Max reported these times in milliseconds.
This is the original whole-step harness, separate from the new benchmark.

| C5 revision | GPU median / p95 / p99 / max | Wall median / p95 / p99 / max |
|---|---|---|
| bb66803 | 29.426 / 29.884 / 29.950 / 30.147 | 32.8 / 34.4 / 35.0 / 35.3 |
| 1825a89 | 20.120 / 21.037 / 21.824 / 22.479 | 23.2 / 24.4 / 25.9 / 26.5 |

At 60 Hz, the target is strictly under 5 ms for both 120 Hz ticks together.
The 1825a89 closed chamber had a 2.0 ms median wall cost but an 11.9 ms
outlier over 596 frames. Neither historical wall-time run met the strict
worst-frame requirement.

Run benchmarkPhysicsScene on an installed candidate. Each mode warms up
ten frames on a separate solver and times 240 fresh frames. Queue wait
includes GPU execution and scheduling. Never sum it with GPU timestamps.
Timestamp resolution is device dependent. Per-tick values halve two-tick
samples. Resident mode checks a snapshot only after the last measured
queue completion. The paired mode also maps and audits every frame.
Final state bytes must match. Contact counters come from the readback run.
Timing and physics qualification are separate. Run verifyPhysicsScenes as
well and retain the adapter identity with both reports.

### M2 Max qualification of 4196d7c

The installed package passed 29 checks and six rejection controls on the
Apple M2 Max with 97 sampled C5 states. At peak there were three intact
detached panels and 24 microfragments, with no sampled cabin escape.
Both scene pairs matched final state bytes. The paired benchmark measured
these costs in milliseconds for two ticks, ordered median / p95 / p99 / max.

| Mode | GPU timestamps | Wall |
|---|---|---|
| C5 resident | 11.076 / 11.796 / 11.993 / 12.059 | 11.6 / 12.3 / 12.5 / 12.6 |
| C5 mapped | 14.057 / 16.450 / 17.564 / 17.891 | 17.0 / 19.5 / 20.4 / 20.5 |

The chamber measured 1.4 / 1.5 ms resident and 1.7 / 1.8 ms mapped wall
median / p95. C5 missed the target even without mapping. The separate
drawing harness measured 14.4 / 25.2 / 29.8 / 36.2 ms C5 wall. Split-pass
diagnostics at offsets 120, 256 and 336 ranked limb contact first and
body contact second. Splitting changes scheduling, so these individual
costs cannot be added to estimate the resident frame.

The parallel limb and core changes above require fresh hardware
qualification. If contact still dominates, next test evaluating each
capsule/voxel pair once into a bounded GPU buffer, then gathering the
three signed contributions in original order. Measure the extra dispatch
and memory traffic against the current approach before adopting it.

### Combined constraint projection

The default crash has 151 rigid-fit members and 15 articulated members
among 338 slots. The fused path reads the previous iteration's immutable
state for every distance projection. One workgroup owns all articulated
outputs, waits for their projections, then solves two ordered rig sweeps.
On alternating iterations another group gathers the projected core,
fits the transform in the original slot order and applies it locally.
In I this second group first computed one stress vector per edge, then
receivers gather in adjacency order with separate mass weights. Exact
rest-length edges count toward normalization but need no correction.
Broken or degenerate edges contribute neither. Barriers separate stress,
projection, scratch reuse, rigid fit and contact. A foreign joint endpoint,
overlapping membership, subdivision involving either group, more than
1,024 edges or a rig exceeding 64 slots keeps the split projection path.

Common velocity on three live panel cells permits a shared translation
during prediction only. A differential velocity or missing member expands
the predictor immediately. Individual boundary responses, all local strain
tests and all contacts remain active even on a translation tick.

One 256-lane contact group reads the projected output and updates up to
two bodies per lane. A storage barrier freezes post-body positions during
limb evaluation. A second barrier precedes simultaneous application.
The axis bins become queue scratch only after all broad-phase reads.
Integration, damage, subdivision, sixteen two-dispatch iterations and
finalization total 36 dispatches per default tick.

This reduces scheduling work. It leaves per-slot integration, projection
and boundary checks in place. The 96 initially dormant children return
early except when evaluating activation. Damage visits 1,021 links once
per tick, rejecting broken links. Projection revisits live adjacency.
The contact grid prunes body pairs and excludes car self-contact. Limb
contact still checks potential voxel receivers and endpoint neighbourhoods.
A loose body remains dynamic. An apparently intact chassis may be carrying
strain from a distant contact, so absence of a local hit cannot justify
skipping the internal constraints or freezing the panel.

### Physical qualification before fusion

On the Apple M2 Max, 37985dd passed 29 checks and six rejection controls.
A loaded B-C-B comparison recorded resident two-tick wall medians of
57.35, 33.1 and 56.8 ms, with p95 of 127.8, 95.4 and 120.6 ms. The
middle GPU median / p95 were 32.375 / 94.831 ms. This bracket and the
earlier lower-load 4196d7c run have very different operating conditions.
Neither establishes the 5 ms goal. Repeat the hardware checks on each
new build.

### Historical GPU candidate reuse · reproduce only from e2af976

The first body-contact pass of each fixed tick runs after damage, activation
of any children, and projection. It records the exact input position and
radius of every slot and writes a bit set of geometric neighbours for each
active receiver. Storage follows the immutable link table in the same
device buffer. Each row needs four anchor words and ceil(n/32) mask words.
At 338 slots the cache is 20,280 bytes. There is no extra pass, queue wait,
map, CPU simulation or new binding. Dormant slots cannot activate during
an iteration. Rebuild before the next tick's contacts even if that tick
belongs to the same command buffer.

For each axis let the anchor separation be s and the sum of radii be r.
Both bodies can move by at most 0.04 m from their anchors without invalidation.
An overlapping pair must therefore have s <= r + 0.08 m. Expand the query
by that combined amount, the existing relative rounding allowance and
another 0.0001 m. The monotone clamped grid can add candidates. Filter the
superset by expanded axis bounds, then use the original exact bounds and
narrow phase. Radius, group and topology are fixed during these iterations.
Only geometric membership is cached. Recheck live links and solve current
contacts in ascending ID order on every pass.

Every later contact workgroup checks the current projected positions against
the immutable anchors before reading any candidate. A changed radius or an
axis displacement exceeding 0.04 m marks a slot invalid for that pass.
An invalid receiver scans every eligible slot. A valid one ORs the invalid
bits into every corresponding cached word. This covers corrections from
impulses, constraints, boundaries, supports and limbs on either participant.
A return inside the margin is safe because current positions are compared
to the original anchors, never to the previous iteration. No intermediate
motion is used as a substitute for continuous collision detection.

A quiet attached region with no eligible neighbours has empty contact rows.
Locally touching rows revisit their candidates. Loose debris and supports
crossing the allowance take the fallback path. This partitions contact work
only. Internal stress, activation, damage, core fit, joint limits and capsule
contacts retain D's full resolution. Frequent invalidations can cost more
than a fresh grid. Run the paired physical benchmark before selecting this
path over the D baseline.

#### Reproduce the controlled comparisons

From the package root, bundle the supplementary browser test with the
existing development toolchain.

```sh
./node_modules/.bin/esbuild tests/browser/contact-cache.js --bundle --format=iife --global-name=cacheTests --outfile=/tmp/contact-cache.js
```

Load the bundle into an isolated local WebGPU test page and call
`await cacheTests.verifyCache()`. The test records candidate visits in
a spare diagnostic field and compares every body and bond on each tick
with fresh-grid and exhaustive scans. The exhaustive variant still excludes
self, same-car and linked pairs by the fixture rules. It bypasses the grid,
prefix and early box filter. A deliberately unguarded variant must miss a
contact caused by another collision. All instrumentation is test-only.
Counts include slots visited before shape and connectivity rejection.
The full installed public-entry suite is a separate qualification.

### Isolated island benchmark

Use benchmarkVoxelIslands with cells of 64, 256, 1024 and 4096, loadedFraction
of 0, 0.25 and 1, and reference both false and true. Each 16-cell bar
moves on a separate track, translating by 1/1024 metre per fixed tick
without angular loading. Initially all local displacements are zero.
The selected bars meet opposing kinematic plates after eight ticks.
Travel increases by 5 mm per tick to 80 mm per end. These equal loads
cancel in net force and torque. The local penetration drives activation.

A GPU classification dispatch updates aggregate translations, appends
affected IDs and sets an indirect dispatch count. Each active bar uses
one 16-lane workgroup. One writer owns each cell in sixteen Jacobi
iterations. A barrier separates reads and writes. A four-stage tree
reduction computes peak axial strain. Activated bars stay active.
Two counter buffers permit two ticks per command submission. Separate
storage for each bar prevents conflicts regardless of append order.

The reference mode refines every bar. Each run verifies both contacts,
positive strain, symmetry, translation, no spurious unloaded deformation,
and equivalence of resident and mapped bytes. Compare stateSha256 between
the adaptive and reference reports. Only the per-bar solve counter is
cleared for that comparison. Work counters report executed island ticks,
two endpoint contact indicators per loaded bar per tick when both plates
engage, 15 bond projections per iteration per refined bar, and total
classification plus refinement workgroups. Work is measured over all
480 ticks, excluding ten warm-up frames.

This is an independent axial contact benchmark. Disjoint tracks and
fixed local orientation are essential preconditions. General connected
crash structures can exchange angular momentum, rupture and transmit
stress through the fitted chassis. They keep the original full C5 physics.
Do not infer general cluster sleep, angular inertia, continuous collision
detection, authoritative PVOX compliance or physical GPU speed from this
benchmark. Run the full crash on the intended hardware separately.

### Volumetric controls

Use benchmarkVoxelLattice with 64, 256, 1024 and 4096 cells and loads
0, 0.25 and 1. Round the fraction to whole 64-cell blocks. Each block
has 144 axial and 216 diagonal bonds. Links across the centre have
stiffness 0.35 and others 0.9. Even blocks compress between planes,
odd ones between 0.5 m spherical punches, with independent checks for
penetration, mirror symmetry and transverse response. Each selected
block wakes after eight ticks and remains refined. Compare with the
full solver using the same four local iterations. Keep block contacts
and the timing separate from the coupled crash. These blocks do not
model inter-block interaction, rotation or fracture.

### Candidate K and the physical reference

The Apple Metal factorial test in tests/browser/isolation compared 15
early and 15 full runs. Shared stress diverged at tick 1, queued contacts
at tick 155. Panel prediction and the two direct controls individually
matched D. K combines these three exact source slices. The chassis group
now uses projectBody per receiver. Limb resolution always uses the direct
ordered scan. Retain the now-unused stress helpers and the queue setup
for this controlled comparison only. No reduction in solver iterations
or sampling is permitted. Reassess cleanup separately after measurement.

Run D, K and D again on the same adapter. Compare the six early frames and
all 97 full states, excluding only the checked dispatch counters. Require
all 29 fixtures and six rejection controls. Separately compare 240 measured
frames after 10 warmups with two fixed ticks per frame. Record resident
wall p95 against 5 ms and report GPU timestamps and mapped costs separately.

Only if the combined reference holds, evaluate rigid islands against full
work at identical cadence. For pure translation with no external forces
test constant momentum and kinetic energy against an analytic free body.
For isolated impulses measure momentum change against applied impulse.
Check kinetic loss against restitution for isolated frictionless impacts.
Use tolerances derived from the full reference and f32 error for each
fixture before optimizing. For forced or dissipative scenes include
external work and dissipation rather than assuming constant kinetic energy.
Require local activation on balanced compression, propagation to remote
bonds, topology changes and wake on moving supports. Keep a full-work
fallback for uncertain bounds or stresses. No general rigid-island or
authoritative PVOX claim follows from the isolated lattice benchmark.

### Spatial C5 structural test · L

The full C5 verifier uses D again. K restored the physical replay but
its M2 Max resident p95 was 188.5 ms against D at 62.9 and 72.8 ms.
Fewer workgroups alone proved an unreliable performance indicator.

benchmarkC5Impact selects all 191 occupied chassis voxels and all 24
panel cells from makeScene. It keeps 981 original bonds including
cross-region attachments. There are 61 spatial tiles per shell. In L, two independent directed
history writes disagreed on Apple Metal. The loaded runs were invalid.
M stores 981 canonical histories per shell with one GPU owner per link.
The force kernel reads the same frozen positions and velocities for every
bond. It updates its history once and stores an oriented vector. A separate
dispatch gathers in stable adjacency order with opposite signs at the
endpoints. Each cell copies a witness history to readback only. Both
witnesses must exactly equal the owner, and each active edge and cell must
have advanced the expected number of substeps. No witness drives physics.

The unloaded frame translates exactly. The only external load in this
test is the fixed platen. No force can arise in a translated rest shell
before contact. One 16-lane classifier group sweeps each shell's front
through the next two ticks and builds a compact list plus two indirect
dispatch commands. A potential contact activates the entire shell before
the first substep of that frame. It remains active even after fracture.
There is no sleeping neighbor across a loaded bond. Copies are independent.
This rule is insufficient for additional external bodies or initial stress.

Each 120 Hz tick has 16 symplectic Euler substeps. Each active copy uses
16 groups of 64 bond lanes followed by four groups of 64 cell lanes per
substep. A frame with no platen encodes only the classifier in selective
mode. Otherwise it encodes 65 dispatches, including zero-count indirect
calls on approach. Report populated workgroups separately from commands.
Counts use the GPU activation clock checked against swept onset, per-edge
evaluation counts and per-cell integration counts. The solves field keeps
tile-equivalent substeps for compatibility. It is not a dispatch count.
The digest omits activation offset and work counters only. It includes
force, history, strain, carrier motion and both copied witnesses.

Accelerations use an experimental axial spring and dashpot. Base
stiffnesses for chassis, crush and clip bonds are 90000, 45000 and
9000 N/m times C5 stiffness factors, with damping 45 N s/m. A uniform
structural stiffness on clips did not release a mount in the first
trial. Clips were then assigned one tenth the structural stiffness.
Retain dimensionless C5 failure limits, separate cohesive and mount
damage, and plastic shortening. These parameters are uncalibrated.
The platen removes incoming normal velocity. It does no positive work.

Acceptance compares selective and full refinement on the same adapter.
Require matching final bytes except tile work counters, matching physical
trace metrics, zero free-flight displacement in the moving frame, uniform
clock advance, no wall intrusion above 10 micrometres after projection,
and equal reciprocal damage. Per shell the momentum residual including
platen impulse must remain below 0.1% of initial momentum. Kinetic plus
recoverable elastic energy must not exceed 102.5% of initial kinetic
energy at a sampled frame. These are engineering limits for sampled
integration error. They do not establish continuous conservation. Loaded
runs require impact, permanent crush, mount failure and transmitted rear
strain. Test free translation, one loaded shell, and mixed copies.
Copies are independent collision domains. Compare resident GPU and wall
times separately from mapped CPU validation.

There is no angular aggregate, self-collision, ground, wheel, occupant,
secondary body impact or subdivision in this slice. Released material
continues dynamically against the platen only. The next integration needs
swept contact candidates across moving domains, reciprocal impulses and
angular inertia, active-set expansion on new contacts, articulation and
fracture child insertion. Compare each with a full-work oracle before
considering a replacement for D. Keep D's coupled checks mandatory.

### N · Two-way moving contact

Use `tests/browser/rigid.html` with the installed scenes bundle. Both runs
sweep the same translating 215-cell shell toward an infinite plane at
x = 3.5 m. For the loose interaction only, cells have spherical proxies
at their actual centres and radii. A 35 kg sphere of radius 0.42 m initially
rests at (−1.5, 0.42, 1.19) m and drives a second 12 kg sphere of radius
0.32 m at (−0.8, 0.32, 2.08) m. The negative control translates both
10 m in z. This is a horizontal test rig with shell weight compensated.
The loose bodies experience gravity. The floor is frictionless for shell
cells, rough for the balls. The wall is frictionless for both.

The first sphere's near extent advances the whole-shell wake bound even
on the miss path. Before that bound the shell translates uniformly and
the supported spheres are in exact equilibrium. No deactivation follows
contact. Each 1/1920 s step freezes canonical stresses, exchanges impulses
in a 256-lane group and gathers cell forces. The same impulse drives
opposite endpoints. Central, inelastic contacts use inverse mass and 15%
overlap bias. Floor slip accounts for solid-sphere inertia 2mr²/5. The
tangential impulse is capped at 0.38 times the normal impulse. World
angular velocity advances a normalized quaternion. Contact counters
count impulse-bearing substeps per pair, including sustained contact.
The trace tracks metres, seconds and radians. Depth is maximum sampled
overlap before correction. FloorImpulses counts friction applications.

Require reciprocal impulses by count, normalized linear momentum error
at most 0.001 after external impulses, spin momentum within 0.001 kg m²/s
of accumulated ground torque impulse per axis, unit quaternion within
1e-5, sampled loose overlap at most 25 mm and total mechanical energy
at most 1.025 times initial kinetic energy. Energy includes rotation and
gravitational potential relative to the supported position. Each sphere
must move and rotate in the glancing case. Only the first may receive
shell impulses. Neither may move in the miss case. Require remote strain,
plasticity, mount failure and wall reaction in both. Glancing contact may
change platen arrival so only the miss retains M's ballistic onset check.

The extra exchange costs 32 encoded indirect dispatches per two-tick
frame, one populated group per active substep. No performance inference
follows from the work counts. Discrete contacts, spherical proxies and
the single-shell bound exclude general CCD, calibrated vehicle dynamics,
arbitrary rotating polyhedra and inter-shell contact. Occupant, joint
and subdivision coupling remain outside this experiment.

### O · Independent angular balance and conservative contact work

N accumulated angular velocity and impulse separately. The old failing
hardware trace lacks the residual, so its numerical cause is open. The
diagnostic reproduces the original WGSL and checks each two-tick readback.
Errors include body, tick, axis, inertia, angular velocity, stored and
inferred angular momentum and friction exposure.

In O the authoritative spin state is angular momentum. Accumulate coarse
binary multiples of 1/4096 kg m²/s and carry the remaining signed x,z
increments in two fine components. This avoids repeated rounding of tiny
impulses against a large running value. The vertical component stays zero
for a vertical lever. Derive angular velocity from their sum and I. The
mapped audit independently sums the 32 raw tangential impulse pairs per
body per frame in double precision, with torque components −rJz and rJx.
No CPU result feeds the solver. Require all three estimates to agree to
0.001 kg m²/s on every axis. The resident path retains the last frame
of impulses and must match the mapped final bytes exactly.

Before loading, sphere contact can only occur along the swept x path if
the transverse circles intersect. Use a 10 μm margin. Wake by the platen
even for a transverse miss. After activation check current positions at
every substep. Reject disjoint expanded boxes and skip the reduction tree
only after a group-wide vote confirms zero overlap. Continue loose pair
and ground motion even then. Full refinement runs the unpruned reduction.
Frame counters are excluded from the physical comparison. Retain all
raw impulses. There is still one exchange dispatch per active substep.

#### Optional seat rig

The glancing fixture can add the six actual C5 torso points and the head.
Reuse the complete torso graph and chest-to-head link. Tie hips and pelvis
to their closest seat cells, and shoulders and chest to the seatback.
Two shoulder stays and a pelvic stay support the head. Elastic multipliers
relative to the 90 kN/m base are 5 for torso and chest-to-head links, 1 for
seat braces, 2 for shoulder stays and 3 for the pelvic stay. Damping is
240 N s/m on rig links. These are mechanical fixture values. The initial
weak rig exceeded 10% strain. A direct head-to-seatback restraint increased
angle excursions and was rejected.

Use a three-point angular spring at the chest with the C5 rest angle,
480 N m/rad stiffness and 8 N m s/rad damping. Each incident lane reads the
same frozen positions and velocities. The two outer gradients are normal
to the segments. Their negative sum acts on the chest. Gather subtracts
the potential gradient impulse and the audit includes spring energy.
The cross-product normalization has a small denominator guard and is
singular at collinearity. Reject any sampled angle outside 150–178 degrees,
torso strain reaching 4%, or a head that never slows from 10 m/s.
These are two-tick samples, not guaranteed continuous limits. No anatomical
or injury inference follows. Mechanical braces replace belt slack, and
limbs, internal occupant contact and splitting remain outside this test.

#### Independent floor control

From rest in rotation, apply one actual rough-floor step at ±0.002 and
±1 m/s. Reconstruct Jx = m(vx − V) and require Iωz = rJx. Check zero
off-axis response, 5V/7 and −5V/(7r) in rolling contact, or the Coulomb
cap and the sign and reduction of slip when sliding. The diagnostic N
replay also copies both bodies at every substep, splitting compute passes
for observation. Never use these diagnostic passes for timing.

### P · Coupled cabin

Use `benchmarkC5Cabin({split,reference})` from the installed scenes entry.
The four combinations run 480 ticks each in resident and mapped mode,
preceded by ten warm-up frames per mode. The packed review page is
`tests/browser/cabin.html` beside the installed api.js. Compare the two
reference modes on the same GPU. Report p95 for each resident two-tick
frame separately from readback and CPU audit. The new coupled solver
does not have a trajectory equality contract with D, M or O.

#### Geometry and loading

The current C5 topology has 191 chassis cells, four wheel nodes, all
15 passenger points, 24 panel cells and eight inactive children. The
two loose spheres are separate. A second sphere at x = 0, z = 2.75 m
avoids the wheel path. Require its initial and subsequent motion to have
no direct vehicle impulses. This replaces the earlier secondary position
that failed the contact isolation check. All 242 slots fit one exchange
group. The 1,038 canonical bonds include four links per wheel, the
passenger distance graph, seat braces at 0.6 times baseline stiffness,
and compliant diagonal stays at 0.45 for missing angular chords.
Rig damping is 110 N s/m. The neck angular spring uses 1300 N m/rad
and 11 N m s/rad. These are numerical fixture parameters.

Gravity acts on the full assembly. In the P reference the structural graph
stays awake from the first substep. Distinct rolling supports use solid
sphere inertia, initial spin matching 10 m/s and a floor friction cap
of 0.55 times normal impulse. Integrated ground impulses give angular
velocity for quaternion integration. Wheel reactions return through
the suspension links. These are compliant spherical supports, without
tire patches, axle constraints, steering or engine torque.

#### Contacts and refinement

Each chassis lane tests the passenger's actual nodes and 14 segment
capsules against its spherical cell proxy. Rebuild the current passenger
bounds every substep from all endpoint spheres with a 0.1 mm margin.
Capsule radii cannot exceed either endpoint radius. Reject distant
cells and disjoint segment bounds only in selective mode. The reference
evaluates every eligible pair. The closest interior segment parameter
sets both endpoint velocities and impulse weights. Endpoint spheres
cover the ends. The opposite cell impulse and signed integer endpoint
sums (2²⁰ units per N s) avoid order-dependent float atomics. The
workgroup handles the tiny remaining quantization error through the
ordinary momentum audit, with no correction to readback. The regular
ball reduction can still skip empty work. The P baseline uses 97 encoded
dispatches per displayed frame. Candidate visits count cell scans
entering passenger narrow phase, not actual contacts or total GPU work.

The outer corner of the lower brittle front panel (subdivision slot 5)
is the sole eligible parent. Its pre-step normal speed must reach
5 m/s and its swept leading face must reach the platen this substep.
The same predicate severs incident bonds before the gather. Retire
the parent once and activate eight half-edge children with one eighth
the mass, symmetric offsets and inherited velocity. Birth records
retain all eight displacements and velocities before any new impulse.
Children exchange impulses with each other, vehicle cells, passenger,
loose spheres, floor and platen. The split-disabled pair keeps ordinary
bond damage and all other contact rules. Inactive slots do no contact
or integration work. This fixture does not cover arbitrary refinement
depth, multiple concurrent parent splits or calibrated fracture stress.

#### Acceptance and known limits

Require zero sampled escape of all 15 sphere envelopes across six moving
outer planes. These also enclose the intervening capsule envelopes.
Reject any sampled angle violation of 8 degrees or more, neck angle
outside 150–178 degrees, torso strain reaching 4%, or maximum recorded
node, capsule or child overlap reaching 40 mm. Depth records cover
discrete pre-solve substeps, including child-to-cell and sibling pairs.
The overlap limit is coarse relative to child radii. Report the measured
values and do not infer a continuous no-penetration guarantee. Contacts
use spheres and capsules, without box-face fidelity, continuous collision
detection or general self-contact between all chassis cells.

Require unit wheel orientations, wheel contact and rotation, positive
node and interior capsule impulses, material ownership within 1e-6 kg,
exact birth witnesses, a complete octet and child contact in the split
case only. The symmetric offsets and identical inherited velocity
preserve centre of mass, momentum and kinetic energy at activation.
Energy includes angular spring, wheel rotation and gravitational change
relative to launch. The 2.5% excess bound and 0.1% normalized momentum
bound remain. Only audit counters are removed before comparing physical
digests. The browser reports all 240 frame samples for independent review.

### Q · Local response, work and replay

An exposed child has radius 57.5 mm. A forward impulse into a child
already touching the platen cannot accelerate it freely through the
platen. Remove the blocked normal component from its contribution to
inverse mass. Apply the same rule to a downward load at the floor.
Limit the velocity bias to 3 m/s and retain at least 35% of the free
inverse mass to bound the impulse in the simultaneous contact gather.
This is a discrete approximation. A stronger response ejected debris
and violated the isolated secondary-body control. The existing 40 mm
failure threshold is unchanged. Report depth relative to radius as well
as millimetres. A passing threshold can still hide substantial compression.
Use `captureC5Cabin({mode:"flight"})` to restore P's free-child
impulse rule with the rest of Q unchanged. Compare peak depths, impulse
transfer, confinement, energy, momentum, release time and mass. Separately
disable subdivision with `split:false`.

Only the known initial uniform launch qualifies for the shared translation.
Bound its duration by semi-implicit gravity drop, floor clearance and the
earliest possible longitudinal contact with either sphere or the platen.
Retain all 32 increments and wheel quaternion updates. The first three
display frames use one dispatch each. Thereafter every edge checks its
endpoints each substep. Its first strain, history change or force wakes
both incident gathers permanently. Zero-response regions can still
receive external impulses, gravity, support and fracture. A kick changes
the next frozen evaluation and propagates across edges without a force
threshold. This skips incident reads but still launches the cell lanes
and does not put previously stressed panels back to sleep. The workload
remains 97 dispatches on each supported frame.

Rebuild three wrapped 64-bin axis masks in the exchange group every
substep. Insert passenger spheres, swept segment extents between the
current two capsule endpoints and live children with conservative partner
radii and a margin. Intersect axis masks, then visit set bits in original
order. Aliasing can add work. This is spatial pruning at the current
substep, without time-of-impact detection. Candidate visits count cell
lanes entering passenger narrow phase, not individual pairs. Compare
physical traces and final digests against `reference:true`, which disables
flight, gather selection and spatial pruning. Ignore only work counters,
including the first-response ordinal and incident read counts.

`captureC5Cabin()` maps each displayed frame with world positions in
metres, nullable retired or dormant slots, wheel and sphere orientations,
geometry and audited rows. The viewer selects recorded frames without
interpolating. The initial rest frame has no audit. Use `profile:true`
separately to split 25 selected frames into individual passes, recording
dispatches and workgroups per stage with local work counts. The profile
covers approach, impact and late motion. Timestamp sums are diagnostic
and include pass effects. Software, unknown fallback status and missing
timestamp-query yield null times. Compare the uninstrumented mapped
capture with the profiled capture before interpreting it. Only normal
resident real-device benchmarks qualify the two-tick p95 target.

### R · Baseline and isolation

Q failed physical transfer and no-split equality on Apple Metal. A
tick-2 energy difference precedes subdivision. Both split runs registered
six direct secondary impulses. Keep the neck bounds, transfer requirement
and physical state comparison unchanged. Use P for capture and timing
before considering any replacement. The following modes are reproduced
on the installed scenes entry. The host only selects a mode.

| Mode | Contact and gather | Initial motion | Child impulse | Dispatches per supported frame |
| --- | --- | --- | --- | --- |
| baseline (default) | P | P | P | 97 |
| wall | P | P | Q | 97 |
| prune | Q | P | P | 97 |
| flight | Q | Q | P | 97 |
| q-ground | Q | P | Q | 97 |
| q | Q | Q | Q | 97 |
| fused | P | P | P | 65 |

For all modes the exhaustive path uses P initial scheduling. Compare
q-ground against q with both references false to isolate flight while
holding generated shader source constant. Repeat with prune and flight
to remove the new child law. Compare baseline and wall to isolate the
law on P. Compare each against its own exhaustive run. The retained
capture option unconstrained defaults to true and maps false to wall
when mode is omitted. An explicit mode determines all settings.

Call `diagnoseC5Cabin({left:"baseline",right:"fused",rightReference:false})`
for an independent schedule comparison. It maps both runs sequentially,
observes state before each frame audit and reports the first differing
word in normalized readback order, including raw float bits. The frame
is the earliest differing sampled two-tick interval, not the exact
substep or necessarily the cause. The first direct secondary impulse is
reported by frame. Aborted audits remain failed and comparison stops at
the shorter run. Require 240 compared frames, both passes and matching
normalized physical digests for exact agreement. Collect timings
separately. Never time the diagnostic as a resident run.

The optional fused schedule leaves canonical bonds on 17 independent
workgroups. A single group already owns all 242 cabin slots during
exchange. It retains the contact kicks in workgroup memory and fences
all frozen reads and reductions before advancing one cell per lane.
No other group can observe partial writes in this fixture. This removes
32 dependent dispatches per displayed frame but also moves four advance
groups onto one group. Test elapsed time separately on the target adapter.
This schedule is specific to this bounded topology and remains experimental.

### S · Partitioned exchange and batch scaling

The physical R profile on Metal showed exchange plus advance at median
4.72 ms and frozen bond evaluation at 1.90 ms in split passes. R fused
consistently improved median latency, but its bracket p95 reached
30.5 ms. Split-pass measurements include instrumentation overhead.

The partitioned schedule maintains 65 dispatches per displayed frame.
Each of the 32 substeps has two data dependencies.

1. Seventeen groups evaluate 1,038 frozen bonds. Four independent groups
   compute contacts from the same positions and velocities. A binary
   reduction bounds the 15 passenger points. Cell lanes keep ordered
   capsule and child evaluations and store signed fixed-point endpoint
   reactions. The birth step reads the retiring parent's displacement
   and velocity with each child's rest offset. Nothing commits the split
   while another group can still read the parent.
2. Four groups gather endpoint impulses and advance their own cells. Each
   target consumes its signed reaction exactly once and clears it. The
   fifth group reduces both sphere impulse streams in P's order and
   updates them in separate lanes from frozen inputs. It also records
   contacts and clears the remaining atomic counters. No cell lane reads
   mutable sphere or neighbour positions during this dispatch.

This exposes more parallel work but increases storage traffic and total
workgroups per frame from 577 to 833. It still evaluates every structural
edge and does not implement post-impact sleeping. Reject it on trajectory
or audit failure. Use `diagnoseC5Cabin({left:"fused",right:"partitioned",rightReference:false})`
and `diagnoseC5Cabin({left:"partitioned"})` with both split settings.
Require exact agreement across 240 frames and final digest. Compare
`captureC5Cabin({mode:"partitioned",profile:true})` with R as a separate
diagnostic. Only use ordinary real-device resident timings for the budget.
Keep the change off by default until the measured cost is understood.

The independent `fused-wall` mode applies the supported-child response
on R's schedule. Compare it against `wall` and its own exhaustive run.
Compare depth against P in metres and relative to 57.5 mm child radius.
A different trajectory after contact is expected versus the free-child
law. Require zero direct secondary impulses, valid neck, mass and birth
witnesses, and no sampled escape. Do not change these thresholds.

#### Scaling protocol

Run `benchmarkC5Cabin` with modes fused and partitioned and replica counts
1, 2, 4, 8. These are synchronized independent crashes, not a single larger
vehicle or inter-car contacts. Share read-only geometry, use separate
writable buffers, issue each phase for all replicas, then the next phase,
inside a single pass and queue submission per resident frame. Compare
both split settings, then repeat with reversed schedule ordering. Discard
incomplete pairs. Warm up as usual and report median, p95, p99 and max
for each entire two-tick batch including the contact-heavy interval.
Use a contemporaneous fused bracket for comparisons under variable load.

Every mapped frame checks raw replica equality before auditing one copy.
Resident final buffers must also match one another and the mapped result.
The scale API returns totals in `batch`, including dormant slots and the
two spheres per cabin. `trace`, `work`, hit counts and digest represent
one verified replica. Compare each digest with the single-cabin result.
Use timing for the entire batch without dividing by replica count to
claim latency. Timed readback includes the extra replica comparison.

### Fragment contact witness

Restrict this diagnostic to the separate exchange and advance passes
in P and wall. After exchange, copy the frozen cell records and the GPU
child-depth ledger at every substep. The next pre-advance snapshot
contains the previous post-advance positions, since exchange changes
only impulses after the sole parent retires. At frame boundaries use the
ordinary post-advance readback. Report the birth substep and each new
GPU depth record. Require an independently reconstructed geometric peak
within one micrometre of that ledger entry. Retain all pair identities
within one micrometre of the peak. This matching precision is not a
change to any physical rejection threshold.

Indices are mesh slots and IDs refer to scene particles. Normals point
from the first to the second centre. Axis is the dominant absolute
component. Depth, signed separation and ordered floor and wall gaps are
metres. Negative separation indicates penetration. Age is measured in
1/1920 s increments after subdivision. Post depth includes all simultaneous
contacts and structural forces over that substep. It is not a per-pair
impulse estimate. The geometry check reconstructs the fixed sphere
proxies from actual GPU displacements and never advances the simulation.

The independent diagonal control uses a 115 mm parent, half-radius
children with centres offset by 57.5 mm on each axis, and a 57.5 mm
probe at 187.5 mm along the diagonal. The old gap is 15 mm, whereas the
new radial extent is 157.093 mm and penetration is 27.093 mm. Axial
extent stays at 115 mm. A measured birth overlap with positive parent
clearance merits a separate proxy-shape investigation. A later peak with
zero support clearance instead tests constrained resolution. Never shrink
children or suppress real contact to make those observations disappear.

### U · Two-dimensional cabin dispatch

Use 1, 2, 4 or 8 independent complete cabins. For each displayed frame
the grid classifies once and runs 32 evaluate/advance pairs across all
rows. The x dimension covers local workgroups, y selects the cabin.
The partitioned grid uses 21 groups then 5 per row per substep. The
fused control uses 17 then 1. Over 240 displayed frames expect 15,600
dispatches with 199,920 or 138,480 workgroups per cabin respectively.
The serial batch controls encode 15,600 dispatches per cabin. Changing
the grid does not reduce the number of physical projections or allow
interactions between replicas.

Compare partitioned vs grid and fused vs grid-fused using
`diagnoseC5Cabin` with `rightReference:false`, then compare each grid
against its exhaustive mode. Require 240 exact comparisons for both
fracture settings. In `diagnoseC5Grid` even rows may fracture and odd
rows retain the parent. Compare each parity's trace and digest to its
isolated run. The mapped path compares repeated rows within each
parity every frame. Time ordinary batches separately on a nonfallback
adapter with timestamp queries. Repeat in reverse order and report
whole-batch median and p95 for GPU and wall separately. Keep p95
below 5 ms for two fixed ticks as a pending single-cabin target.

### V · Single-cabin latency and saturation

Use U grid-fused as the control. The experiments retain every force
evaluation and both fixed ticks. A sleeping contact does not imply a
sleeping bond. Tiny differences in reaction forces can move a fracture
by several substeps. Keep the existing force accumulation and material
history even when contact masks are empty.

- grid-clock publishes the clock at the last exchange after contact
  readers and before advance. The active carrier always has zero
  skipped displacement. This removes the classify dispatch.
- grid-dual lets two lanes integrate the independent spheres using
  the same frozen pair impulse. The final reduction barrier makes
  lane zero's results visible before lane one consumes them.
- grid-mask uses the existing three-axis bins only for contact selection.
  It keeps P's wall law, force gather, gravity and advance. Rebuild bins
  after release on each substep, traverse set bits in increasing order
  and intersect conservative axis projections. Wheel and vehicle radius
  bounds are fixture-specific and tested. Full mode enumerates all pairs.
- grid-fast combines these three experimental changes. Test it independently.

Use profileC5Grid on the same device for each schedule. The 25 sampled
frames split passes to obtain diagnostic timestamps, so their totals
cannot substitute for the ordinary resident run. Null timestamps mean
the feature or physical adapter was unavailable. Compare both fracture
settings, exhaustive mode and a four-row alternating run before timing.
Require matching same-device P physical fields and digest at all sizes.
Measure 1, 2, 4, 8, 16, 32, 64 and reverse. Keep the 5 ms single-car
wall p95 target independent of batch throughput. Each clock-folded
batch now issues 64 dispatches per frame with 576 groups per cabin.

### W · Release geometry and supported response

These are separate physical experiments. Existing schedules retain their
original arithmetic. Use diagnoseC5Fragments with baseline, octants,
support and combined. For each new law compare its grid-prefixed mode
against the same law in the separate exchange/advance schedule. Check
selective versus exhaustive and compare intact runs to intact P.

**Release.** A vehicle voxel sees a sphere of radius 115 mm before release.
The eight original 57.5 mm proxies touch at their axes and protrude on the
diagonal. For shell vs child only, the octants experiment uses the exact
eight orthant intersections of that parent sphere. In the child cube,
project the shell centre onto the positive orthant in signed coordinates,
then clamp the projection to the parent radius. The original child box
is a conservative broad phase. At release the union equals the sphere.
The same shapes translate independently afterward. Tests cover clearance,
tangency and penetration at faces, edges, corners and oblique points.
The audit compares every vehicle clearance at release against the original
sphere and rejects outward jumps over one micrometre.

**Support.** For a shell impulse into a child within 20 micrometres of
the floor or platen, the blocked axes of the impulse cannot contribute
to the child's separating speed. Use the sum of shell inverse mass and
the squared free normal length divided by child mass. The existing
wall-control bias limit of 3 m/s and 0.7 relaxation remain. This removes
the previous lower bound of 35% of free inverse mass. Apply the impulse
to both bodies. The unilateral floor and wall integration still accounts
for external momentum. Track original pair IDs 34 and 283 on every
substep after release, even if another pair becomes the deepest contact.

**Limits.** The vehicle contact surface is the only geometry changed.
Child-child, limb, sphere and rendering proxies remain spherical. The
axis-aligned children have translational motion without per-child angular
inertia. This is a translational contact approximation. A changed contact
sequence can change the path. Report the new deepest pair, release error,
mass, momentum, energy, rig and transfer audits and avoid claiming full
physical validity from the original coarse bound.

### X · Witnessing debris strikes

The fragment diagnostic copies both rigid states after each exchange.
Check every live cell against the secondary sphere from its incoming
state. The oracle evaluates distance, relative normal speed, the 0.15
penetration bias and inverse masses in double precision, retaining
the f32 input coordinates. It checks the GPU's per-step direct hit
count and per-cell impulse count. Subtract the external impulse and
the independently reconstructed sphere-pair contribution from the
actual momentum change. Reject residuals over 0.001 N s. A rigid
sphere has a central normal impulse, so spin cannot contribute to its
normal closing velocity. A collision under the spherical child proxy
need not overlap when the actual octant replaces it.

The indirect-transfer scene still requires zero secondary direct
contacts. Use verifyC5DebrisStrike for a separate positive fixture.
It uses octants against the vehicle and the two rolling bodies and
requires all 7,680 observed substeps. It requires a prior sphere-pair
transfer, then a closing impact from released child 288. Further
impulses must also come from released children 282–289 with measured
contact, positive octant penetration, and full momentum agreement.
A single missing or invented strike rejects the run. Compare selective
and exhaustive physical digests and traces. This is a diagnostic with
extra copies and makes no latency claim. Sibling contacts still use
spheres. This is not a calibrated angular fracture model.

Inspect siblings.releaseWindow to compare the first 16 incoming and
outgoing speeds along the same frozen normal, platen clearance and
depth. The optional siblings experiment extends blocked-direction
effective mass to either end of sibling contacts. It retains W's
original transfer gate. Treat a new direct hit as a failed result.

### Debris strike recording

The positive strike keeps the original indirect transfer fixture separate. The recording includes the initial state and each 60 Hz pose through four seconds. The benchmark runs its impulse oracle outside the timed interval and verifies each physical row and final digest against the audited run. Compare results on the same adapter. Sibling overlap counts measure pair observations per substep. They compare the active sphere response against intersecting clipped octants and cannot certify sibling shape consistency.
