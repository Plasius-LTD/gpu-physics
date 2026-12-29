# Finite material yard · draft #49

The old platen exists to isolate vehicle response against a repeatable boundary.
It is deliberately fixed. In this separate world there is **no collision plane**.
The only external forces are gravity and reactions at finite deck mounts. Bodies
leaving the platform keep moving. The AC spark kernel still targets its original
regression fixture and does not run here.

## Setup and failure laws

All three runs share 469 slots, 1,448 bonds, 14 passenger capsules and the same
positions. Only initial forward speed and matching wheel spin change. There are
461 initially active cells. A sufficiently large contact impulse (over 5 m/s
normal impulse per unit mass on the designated nose insert) replaces one 2.4 kg
parent with eight 0.3 kg clipped octants moving at its velocity. Each child takes
one eighth of the mass, retaining the parent's centre of mass and momentum.
The heavier bumper inserts, suspension shear, finite strength caps and shorter
approach belong only to this yard. Do not compare trajectories to the AC rig as
if the inputs were identical.

The C5 chassis, wheel links, crush section, panel mounts, seat braces, neck
gradient, passenger nodes and limb capsules are package data. Frame links use
axial strain. The four wheel assemblies have finite shear support and can lose
their attachments. Mortar fails locally by displacement relative to initial bond
length. Steel can take permanent set before rupture. The 77 wall units include
two columns of seven steel post cells. Three timber crates each comprise eight
separable cubes. The 126 deck tiles each weigh 110 kg and use a damped
360 kN/m mount that releases at 66 mm travel. They are joined by yielding seams.
No impact time, chosen trajectory or animation keyframe triggers fracture.

For every 1/1920 second microstep the GPU evaluates the bonds once, inserts
active centres into wrapped one-metre bins and queries every bin touched by
each expanded body bound. A half-metre maximum half-extent bounds the query.
Each unordered candidate is visited by one owner. The reference enumerates
all pairs with identical exclusions and narrow phases. There is no list truncation.
Signed integer impulse accumulation (65,536 quanta per N s) gives equal and
opposite updates independent of bin order. Capsule reactions use endpoint
weights. All connected stresses remain live. The viewer only draws readbacks.

## Acceptance and limits

Compare captures at 1.5, 6 and 12 m/s, keeping geometry fixed. Require contact
and transmitted reaction. Gentle loading must preserve the wall. Heavy loading
must yield steel, break mortar and mounts, free connected pieces and transfer
impulses to crates. Verify support connectivity from surviving anchor paths,
independently of visible separation. The opening witness sweeps a 50 mm probe
across the original wall thickness at a brick centre, tests every live conservative
bound after fracture and requires a retained post at the same height. A blocked
opening cannot pass. Suppressing car-to-wall contacts or disabling fracture must
fail independently.

Momentum is the residual after gravity and measured foundation impulse divided
by incident vehicle momentum. Energy includes particle translation, wheel spin,
relative gravitational potential, foundation springs and the latest bond elastic
estimate, normalized by initial vehicle kinetic energy. The potential datum is
the initial position, so dissipation and settling can produce negative results.
This diagnostic is not a complete thermodynamic ledger. Contacts are discrete.
Check peak overlaps and movement per microstep, sampled joint limits, cabin
containment and conserved active mass. Report measured overlap, even on passes.

Axis-aligned cubes, spherical vehicle proxies, centreline capsule samples, fixed
body-axis shear springs and lumped masses are approximations. Only wheels have
spin inertia. No general angular fracture, vehicle frame self-contact, calibrated
crash materials, continuous collision detection, injury prediction or PVOX
qualification is claimed. Debris can reach the passenger but a direct passenger
strike is not required. A cabin that prevents such contact is valid.

## Reproduction

Install the packed draft in a clean directory and bundle the scenes import as
`window.api` in `api.js` next to `tests/browser/material-yard.html`. Serve on
localhost. Enter through **Run on GPU**, then scrub, jump to first contact or
change camera. The display inset scales measured vertical tile movement by 24.
Use `captureMaterialYard({speed, exhaustive:true})` and `compareMaterialYard`
for the reference, and `verifyYardOpening` on the heavy capture. The benchmark
option warms 10 frames, resets state and times 120 frames without state mapping.
Each frame advances two 120 Hz ticks with 16 microsteps each. Wall time ends at
queue completion and the optional pass timestamp excludes presentation and
mapped replay. Compare p95 with 5 ms on a physical GPU. Do not extrapolate from
software validation. All data is local and synthetic.

