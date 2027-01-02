# ADR 0010: Fixed-step upright capsule traversal on authoritative collision columns

Status: Accepted implementation candidate; publication and host adoption pending.
Task: gpu-physics#51 (first slice of #29); Site Epic #1680, Feature #1681,
Story #1685. Existing rollout flags unchanged.

## Decision

The released portable collision module provides exact sphere/AABB queries but no
character control or streamed collision admission. Build a deterministic V1
reference on that existing CPU collision boundary. Upright capsule geometry is
the Minkowski sum of a sphere and a vertical line segment. Expand stationary
AABBs vertically by half of that segment and reuse the existing exact sphere
sweep and overlap functions; no second general collision kernel.

Controllers capture immutable numeric configuration and initial centre. Each
accepted input advances the configured fixed step, sets the desired x/z
velocity, resolves x then z axis motion and applies semi-implicit downward
gravity with bounded terminal speed. Contact with opposing surfaces stops the
corresponding component at continuous time of impact. For axis motion the
perpendicular separation is invariant; if it is at least the radius within
the existing 1e-8 contact tolerance the path can only graze the expanded
AABB. Ignore that contact, not all near-edge collisions. This prevents the
actual floating-point false wall at x≈3.99999999 observed at a flat tile seam
before the correction. Initial overlapping geometry freezes the actor for host
reconciliation instead of selecting a teleport/depenetration direction.

This is a conservative deterministic axis-order controller for static boxes;
it is not a general dynamic body solver. At unsupported edges gravity continues: a shallow rounded upward normal
projects bounded remaining fall displacement tangentially, then reuses exact
axis sweeps for outward clearance and the remaining fall. Additional streamed
footprint coverage is required before committing that clearance; if absent,
retain the prior safe state. Simultaneous normals use deterministic ordering
and opposing wedged contacts never invent support or cancel falling velocity.
No visual LOD may be used to manufacture collision. The first slice does not
claim slopes, step-up, jump, swimming, buoyancy, crouching or moving colliders.

## Streaming authority and bounds

The host provides a complete, current collision working set as a versioned
`CharacterCollisionQuery`: each integer column address `tx,tz` spans
`[tx*size,(tx+1)*size]` and `[tz*size,(tz+1)*size]` in continuous world
coordinates, with authoritative static AABBs contained in that horizontal
footprint; the column certifies collision at all heights. The host supplies
continuous/unwrapped coordinates when traversing atlas seams and owns splitting
any intersecting geometry across columns. Both detail and coarse data must be
authoritative and at the requested collision revision. Present empty arrays
mean known empty; absent columns mean unknown. Duplicate columns, stale tile
revisions, out-of-bounds geometry and invalid input are rejected. An older
snapshot cannot roll back a previously seen valid newer snapshot, even if
the newer one was missing data. All footprint columns must be present
before gravity or movement commit. Blocked attempts preserve tick, centre
and velocity; grounded is false until a new valid step certifies support.
No time is accumulated while unavailable. Reused revision denotes unchanged
geometry (residency/detail may change); host-owned authoritative edits require a
new revision.

Capsule radius .01..2m and height 2r..5m; column size 1..1000m; fixed step
1/120..0.25s; gravity magnitude .01..100m/s², horizontal speed .01..100m/s and
terminal fall speed .01..1000m/s. Input speed vector length is bounded.
At most 256 columns and 4096 stationary AABBs in one query. Entire conservative
swept footprint is checked before motion, no unbounded tile discovery or
cached implicit surfaces. Positions, expanded boxes and capsule swept
extents respect shared collision coordinates ±1,000,000. Invalid inputs do
not mutate controller state. Tiles are admitted in deterministic grid order;
equal collision times combine support independently of supplied collider order.

The caller owns retrieval, multiplayer authority, revision definitions, actor
reconciliation and world persistence. No new dependency, provider call,
renderer, flag or access change.

## Evidence

Requirement tests initially failed because no controller export existed.
First implementation exposed the seam false contact, subsequently fixed using
the invariant perpendicular clearance check. Tests traverse 800 fixed ticks
across 201 streamed columns from negative x to +798m, maintaining real floor
support and exact eviction-compatible paths, plus thin-wall continuous
collision, genuine rounded corner obstruction, cave ceiling clearance, actual
known-empty falling, authoritative coarse fallback, missing/stale snapshots,
overlapping edits, bounds and determinism, including reversed collider order.
Built ESM/CJS consumer exercises the same portable package entry and strict
TypeScript consumer verifies public contracts. Host rollout and broader #29
qualification remain pending.
