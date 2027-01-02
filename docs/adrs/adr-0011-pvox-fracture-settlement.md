# ADR 0011: Authoritative solid bond-fracture settlement

Status: Accepted implementation candidate; protected release/host adoption pending.
Task gpu-physics#53, first independent slice of #32; site Story #2013,
Feature #2012, Epic #902. Existing asset pipeline flags/capabilities unchanged.

## Context

Released gpu-physics 0.2.0 exposes portable sphere/AABB collisions, scene-specific
GPU fracture/subdivision and measured fragment audits. It does not expose a
shared placement-owned settlement of reviewed solid collision material and
accepted bond failures. Released asset-contracts 0.9.0 defines validator-attested
physical region inventory, reviewed mass-properties/bond-graph/interior-layer
evidence and canonical copy-on-write placement journals; the released
gpu-model-voxel 0.2.0 static decoded geometry is explicitly shell, not a complete
destruction-capable physical solid. Neither surface/render occupancy nor
visual fracture preview is authority for solid interior or damage.

## Decision

Add a separate `@plasius/gpu-physics/fracture` ESM/CJS and strict declaration
entry. Existing collision, browser, root and GPU scene entry behavior stays
unchanged. The authenticated host validates the original solid collision data,
complete material/physical evidence, rights and actual damage decision and
canonical journal/attestations; it supplies a bounded **projection** of that
current solid graph, exact per-cell quantized mass and safe digest linkage
fields. The package must not parse PVOX bytes, independently authorize the
decision, infer shell interior, reconstruct the asset, calculate fracture
strength, or regenerate the canonical placement journal. The host must bind
the accepted bond set to the verified edit and reconcile the resulting
fragment placements with it. No attestations, auth tokens, raw source bytes,
provider URLs, or catalog data are passed through or logged.

The projection uses ascending occupied indices into a uniform cubic grid
and canonical region inventory; each cell has positive integer microkilograms
(1 mg) whose quantization/reconciliation is supplied by the reviewed upstream
mass evidence. Explicit unique lexicographically ordered bonds connect
face-neighbour occupied cells, including different material regions only
where a bond exists. Non-adjacent bonds and mixed/shell sources are outside
this first slice; adjacent cells are not implicitly welded.

Accept only accepted severances against matching placement, base artifact,
base page-set, grid version, revision, root and previous journal link.
Require +1 safe revision, canonical genesis predecessor at revision 0,
changed root and journal hash. Retain one bounded preceding operation
receipt; exact recent replay returns current state with no further severance,
conflicting operation or stale links are rejected. Host owns durable
idempotency and prior history. Initial non-genesis projection must represent
the current remaining bond graph at that verified revision. The placement
link is the original/source journal anchor; output components are settlement
geometry and ledger for new/retained fragment placement, not an assertion
that every fragment stays in the source placement.

Apply on a copied active-bond mask; union-find derives exact connected
components deterministically. Cells and active bonds are canonical ordered.
Each fragment is identified by its smallest original cell index in the
source placement, carries its complete occupied indices and remaining bonds,
per-material region mass/count, cell bounds, COM and inertia. No cell or
mass is discarded/created: validate exact sum/count and region ledger
against the prepared source before committing. Integer mass and exact BigInt
half-cell first-moment sums avoid rounding losses in the ledger; convert
to metric floating-point COM only for physics properties. Inertia uses
intrinsic cubic cell tensor m*s²/6 plus the parallel-axis theorem about
each component's COM, preserving symmetric off-diagonal terms. Metric
properties are floating-point, not bit-exact conservation. Host applies
the physical placement transform and current rigid-body momentum; this
slice creates no impulses, velocities, dynamic bodies or momentum claim.

Dirty bond bounds include severed endpoints only. Copy-on-write collision
bricks, combined world occupancy dirty regions after moving fragments, and
new fragment placement identities remain host responsibilities; they must
use the actual component membership, not visual detachment.

## Bounds and lifecycle

Axes 1..256, cell size 2^-24..1000 m, 65,536 occupied cells, 256 material
regions, 196,608 bonds and 4,096 severances per transition. Total integer
mass must remain within Number.MAX_SAFE_INTEGER microkg. Dense own-data
arrays/records, canonical hash syntax, indices, identities, finite geometry,
valid bonds and material region membership are preflight checked. No sparse
or accessor-bearing records, source byte reads or unbounded discovery.
Copied immutable input projection, bounded active flags, union-find arrays,
component lists/ledger and one operation receipt; snapshots defensively
copy result data. All allocations/extraction/conservation checks and
precommit abort complete before revision and active mask advance. Failed
operations leave original input and settlement unchanged. This synchronous
reference introduces no work queue, clock, GPU dispatch, external API,
provider, flag, saved state, or persistent journal write. Abort cannot undo
an already committed transition; the host atomically adopts/persists the
accepted result and is responsible for process-failure reconciliation.

## Evidence

Requirement tests initially failed because the portable fracture settlement
entry did not exist. Four solid stone/wood cells separated by an accepted
bond yield two actual components with exactly 3,000,003 microkg, original
cell membership and region ledger, known cubic inertia; cutting a cycle
does not split while an alternate path survives. A 2,048-cell two-layer
slab with 4,992 reviewed-projected fixture bonds is cut along 64 accepted
face bonds into two 1,024-cell components with 4,928 remaining bonds;
independent runs match and fragment inertia reconstructs parent inertia
through the parallel-axis theorem within floating-point tolerance. Test
mass conservation through Number.MAX_SAFE_INTEGER, no implied contact
bond, exact retry, foreign/stale/reused journal, already severed or unknown
bond, shell/missing evidence, malformed/sparse/accessor input, invalid
indices/bounds/mass/genesis, overbudget and abort. Fixture evidence digests
are synthetic host-link values, not claims of authenticated solid assets.
The reference is CPU authority, no changed GPU kernel or standalone dynamic
fracture/momentum/host gameplay claim. Installed package and strict
consumer qualification remain required before rollout.