The original adjacent side strips overlap in their separate sphere proxies.
The yard spaces the rear strips 60 mm farther back so they do not inject energy
at rest. Steering and propulsion are absent. Wheels start at rolling speed.
A detached wheel can contact the chassis once its four links fail.

A failed development trial recorded 48.15 mm of child overlap late in the
heavy strike. The release candidate keeps the same 40 mm rejection check
and counts every geometric child overlap before impulse filtering. Above a
2 mm allowance it also applies 38% of the excess as a reciprocal inverse-mass
position correction, separate from velocities. This preserves pair centre of
mass to rounding. It does not establish general nonpenetration or exact energy
conservation. At every recorded frame reject mass drift above 0.1 g, momentum
residual above 0.3% of incident vehicle momentum, energy growth above 2%,
occupant escape, angle violations or centre steps over 50 mm. The 40 mm
wall/fragment bounds are failure ceilings, not desired overlap.

## AE · separate search and overload controls

The default remains AD. With `masks:true` the exchange dispatch assigns 16
lanes to each body. Each lane owns 32 possible partners and up to one capsule.
During evaluation a live partner marks its bit in each metre interval touched
on each axis, expanded by its radius plus 0.5001 m. The largest permitted
query radius is 0.5 m. The query centre must therefore be in all three
intervals for a pair to overlap. Wrapping modulo eight only introduces
false positives. One bit per slot prevents duplicates. The masks are cleared
and rebuilt every microstep. No stress link sleeps. Exhaustive mode bypasses
the masks. The new path trades additional workgroups for shorter serial
walks and preserves 96 dependent dispatches per two-tick frame. Use normal
AD and exhaustive AD as references before interpreting any time difference.

For a distinct corner overload use `captureMaterialYard({speed:1.5, overload:true})`.
An initial downward 2860 N s kick on the existing 110 kg tile at (11, −0.5, 3)
adds 37180 J. The original 66 mm release distance and seam laws still apply.
A loose 50 kg cube starts at (11, −2.8, 3). Require the released tile to contact
it below the deck, all incident seams to fail and the cube to gain downward
momentum relative to gravity alone. This separate destructive load does not
represent any of the three ordinary vehicle speeds. Keep the ordinary ramp
and zero released deck anchors as controls.

## Brickwork

Use `captureMaterialYard({masonry:true,speed:12})` for a second material
model. Alternate courses have nine and eight masonry units. A half-unit
setback at either end of each short course leaves the joint line staggered.
Staggered bed connections span two lower units. Their face normal is vertical,
even when the adjacent centres are offset. Head joints measure along the row.

The history variable stores maximum demand over 10 mm opening, 18 mm slip
and 55 mm compression scales. The joint loses stiffness progressively from
55% demand through rupture at 100%. Compression stiffness is 1.35 times
tension and the shear factor is 0.75. The contact solver still prevents free
interpenetration after rupture. Movement cracks are counted separately from
links discarded when a brick disappears.

Only a direct, closing vehicle contact can shatter a brick in this model.
Normal impulse divided by the microstep and nominal projected patch area
gives the pressure proxy. A failed cell gives its eight independent cubic
children its velocity, one eighth of its mass and half its edge length.
They tile the original cube with the same centre of mass. Children become
eligible on the next frozen pose. Parent contact and constraints then cease.
This first proxy omits crack direction, fracture surface energy, angular
fragment inertia and secondary rubble fracture. It is illustrative and
has no engineering calibration. The fixed-platen spark fixture stays separate.

Require local closure faster than 8 m/s and a pressure proxy above
400 kPa. The patch estimate uses the smaller of the incident disk area
and block face area. Wall link loss includes unbinding destroyed parents.
The separate movement count requires the original mortar demand to have
reached unity. The heavy brickwork check requires movement cracks, broken
and intact bricks, rubble-to-vehicle impulses, steel yield, deck retention
and load transfer. Its stronger base may remain attached. The original AD
heavy fixture still independently requires a failed wall mount.

There are 60 brick parents, 14 post units, and 480 initially dormant cube
slots. Each can shatter at most once. The masked schedule uses 32 lanes per
query instead of 16 for this larger pool. The example uses 0.40 m units,
a 6 kg parent and 0.75 kg children. These are stylized lightweight blocks,
not full-density fired clay. The characteristic thresholds were selected to
separate three demonstration loads. They are not inferred material constants.

