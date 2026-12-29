# C5 shared impact yard

Part of task #48. The reference is the AA clipped strike. The yard keeps that deformable vehicle, 15-node passenger with 14 limb capsules, four wheel supports, eight mounted panel clusters and one eligible fracture octet. It adds six or fifteen stationary 6 kg solid spheres to the two rolling bodies on the same floor. Every target has radius 0.30 m. This is one coupled world. The independent cabin replica benchmark remains separate.

| Layout | Total rolling bodies | Initially active cell nodes | Active after release | Initial bonds |
| --- | ---: | ---: | ---: | ---: |
| AA | 2 | 234 | 241 | 1,038 |
| rack | 8 | 234 | 241 | 1,038 |
| dense | 17 | 234 | 241 | 1,038 |

The 242 cell slots include wheel and passenger nodes. The eight children start dormant. Replacing one parent with eight children adds seven active nodes. Each row reports the active cell and unbroken bond counts, spheres moving faster than 1 mm/s, and cumulative sphere pair impulses. The awakened count includes any sphere that has moved. Object labels distinguish the vehicle, passenger, panels, independent released children and spheres. IDs 1000 and 1001 denote the initial moving pair once struck. ID 1002 is the first rack member. The overhead viewer subtracts 1000 for short labels.

## Integration and proof

Each frozen contact step uses the existing central sphere impulse, clipped fragment contact, floor friction, torque journal, wheel, bond and articulation kernels. Every live cell tests the new spheres. The cell lane applies the same quantized impulse on both ends through a fixed-point atomic reduction (2⁻²⁰ N·s). Each sphere lane reads all other sphere poses in canonical pair order before the shared storage barrier permits updates. The selective path uses conservative bounds. Exhaustive mode bypasses those bounds. The same 32 substeps per display frame and two fixed 120 Hz ticks remain.

Independent observations include two symmetric GPU bitsets for overlap and positive response, pre-step sphere geometry and measured per-body momentum after external impulses. Single-precision tangency disagreements within 1 µm are counted separately. The same distance bound propagated through the 0.15/dt bias applies at the separating velocity threshold. The 0.001 N·s measured residual bound remains in force. Additional sphere motion contributes to the full momentum and energy checks. The negative control deliberately omits rack sphere-pair responses and must be caught by the independent geometry audit.

Each entry in audit.world.pairs represents a distinct sphere pair or cell-to-rack pair. The first substep, normal, approach rate, impulse, cumulative impulse magnitude and peak overlap are recorded. Existing shell-to-original contacts stay in their own cabin and clipped-contact fields. Count a pair once for connectivity. Repeated substep impulses do not imply new objects. The relay is a time-ordered contact path. Other impacts can also contribute to each body's motion.

## Reproduction and limitations

Use the public scenes entry from an installed package. Compare captureC5ClippedStrike with captureC5SharedWorld for rack and dense. For each yard compare reference false and true, then run verifyC5MissingContact and benchmarkC5SharedWorld. Compare every physical frame and digest. Keep the untimed oracle separate from resident and readback timing. Report real hardware adapter, timestamps, median and p95 per 60 Hz frame. The target remains repeated resident wall p95 below 5 ms.

The experiment covers a single deformable car with multiple rolling targets. The wall is a plane. Contacts use discrete steps, spherical cell proxies and axis-aligned clipped debris. The added spheres contact passenger nodes through cell proxies. There is no additional analytical sphere-to-limb segment test. This is neither calibrated injury modelling nor continuous collision detection.
