# ADR-0009 — Package-owned WebGPU qualification scenes

- Proposed for Task #48, Story #2736, Feature #2735
- Scope limited to reproducible local qualification

The existing collision subpath answers portable geometry queries. The bridge and
browser scheduling APIs do not advance these scenes. Calling those helpers or
moving a viewer's own model would leave the installed GPU path untested.

Isolate the supplied fixed-size chamber and C5 kernels behind an opt-in scenes
export. Keep their distinct storage layouts and constraint passes. Share a
bounded session interface, explicit resource lifetime and fail-closed proof
contract. Importing the other entries must not require WebGPU or React changes.
The GPU advances the model. Host code builds geometry, submits commands, measures
results and classifies disconnections from mapped edge data. Rendering may select
views and replay returned frames. It cannot supply contacts or advance a solver.

Pair positive results with omitted-pass controls and check physical quantities
as well as dispatches. Report adapter details separately for both devices.
Use sampled tolerances across adapters. Identical software readbacks on one
machine do not establish deterministic agreement on other hardware.

The tradeoff is a second purpose-built kernel layout and substantial dispatch
cost for C5. No authoritative world, networking, PVOX, safety or general rigid
body contract changes. Roll back by removing the opt-in import and retaining
the previous downstream pin. See the [qualification design](../design/scenes.md).

## Cooperative contacts and island scheduling

Use one ordered pair queue for the bounded C5 limb island. Limit scratch
allocation, never the number of resolved contacts. Preserve the direct
solve for overflow. Dispatch count alone cannot predict speed, so compare
equal-fidelity installed packages on the same hardware.

Exercise indirect per-cluster refinement separately on disjoint translating
bars. A local load, including balanced compression, activates the complete
bar. This isolates classification and parallel reduction without assuming
that an apparently quiet crash cell can safely ignore neighbouring stress.
See the design notes for limits and the full-work reference mode.

## Shared stress and contact scratch

Limit the coupled path to 512 bodies and 1,024 bonds with disjoint rig and
chassis ownership. Keep larger edge sets on split projection. Sharing a
bond vector across its endpoints requires separate mass weighting and
ordered gathers. Recycle scratch for rigid fitting only after every gather.
One group also owns both contact phases so a storage barrier suffices.
This trades global synchronization for potentially reduced parallelism.
Compare against D on the same physical adapter before adopting this path.

## Physical replay correction

The M2 Max isolation runs rejected shared stress arithmetic and queued
capsule corrections. Keep the group schedule in candidate K but evaluate
both corrections directly per receiver. Preserve the isolated source
forms through combined qualification. The reference remains D until that
qualification succeeds. See the design notes for the comparison protocol.

## Structural impact checkpoint

Restore D after K's physical slowdown. Keep the 3D shell experiment on a
separate opt-in benchmark entry. Use disjoint spatial workgroups, shared
previous-step geometry and reciprocal edge histories. Retain disturbances
conservatively and measure both active work and submitted groups. The
full solver remains responsible for multi-body and passenger compliance.

## Canonical bond state and compact dispatch

On physical Metal, reciprocal computations in L disagreed under load.
Use one canonical history and force per link. Two signed endpoint reads
must agree with the owner. Dispatch order separates force evaluation from
integration. Compact whole shells conservatively against the known platen
over a frame. The additional dependency between passes may cost more under
full load. Measure that cost separately from idle work elimination.

N keeps moving contact opt-in. A separate GPU exchange between canonical
bond evaluation and cell gather owns each sphere pair once. It freezes both
endpoints and reduces cell impulses before updating loose transforms. This
adds a dispatch per active substep and bounds the experiment to one shell
of at most 256 cells. It avoids cross-workgroup float atomics and leaves
the M and D pipelines unchanged. See the moving-contact fixture in the design.

O makes angular momentum authoritative and preserves raw ground impulses
for independent mapped verification. A fixed 768-byte journal covers two
bodies for one displayed frame plus exchange counters. The miss filter is
valid only for the initial translating equilibrium. After wake no contact
candidate survives across position changes. The N diagnostic isolates
the original hardware failure from the updated physics path.

With articulated mode enabled, the seat rig shares the canonical graph
and the three angular gradients use the existing exchange phase. This
avoids a serial passenger pass and lets the supports feel the load.
The optional fixture measures compliant motion only. It does not replace
the full crash reference or its contact and fracture checks.

P is a separate, opt-in coupled cabin experiment. Use one exchange group
for the current bounded shell so reciprocal passenger and child impulses
can be accumulated without an additional global solver stage. Allocate
one octet up front. A swept impact retires the parent and releases its
adjacency before children exchange impulses. Gravity prevents translating
the entire shell as an idle component. Local passenger bounds, dormant
children and empty loose-contact reductions remain eligible for pruning.
Tests pin the supported topology. A general multi-vehicle extension will
need a partitioned queue with explicit cross-group ownership. See the
coupled cabin design for proxy geometry and numerical acceptance.

