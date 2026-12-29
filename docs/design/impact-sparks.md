# Impact sparks · #48

The source is a fresh dense AB capture from the installed scenes entry.
Existing AA and AB state hashes remain the regression references. The recorder
reports the strongest cell-to-platen impulse increment above 0.05 N·s per
display interval using the wall X and sampled cell Y/Z. For each witnessed
rolling pair or cell-to-rack pair, take its first contact when closing, with
positive depth and impulse. Its point is the receiving sphere centre minus
its radius along the measured normal. Bin substeps in intervals of 32.
Up to 16 strongest contacts feed a bounded ring each frame. Burst size is
ceil(420 sqrt(J)) before capacity clipping. Art direction controls that
mapping and the 2–13 m/s speed scale. No collision means no new records.

Each lane owns one 32-byte record. XYZ position and velocity occupy two vec4s
with remaining and initial lifetime in W. One 128-lane workgroup grid
integrates two 120 Hz ticks per display frame with 9.81 m/s² gravity and
linear drag 0.36/s. Point sparks reflect overshoot at the yard's two static
half-spaces. Floor normal restitution is 0.52 with 0.84 tangent retention,
platen 0.67 and 0.91. Floor rebounds below 0.07 m/s settle. These are
illustrative material choices. Sparks are massless and cannot affect the
recorded world. They do not collide with each other or moving objects.
Replay uses orthographic overlays without vehicle depth occlusion. The
display uses additive streaks with seeded widths and velocity-dependent
lengths. It fades from hot tips to cooler embers.

Use verifyImpactSparks(record) to check the silent pool, disabled and
enabled floor/platen probes, deterministic first-strike saturation, actual
motion, finite bounds, expiry and reuse. inspect() is a diagnostic reduction
and two sampled records, never a full buffer copy. The viewer uses it for
live counts. Stress mode seeds a single long-lived burst on the first
admitted event. All slots age even when they settle. Moving and live counts
are distinct. Normal replay emits shorter bursts as impacts occur.

Use benchmarkImpactSparks(record, {capacity}) for 0, 1000, 10000, 100000.
Zero measures empty queue/pass overhead. The others run the seeded stress
case. Passing a fresh 1600×900 canvas adds instanced rendering. Compute
and draw timestamps resolve after all 240 measured frames following ten
warmups. Wall timing includes submission through queue completion. The
final reduction is outside timing. Report median and p95 on a physical
adapter. Workgroups and lanes are dispatch counts, not measured occupancy.
Use benchmarkC5SharedWorld separately. No combined live vehicle + particle
latency is inferred from these replay measurements.
