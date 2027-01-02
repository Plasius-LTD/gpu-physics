# ADR 0012: Portable occupied-voxel capsule query for authored static colliders

Status: Accepted implementation candidate; publication and host adoption pending.
Task: gpu-physics#29, site Hearthward native woodland collision parity.

## Decision

Provide one pure, versioned CPU geometry contract for a browser simulation and
an authoritative server that already own movement. Authored assets may have
locally rotated and mirrored native occupied PVOX grids; converting to global
axis-aligned approximations introduces invisible walls and omissions. Compile
an immutable bounded union of trusted occupied source profiles, independent
of visual LOD and renderer residency. The query transforms the same world
foot endpoints into local space, scales the upright capsule, extrudes each
occupied cell by its central vertical segment, and reuses the existing exact
sphere/AABB intersection and continuous sweep kernels. The applicable voxel
indices are traversed in bounded deterministic grid order.

The optional host-selected legacy overlap policy is deliberately distinct from
ADR 0010's stateful controller, which retains its existing overlapping-state
reconciliation behavior. In this standalone query only a genuine positive
initial overlap can permit strictly increasing local asset-centre separation throughout the segment;
aggregate cell penetration can have local minima on a discretized shell.
Starting from clear cannot enable retreat. Contact with another collider must
be tested independently, so retreat from one cannot authorize fresh entry
into another. No position, tick, permission, authority or renderer state is
mutated. Hosts still own complete geometry admission and movement bounds.

## Limits and evidence

Up to four immutable profiles, 256 cells per dimension, 1,048,576 grid cells
per profile and 2,097,152 total grid cells; duplicate/out-of-range occupied
indices and malformed geometry fail closed. Uniform positive scale, finite
coordinates and explicit mirror/legacy policies are required. Query
movement is bounded to 16 metres; actual host fixed steps should be smaller.
No new dependencies or browser globals. Source requirements were red before
the API existed. Direct tests cover exact occupied versus empty paths, overhead
clearance, mirrored/rotated/scaled union, source immutability, invalid inputs,
legacy outward-only escape and fresh reentry rejection. A contact at the initial surface may separate only if its departure dot
product against the actual contact normal is nonnegative; a clear opposite
endpoint cannot excuse an incoming-through-solid path. The legacy radial
squared-distance derivative must be nonnegative at departure, guaranteeing
monotonic separation over the whole segment rather than accepting an inward
centre crossing. Both exact reported negatives were red before, then green.
Built ESM and CJS exercise equivalent real contact/retreat receipts. Existing character traversal
and fracture behavior are unchanged. Full package suite 206/206, strict TS,
lint and public package verification passed locally; standard protected review
and publication remain required.

The subsequent exact review verified inclusive lower swept-cell contact,
nonpenetrating tangential movement (stationary contact remains blocked),
and a tiny-scale transform near the local coordinate limit. All three
reproduced red before correction. The public world/placement configuration
is still bounded; internal exact sphere/rounded-box kernels receive the
validated transformed local numbers without incorrectly imposing the
public world-coordinate limit on the local capsule. Both the exact
reported geometrically clear rounded-bottom case and a true central
segment overlap are tested.