Q uses an exact prefix of common motion followed by a monotonic wake
front for endpoint gathering. The same bond owner records its first
response and wakes both endpoints. Contact masks are rebuilt locally.
This preserves force propagation without relying on net island impulse
as evidence of low local stress. Exhaustive mode remains the comparison.
The bounded wall response has its own prior-law control. Replay and
per-stage diagnostics use separate mapped runs to avoid instrumenting
resident acceptance. The host draws recorded transforms only.

R returns the cabin default to P after Q failed on physical hardware.
Reproduce both exact shader sources in tests. Keep the initial carrier
and wall response independent. Collect first differences before the
unchanged audits and disallow acceptance of any partial run. Evaluate
fusion only as an independent schedule on P with a workgroup fence
before motion. Keep canonical bond evaluation parallel across groups.

S splits contact generation from consumption across the two existing
substep dispatches. Keep the same force law and time order as P. Transfer
only frozen impulses and explicit birth witnesses across the dispatch
boundary. This trades extra storage for independent contact, integration
and sphere groups. An independent fused-wall mode keeps physical-law
changes separate from scheduling. Scale the complete workload by repeating
disjoint writable state under one submission and check raw agreement at
each mapped frame. Do not infer single-scene latency from throughput.

### Independent cabin batches (#48)

Index mutable storage by workgroup y for opt-in grid schedules. Share
immutable geometry and parameters. Keep transfer scratch, pose, bond
history, cells, dynamic bodies and torque journals separate per row.
One shared command stream preserves substep boundaries. The mapped
audit unpacks storage by binding and checks replicas including a
mixed-fracture control. This trades linear device memory for a fixed
dispatch count. Keep serial schedules as controls and P as default.

### Grid latency experiments (#48)

Keep the verified grid-fused schedule selectable. Isolate the frame
clock, sphere scheduling and spatial contact selection under separate
mode names. Reuse the existing stage capture for compact diagnostics
without adding a second simulation or a timing pass to the acceptance
benchmark. Uncertain internal stress remains fully active.

### Fragment experiments (#48)

Keep all existing scheduling controls available. Separate contact
geometry from the support response. Evaluate both inside the package
GPU solver and independently reconstruct the birth clearance and
tracked-pair depth from diagnostic GPU snapshots. Test new laws against
the matching grid and exhaustive schedules before physical comparison.

### Independent fragment contact checks (#48)

Collect post-exchange rigid state during the existing substep diagnostic.
The previous substep supplies the frozen incoming sphere state. The
package reconstructs geometric overlap and normal velocity and compares
the predicted impulse with the observed change in momentum after
subtracting support, gravity and sphere-pair impulses. This is a
read-only diagnostic. The original benchmark retains its zero direct-hit
requirement. A separate fixed fixture tests an affirmative debris strike,
with no general option for disabling transfer checks.

### Direct strike evidence

Keep diagnostic readbacks outside resident timing. Require agreement with the independently reconstructed impulses via matching physical trace and final state. Expose supported sibling response only by explicit selection. A local improvement can increase the maximum elsewhere. Render the recorded clipped surfaces and disclose the remaining spherical sibling approximation.

### Opt-in clipped siblings

Keep clipped sibling geometry separate from the two historical responses. The recorded mask is generated before impulse filtering and checked against an independent minimax intersection oracle. Preserve the existing first-striker and transfer gates. See [geometry, limitations and controls](../design/clipped-debris.md).

### Predicted first contact

Expose a separate clipped-strike test so a change in physical geometry can be assessed without changing the historical first-striker control. Share the solver and conservation requirements. Freeze the forecast before consulting the next state. See [acceptance and independent control](../design/clipped-debris.md#predicted-strike-fixture).

### Shared impact yard

Keep the additional rolling bodies in the existing C5 exchange group. Read one frozen pose set, resolve every eligible cross-object pair, then advance. Preserve the independent grid API and the AA single-scene reference. Bound the new fixture to two tested layouts. Measure actual contact connectivity, mass and momentum separately from the cost of the diagnostic readbacks. See the [shared-world protocol](../design/shared-world.md).

### One-way particle proof

Consume the shared world's audited impulse witnesses after capture. This
isolates the authoritative solver from any effect pressure or presentation
clock. The gpu-particles 0.1.22 spark update has XY motion and lifetime in Z.
Reuse its two-vec4 layout and seed mixing, with explicit XYZ semantics and
surface integration in the 3D qualification scene. Leave its published
worker bindings and the renderer unchanged. Keep all particle updates and
instancing on WebGPU. The software display diagnostic can transfer a finished
image when the adapter cannot present a swapchain.

### Finite impact yard, Task #48 and draft PR #49

The chamber, platen and spark replay are fixed-boundary **regression fixtures**.
They intentionally isolate contacts and offer no evidence about wall strength.
For the material yard, reuse the C5 cabin, canonical bonds, subdivision topology,
occupant restraints and clipped geometry. Add a finite tiled deck, masonry wall,
steel posts and three breakable crates in a single opt-in world. External support
enters through breakable foundation springs only. Recompute body candidates
each microstep because even an apparently inactive tile can transmit stress.
No scene-wide sleeping rule or hidden ground plane. Keep the installed public
scenes entry, inherited rollout decision and package-only validation boundary.
No new runtime capability, flag, dependency, remote service or release policy.