## AF · separate scheduling and material experiments

Set `striped:true` to distribute nearby partners across successive lanes
instead of putting 32 neighbours in the same serial walk. Each lane stores
one bit for each partner index with that residue modulo the lane count.
For each axis a partner of half extent t marks every half-metre interval
from p − (t + 0.2501) to p + (t + 0.2501), inclusive. Queries of radius
at most 0.25 m need the centre interval only. Up to the 0.5 m maximum
radius the remaining distance to that interval is at most 0.25 m, so
the two adjacent intervals suffice. Modulo 16 can add false positives.
Intersection of the three axes cannot exclude an overlapping pair.
Each pair has one owner and the same narrow phase. The mask is cleared
and rebuilt at every microstep, including after fracture. This trades
more mask writes and wider queries for fewer serial partner visits.
There are still 96 dispatches per two-tick frame. Compare to masked AE,
never against a different material law to establish a scheduling gain.

`anyImpact:true` on a masonry run passes the actual normal impulse to each
eligible brick on either side of a contact, including other bricks, floor
tiles, crates, debris and capsule strikes. The struck material uses the
same thresholds. The incident patch model uses disk area for round bodies
and face area for boxes, capped at the block face. Incoming contact with a
new object can legitimately change the trajectory. AE remains the default.

With `striker:true` and the 1.5 m/s vehicle the separate untimed
test starts an 8 kg loose cube at −16 m/s, 160 mm away from a top brick.
Account for −128 N s and 1024 J in the initial state. The first saved frame
must show a single direct strike, the target alone shattered, rubble contact
and no car-to-wall contact yet. The direct pressure must agree with the
independently accumulated impulse divided by the 0.04 m² patch and step.
The striker's later net x momentum change also includes contact with rubble.
The cube is a test load. This fixture does not model fragment spin or
calibrated fracture mechanics.

### AG · Vehicle support and recovery

The original suspension started with 20 mm of air below each tyre. Several
flat frame, panel and harness links resisted extension while allowing large
sideways motion. Use `support: "seated"` to isolate the tyre gap. The mesh
rebuilds link rest vectors with each wheel tangent to the finite deck.
`"braced"` also adds finite transverse resistance and damping to chassis,
clip, panel and selected harness and limb links. The two seat contact cells
have 35 mm of extra padding with over 4 mm clearance from the nearest thigh
capsule at rest. Stiffening the entire rig made the occupant move too little
to exercise capsule contacts. The final fixture keeps compliant harness and
limb response. There are no world pins on the car, velocity resets or hidden
warm-up frames in the recordings. The initial stiff cage transferred excessive load to the
wall in the gentle control. The axial crush rails now use half the previous
spring rate across all trials to allow a longer stopping stroke. Their yield
strain, damping and fracture limits are unchanged. The existing deck springs,
mortar and brick laws and passenger checks stay in force.

These are small-displacement springs using the original material axes in
the yard's axis-aligned frame. They resist large whole-body rotations too.
This is a straight-line fixture with illustrative parameters, unsuitable for
calibrated rollover or injury predictions. The changes alter the impact
trajectory. Compare each variant to its own exhaustive solve.

For a mapped masonry capture use the gentle input (1.5 m/s) and select
`trial`. The following probes override the initial incident velocity.

- `rest` releases everything under gravity for four seconds.
- `roll` starts the vehicle 1.4 m farther back with rolling wheel spin at
  0.6 m/s for two seconds. Include coasting losses in the recorded travel.
- `pulse` applies 3.6 N s to the upper central 6 kg brick at rest. The
  largest lateral wall offset must exceed 0.1 mm and recover by over 80%.
- `impact` is the default. Use `assessApproach` to measure displacement
  relative to chassis cell zero up to the last recorded frame before wall
  contact. Repeat at 1.5, 6 and 12 m/s and verify the opening and load ramp.

`assessSupport` reports SI peaks from every 60 Hz sample, including initial
settling. Jitter is maximum vertical frame displacement over the final 30
samples. Kinetic telemetry uses translational velocity relative to nominal
travel. Mechanical energy includes spin, spring storage and gravitational
change relative to the initial pose and can become negative as energy
dissipates. For stationary probes the normalized balance uses a 1 m/s
reference and the pulse impulse is accounted separately. Long probes carry
whole 64 N s units of vertical foundation impulse in the otherwise unused
deck spin angle to preserve small increments. This changes accounting only.
`verifySupport` checks panel/chassis motion within 55 mm, passenger motion
within 60 mm, frame/rig/clip vector error within 20 mm, mortar within 10 mm,
late jitter within 3 mm (1 mm for wall and deck), final travel within 40 mm,
late vertical speed within 0.12 m/s, no energy rise above 0.05 J and no
permanent set, damage or failure. No substep trajectory guarantee is inferred
from recorded poses. The solver still uses 16 microsteps per 120 Hz tick.

