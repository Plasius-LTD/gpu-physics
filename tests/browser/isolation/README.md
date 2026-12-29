# C5 hardware isolation · Task #48

Candidate I failed the physical replay comparison even though it passed all
29 fixture checks. D remains the reference. This diagnostic changes no
package defaults. Never publish or benchmark these builds as releases.

## Run the supplied kit

Check SHA256SUMS in the unpacked directory. Serve only that directory on
localhost, for example with `python3 -m http.server 8765 --bind 127.0.0.1`.
Open http://127.0.0.1:8765/ in the hardware WebGPU browser. Record the
actual adapter and renderer independently. Keep the browser foregrounded.

1. Run **First five ticks** and save JSON. The public session records tick 0
   and 1–5 at one-tick intervals. This localizes the first change to
   position, velocity, constraint, event or topology state.
2. Run **Full 97 samples** and save JSON. This calls the installed public
   verifyPhysicsScenes entry for every build. Each run must return 29
   passing checks and 97 samples through tick 480. Save partial rows if a
   variant fails. The suite does not rerun suppressed-device controls.
3. A scripted browser can call `await window.isolate({mode:"full"})` or
   `await window.isolate({mode:"early",ids:["D","S","S-direct","D"]})`.
   Use one call at a time. Load and timing are deliberately separate.
   No CPU simulation, permission changes or online services are needed.

## Read the matrix

D and G are archived installed controls. **base** uses the exact G shader
with I host bookkeeping. D, G and base must agree before attributing drift.
H is the historical rejected queue control. PSC is the exact installed I
bundle and packed archive. Repeat D at the end to check reproducibility.
The full factorial comprises base, P, S, C, PS, PC, SC and PSC.

- P switches the integration kernel to I's panel predictor. P-single
  keeps the refactored predictor and disables the common translation
  branch. Distinguish predictor code generation from panel grouping.
- S uses I's shared stress vectors and two projection groups. S-direct
  keeps the same group layout, barriers and core gather, but restores
  per-receiver projection. This separates shared arithmetic from the
  scheduling change.
- C uses I's combined contact group and queue. C-direct forces the
  ordered full-list fallback inside that same group. The mask generation
  still runs, but its reservations never determine the impulses.

First examine each isolated change against D and its paired control.
Then examine pairs and PSC for interactions. A changed binary can change
floating-point contraction. An isolated disagreement identifies a code
path, not a unique compiler instruction. Do not infer equivalence from
early agreement. Require matching repeated D controls, the original
physical invariants, and a complete physical replay for any recovery.

Only root and nested dispatch counts are excluded from exact comparison.
In early mode the public session does not include a nested dispatch count.
Raw and normalized digests use UTF-8 JSON arrays. Compare within the same
mode and harness. The first differing path follows object traversal order,
not sub-tick execution order. The trace reports translational kinetic
energy of active positive-inverse-mass bodies. This excludes potential,
rotational and stored elastic energy, so it is not a conservation test.
Max position per group includes activation changes. MaxSameGroup excludes
different group labels and dormant slots. FirstTopology identifies a
change of slot group, while broken links are visible in the trace and
the full edge state comparison. FirstContact is the first cumulative
pair-hit discrepancy.

## Rebuild

From the package root with dependencies already installed and both pinned
Git revisions available, run `node tests/browser/isolation/build.mjs /tmp/c5-isolation`
with a fresh output path. Without an argument the command checks the
source slices and shader identities only. It never modifies the checkout.
The builder compiles, packs and installs each build into its own consumer
and checks installed sources and bundle digests. Copy this directory's
index.html, run.mjs and compare.mjs to the resulting kit. Copy the
archived D, G and H installed browser bundles to api/D.js, api/G.js and
api/H.js in that kit. The expected hashes are pinned in run.mjs. The
bundles and all 11 freshly built diagnostic tarballs are included in the
supplied archive. Do not substitute registry versions.
