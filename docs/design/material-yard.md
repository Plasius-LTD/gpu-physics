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