### AH · Contact impulses and momentum balance

The historical load ramp remains a separate regression check. Its scalar
`normalImpulse` sums the magnitude of each normal impulse between a vehicle
slot and a wall or post slot at 1/1024 N s resolution (truncation per event).
A detached whole brick retains its slot. An eight-way split retires that slot.
The counter excludes rubble, friction, contact direction, deck reactions,
crate contacts and the separate capsule pathway. It cannot be interpreted
as the wall's net momentum. For example, a perfectly inelastic hit against
an effectively anchored wall can stop a mass m moving at 6 m/s with 6m N s.
A breakthrough at 12 m/s leaving 9 m/s needs only 3m N s net deceleration.
This example does not establish the cause of a particular recorded reversal.

Use `ledger: true` on mapped masonry impacts only. The package records all
3,840 original normal impulse totals per microstep, including simultaneous
first contacts, and cross-boundary signed xyz impulses at 1/65536 N s
resolution. The free body includes posts, original masonry and every
descendant, irrespective of attachment. A ledger records impulses on this
body from vehicle (original slots and rubble separately), deck including
mounts, and crates. Internal bonds and collisions cancel by construction.
The probe independently sums active masses times velocities at each recorded
frame and subtracts gravity and all four input vectors. Its 0.25 N s limit
is absolute for these fixtures. Signed counters are bounded to ±32,768 N s
per component. No arbitrary scene support is implied. Compare all original
poses, rows and the original raw state digest with diagnostics disabled and
compare the extra records between exhaustive and selective runs. Extra
telemetry is outside the original digest and excluded from timing.

`yardYawProbe` evaluates the vehicle spring law at zero relative velocity
under a uniform rotation about Y. Lengths are unchanged. The finite transverse
links use fixed reference directions and resist even a rigid rotation. The
fixture is limited to straight impacts. A general vehicle needs local rotating
frames and objective strain and damping, including angular momentum tests.

### AI · Axial vehicle truss experiment

Select `support: "truss"` explicitly. All vehicle members connect two moving
endpoints. Each member uses current length minus rest length and relative
velocity projected onto the current axis. A rigid rotation preserves lengths.
Instantaneous rigid spin contributes zero radial speed. Each internal force
has an opposite partner on the same line, so both net force and moment
vanish before rounding. Finite equal and opposite integer impulses preserve
linear balance. Component rounding leaves a small measurable moment.

Replacing transverse springs one for one allowed four planar suspension
arms to invert. Two upper tower attachments per wheel now triangulate the
suspension. Local diagonals, sacrificial upper stays, panel clips and compliant
seat and limb links supply the missing independent directions. The extra
links add no point masses. They change load paths, stiffness and failure
trajectories. These are illustrative parameters. The rig is not calibrated
for occupant injury, steering or rollovers.

`verifyYardTruss()` uses the actual evaluate kernel in isolation. It omits
gravity, collisions, the neck angle spring and integration for this probe
only. Four axes each receive a rigid translation, rotation and angular
velocity with and without a 2 mm local offset. An independent double
precision calculation checks every vehicle node against the GPU. Bounds
include 1 N peak force discrepancy, 0.5 N m residual moment and exact net
force cancellation. Unloaded energy must remain below 10 microjoules and
relative strain below 1e-5. The loaded positive control must develop over
100 N peak nodal force and 0.1 J stored energy.

Use the same mapped gravity, roll, pulse, load, ledger and opening checks as
AG/AH. Those runs retain the neck and all contact paths. This improvement
covers the vehicle's structural links. The yard still has axis-aligned deck,
masonry and crate cells, clipped fragments and wheel contact proxies. The
unchanged AG support statistics measure displacement against initial vectors
in straight travel. They are not invariant strain measures for turning.

The rigid-spin probe has no relative radial speed even when the corner is
offset. Six additional cases isolate one existing frame member at rest
length using the same evaluate kernel. With relative velocity ±1 m/s
along X, Z and (0.6, 0.8, 0), damping of 210 N s/m should give equal and
opposite 210 N forces rotating with the member and total power −210 W.
Each pair repeats with only its damping coefficient zeroed. The positive
check must reject this disabled control. Force and power checks allow
0.05 N and 0.05 W for f32 and integer impulse rounding.

## AJ • Progressive front structure

The original axial vehicle can spring back even after a high-energy hit.
Its longitudinal crush members sit in parallel with much stiffer elastic
diagonals and hood stays. The `yielded` counter tracks steel wall supports
and says nothing about rail damage. Select **Progressive crush**, **All
contacts**, an impact speed and **Run on GPU**. Use the side cutaway for the
five floor rails and the replay timeline for unloading. Retain `support:
"truss"` with `measureCrush: true` for paired readings.

The moving assembly weighs 735.6 kg including a light numerical occupant.
For scale, [Euro NCAP's 2000 Fiat Seicento 1.1 report](https://cdn.euroncap.com/media/9780/euroncap_fiat_seicento_2000_1star_striketrought.pdf)
lists 754 kg kerb mass. That is a size comparison only. This simulation
has different geometry, payload, restraints, barrier and speed. None of its
stiffness or damage thresholds are fitted to that vehicle. At 12 m/s
(43.2 km/h), translational kinetic energy is 52.96 kJ. Wheel rotation brings
this to 53.31 kJ, corresponding to 178 kN mean resistance if *all* energy
went into 300 mm of crush. A yielding wall takes part of that energy.

In `fold`, 345 axial members crossing the three sacrificial bays retain their
initial stiffness. Yield starts at 3.5% link compression for crush members,
0.9% for diagonal braces and 1.4% for long hood stays. These are effective
buckling strains of members, not steel coupon strains. At length L and
initial length R, the irreversible shortening p is the greatest attained
(R − L − onset)/1.025, bounded below by zero and above by the stroke that
reduces the original longitudinal projection to 40% while retaining transverse
span. Beyond this the response stiffens. The axial elastic force uses L − R + p.
Tension can tear a shortened link at its original tensile limit. Opposite
endpoint forces use the current axis, including radial damping. An elastic
control disables the plastic increment. Existing passenger links, stronger
cage, clips, suspension, finite posts, masonry, deck and contact paths remain.
The absolute 3D pose can rotate. Brick collision proxies remain axis aligned.

`assessCrush` requires 121 mapped states. Lengths are metres, speeds m/s,
deceleration m/s² and work joules. The local axis follows chassis points
12 and 32. The mean of the five front-to-firewall projections starts at
1.20 m. End shortening may include remaining elastic motion. Permanent rail
set sums actual rest-length losses over three bays averaged across five
rails, or null if a rail tore. Cage intrusion is the decrease in projected
front-to-rear cabin span. Peak deceleration uses 60 Hz finite differences
of the mass-weighted vehicle velocity including detached car material.
First stop is travel from the last pre-contact sample to the first nonpositive
forward speed, null if unobserved. It is not a sustained stopping distance.

Plastic work integrates k(onset + 0.025p) dp for the folding members only.
The original truss does not record this work and returns null. Wall and rubble
energies are sampled kinetic peaks. Net mechanical loss includes damping,
fracture, contact and numerical error, and accounts for gravitational and
stored spring energy. Peaks occur at different times and cannot be added
to infer dissipation. Use `verifyWallLedger` for signed impulses. The old
normal counter sums contact magnitudes. The original ramp is reported separately.
Do not infer injury or calibrated structural resistance from these diagnostics.

## AK • Mechanical work audit

Use `captureMaterialYard({support:"fold",speed:12,masonry:true,anyImpact:true,
striped:true,ledger:true,energyAudit:true})` and pass the mapped capture
to `verifyYardWork`, `verifyWallLedger` and `assessCrush`. Repeat without
energyAudit for comparison. Never use the instrumented run for timing.

For every active cell on every substep, accumulate each quantized impulse
channel and check its sum exactly against the solver's velocity update.
Work is impulse dotted with the mean of pre- and post-step velocity. This
splits simultaneous cross terms symmetrically. Include spin work on the
tyres. Compare with the separate change of kinetic energy reconstructed
from mapped states every frame. The residual limit is 0.5 J plus 50 ppm of
incident energy. Independent endpoint inventories of kinetic, gravitational
and elastic energy must agree with the ordinary energy measurement within
0.05 J. The numerical residual measures kinetic closure. It does not
establish integration accuracy. Loss channels are signed joules.

One winning vehicle-wall pair per contacting microstep can be sampled using
an atomic reservation. Witness order and identity may differ across schedules.
Reconstruct normal impulse from the pre-contact relative velocity, normal,
overlap, inverse masses and the same stabilization law. The 60 Hz curve uses
the change in signed vehicle-to-wall and rubble impulse over 1/60 s. This
is average forward force, not instantaneous rail force. Do not sum kinetic
peaks or integrate that external force against a different internal coordinate.

The fracture estimate includes incremental mortar softening and spring
energy dropped at rupture. Subdivision release reports stored energy of
links lost when their parent disappears. The split conserves velocity and
mass and has no calibrated brick surface-energy sink. Unresolved spring
work includes other plastic creep, discrete integration, projection and
elastic energy sampling differences. The neck term includes recoverable
angle work. The gravity residual includes position integration. A small
kinetic mismatch alone cannot validate a material model.

For the separate 6 m/s barrier use `barrier:true` with masonry and anyImpact
off. Its 77 steel cells weigh 42 kg each. Finite 1.5 MN/m links have
1.8 kN s/m damping, 5.5% yield and 32% failure strain. The same supported
tiles take the reactions. Vertical impulses are unwrapped using signed
frame increments because total support impulse exceeds the 16.16 range.
The high-load 12 m/s barrier failed the energy bound in a local stress
test and remains unqualified. Do not use it as a reference curve.

The optional `rateLimited:true` experiment caps the folding struts' parallel
dashpot force at one quarter of current flow resistance. This bounds the
rate contribution at large strain rates and preserves the low-rate slope.
The quarter fraction is a sensitivity assumption, not fitted data. All
ordinary AJ inputs retain their original response.

## AL • Meter equivalence and stiff-barrier stability

AK compiled extra arithmetic and stores into only the instrumented WGSL
source. Apple hardware ran metered and exhaustive variants identically,
but the unmetered run differed by 0.358 µm at the first differing 1.5 m/s
sample. Later trajectories diverged. This isolates an instrumentation
dependency. No specific compiler instruction has been established as its
cause. Keep the old results separate.

For a given search schedule, folding runs now compile the same WGSL for
ordinary, timed, ledger and work measurements. The length of the bound
log buffer enables additional writes at runtime. The SHA-256 of the actual
WGSL is included. Require identical state histories and terminal digests
with or without metering, and compare physically identical search schedules
against exhaustive. A shader hash alone cannot establish state identity.
Winning diagnostic witnesses may differ because they compete for sample
slots. Check each impulse independently using the measured pre-impulse
velocity, wheel surface speed, normal, Coulomb cap and low-slip law. The
additional floor, wheel and other samples are sparse. They verify the law
as implemented and do not establish calibrated friction coefficients.

The previous 12 m/s supported barrier run failed at frame 10. In a local
diagnostic of that rejected step the folding dampers added 37.71 kJ and
other vehicle dampers added 13.19 kJ. A viscous force sampled before a
step can do positive work if the relative velocity reverses and grows
during the step. The current steel fixture halves the integration interval
to 1/3840 s (32 substeps per 120 Hz tick). All forces, thresholds, finite
masses and frame durations remain. Histories now include 7680 microsteps
for steel. The normal masonry case retains 3840. Check the per-frame signed
damping work, the full energy bound, passenger and contact gates, and the
independent momentum and energy ledgers before using the barrier results.

### Frozen axial mode

`assessYardMode(capture, frame)` estimates the largest mass-normalized
vehicle damping eigenvalue by 100 power iterations. It applies the frozen
damping operator to that synthetic mode alone at the two step lengths and
reports the kinetic energy ratios. It separately evaluates the axial elastic
tangent on that same direction. For a unit mass-normalized vector, the
kick-then-drift linearized recurrence crosses the alternating-mode boundary
when (2 h C + h² K) / 4 exceeds one, where C and K are the projected
damping and stiffness. A value below one on a single direction is not a
stability guarantee. Plastic loading, geometric stiffness, spin, contacts
and the external world are absent in this diagnostic.

The rejected old steel pose at frame 9 had a large component on cell 80
(1.2 kg with 31 incident ties). The isolated damping energy ratio was
0.527 at the original step. The coupled elastic index rose from 0.937
at rest to 1.018 there. Halving the step gave 0.470 at the same pose.
This supports a coupled stability problem. The measured full response
remains the acceptance test.
