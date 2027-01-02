# Changelog

## 0.1.0 - 2026-02-11

- Initial public release of `@plasius/gpu-physics`.
- Added `PhysicsRoot`, `StaticRigidBody`, `DynamicRigidBody`, and `KinematicRigidBody` bridge components.
- Added baseline tests and migration documentation.

## [Unreleased]

- **Added**
  - (placeholder)

- **Changed**
  - (placeholder)

- **Fixed**
  - (placeholder)

- **Security**
  - (placeholder)

## [0.4.0] - 2027-01-02

- **Added**
  - Versioned deterministic occupied-voxel capsule sweep shared by browser and authoritative host movement; verified occupancy unions, mirrored placements, explicit bounded legacy outward retreat (#29).

- **Changed**
  - (placeholder)

- **Fixed**
  - (placeholder)

- **Security**
  - (placeholder)

## [0.3.0] - 2027-01-02

- Add a versioned fixed-step upright capsule controller with authoritative streamed collision-column admission, continuous wall/floor collision and safe missing/stale revision holds (#51).
- Add a separate portable solid PVOX bond-fracture settlement entry, with placement journal linkage, deterministic material fragments, exact mass ledger and derived centroid/inertia (#53).

- **Added**
  - (placeholder)

- **Changed**
  - (placeholder)

- **Fixed**
  - (placeholder)

- **Security**
  - (placeholder)

## [0.2.0] - 2026-12-29
- Share the folding shader across telemetry modes, audit sliding contact impulses and refine supported-barrier integration (#48).
- Add opt-in work accounting, contact impulse witnesses, a finite steel reaction fixture and a separate rate-limited damping experiment (#48).
- Add opt-in progressive front-bay folding, permanent rail shortening and energy diagnostics for the finite masonry yard (#48).
- Add experimental axial vehicle bracing and isolated WebGPU rigid spin and loaded force checks (#48).
- Audit momentum across brick subdivision and expose the fixed-axis yaw limitation of the material yard (#48).
- Add optional elastic bracing, rolling and gravity trials, and pre-impact and recovery measurements for the material yard (#48).
- Compare striped contact masks against the original masks. Support pressure from either contact partner and a separate nonvehicle impact witness (#48).
- Add staggered masonry courses, movement damage at mortar interfaces and pressure-driven eight-piece brick fracture (#48).
- Add optional conservative axis masks and a separate deck overload test to the material yard (#48).
- Add a finite, breakable material yard with an impact ramp, GPU telemetry and captured replay (#48). Keep the earlier fixed-platen scenes as regression controls.
- Add opt-in collision-driven 3D spark replay, signed bounce probes and resident particle benchmarks for the impact yard (#48).
- Add one shared impact yard with two rolling target racks, reciprocal GPU contact witnesses and interactive replay (#48).
- Qualify a separate predicted clipped contact with independent pre-step geometry, replay and grid timing (#48).

- Add opt-in clipped sibling contacts, signed fragment exits and GPU geometry controls (#48).

- Add verified direct-strike replay, independent resident timing and sibling geometry controls (#48).
- Attribute fragment impulses and sibling compression from GPU samples and add a separate direct debris strike fixture (#48).

- Separate release-surface and supported-child contact experiments, report pinned-pair and first direct-contact evidence (#48).

- Isolate cabin contact bins, rolling-body updates and clock scheduling, add compact stage profiles and extend grid scaling to 64 cabins (#48).

- Batch coupled cabins on a two-dimensional GPU grid and audit alternating fracture policies for row isolation (#48).

- Trace child overlap at subdivision and later compression without altering solver kernels (#48).

- Add a partitioned C5 exchange experiment, isolated fused wall control and full-cabin batch benchmark (#48).

- Restore the verified cabin baseline, isolate experimental scheduling and report the first GPU state difference (#48).

- Add cabin capture, stage diagnostics, conservative flight and force-gather selection, and bounded response for wall-supported children (#48).

- Add opt-in C5 coupled cabin, limb and child contact benchmark with a no-split control (#48).

- Couple a separate six-point torso and compliant neck fixture to the loaded seat through reciprocal braces (#48).

- Derive rolling spin from angular momentum, audit against ground impulses, prune empty reductions and retain the N diagnostic (#48).

- Add an opt-in C5 glancing collision benchmark with two moving rigid spheres, angular motion and a miss control (#48).

- Give each C5 shell bond one GPU owner and dispatch only swept or previously activated shells in the selective structural benchmark (#48).
- Restore the D crash reference. Add benchmarkC5Impact for spatial activation, crush, panel failure and balance diagnostics on the coupled C5 shell (#48).
- Add independent GPU island and mixed-material lattice benchmarks for translation and opposing loads (#48).

- Fuse disjoint C5 constraint workgroups while retaining separate global contact passes and a topology fallback (#48).

- Partition capsule contacts across lanes and gather core positions in parallel while preserving ordered corrections (#48).

- Index contact candidates by axis, schedule independent rig constraints, add a paired GPU frame benchmark and distinguish reinforced cover clips from brittle panels (#48).

- Batch scene capture and prune disjoint contact groups without changing solver iterations (#48).

- Add the optional typed WebGPU scenes entry with seeded chamber controls, C5 crash fixtures, readback verification and replay callbacks (#48).

- **Added**
  - (placeholder)

- **Changed**
  - (placeholder)

- **Fixed**
  - (placeholder)

- **Security**
  - (placeholder)

## [0.1.20] - 2026-12-27

- **Added**
  - (placeholder)

- **Changed**
  - (placeholder)

- **Fixed**
  - Declared the existing read-only `physicsSimulationPlans` catalog in the
    root and browser TypeScript entry points.

- **Security**
  - (placeholder)

## [0.1.19] - 2026-11-15

- **Added**
  - Portable sphere/AABB intersection and continuous swept queries, bounded deterministic kinematic steps, and a React-free collision entry for browser/server game hosts.

- **Changed**
  - Refreshed compatible @plasius/* lockfile resolutions to the latest published releases.
 - Bound npm publication to the exact prepared `main` commit after successful push-triggered CI.
  - (placeholder)

- **Fixed**
  - Restored trusted branch CI to approved self-hosted Linux/X64 capacity, with
    explicit event/repository/ref guards and regression coverage denying PRs,
    forks and tags; documented bounded, credential-free runner execution.
  - Updated the audit-blocking brace-expansion override from 5.0.9 to 5.0.12.
  - Added exact-commit CI dispatch and disabled package-manager cache finalization in both hosted validation jobs.
  - (placeholder)

- **Security**
  - Pin patched development glob, minimatch and brace-expansion resolutions; validate finite collision inputs, bounded paths and integrated state.
  - Removed the npm write-token path, added a fail-closed npm 11.5.1-or-newer OIDC guard, and denied fork PR code access to reviewed CI.
  - Pinned patched transitive npm dependencies to clear the current audit baseline.
  - Moved reviewed CI to explicit GitHub-hosted runners while retaining the same-repository pull-request guard.
  - Added fail-closed source and npm-package admission for the administrative contributor registry and pinned the CI/CD runtime to Node.js 24.18.0 LTS.
  - (placeholder)

## [0.1.18] - 2026-07-10

- **Added**
  - Compatibility coverage continues to verify the browser demo uses the
    public `@plasius/gpu-shared` package surface.

- **Changed**
  - Updated `@plasius/gpu-shared` to the stable 1.x line (`^1.0.12`).
  - Refreshed ESLint, globals, React, and TypeScript development baselines;
    TypeScript 7 is now the package development baseline.

- **Fixed**
  - Regenerated `package-lock.json` from the refreshed manifests and documented
    the Node.js 24/runtime compatibility baseline.

- **Security**
  - Runtime dependency audit remains clear of high-severity vulnerabilities.

## [0.1.17] - 2026-06-22

- **Added**
  - (placeholder)

- **Changed**
  - (placeholder)

- **Fixed**
  - (placeholder)

- **Security**
  - (placeholder)

## [0.1.16] - 2026-06-22

- **Added**
  - (placeholder)

- **Changed**
  - (placeholder)

- **Fixed**
  - (placeholder)

- **Security**
  - (placeholder)

## [0.1.13] - 2026-05-13

- **Added**
  - (placeholder)

- **Changed**
  - (placeholder)

- **Fixed**
  - (placeholder)

- **Security**
  - (placeholder)

## [0.1.12] - 2026-05-13

- **Added**
  - (placeholder)

- **Changed**
  - (placeholder)

- **Fixed**
  - (placeholder)

- **Security**
  - (placeholder)

## [0.1.11] - 2026-04-02

- **Added**
  - Exported `physicsSimulationPlans` so downstream packages can consume the
    per-profile scene-preparation ordering contract directly.
  - Contract tests that lock the published `@plasius/gpu-physics/browser`
    subpath, verify the browser-safe planning surface remains React-free, and
    keep the simulation-plan export aligned with helper output.
  - Browser-demo contract coverage that locks the public
    `@plasius/gpu-shared` package surface for the 3D physics showcase.

- **Changed**
  - Clarified README guidance so static browser consumers prefer the published
  `@plasius/gpu-physics/browser` entrypoint for planning, manifest, snapshot,
    and scene-preparation contract helpers.
  - Browser demo imports now route through the public
    `@plasius/gpu-shared` package surface via an import map instead of a deep
    `node_modules` dist path.

- **Fixed**
  - (placeholder)

- **Security**
  - (placeholder)

## [0.1.10] - 2026-03-23

- **Added**
  - (placeholder)

- **Changed**
  - (placeholder)

- **Fixed**
  - (placeholder)

- **Security**
  - (placeholder)

## [0.1.9] - 2026-03-21

- **Added**
  - Stable world snapshot exports with a normalized simulation-to-visual handoff
    contract.
  - A browser-safe `@plasius/gpu-physics/browser` entrypoint for planning,
    manifest, and snapshot helpers without React imports.
  - Simulation plan helpers that describe authoritative commit, optional
    secondary simulation, and snapshot routing before visual follow-up work.
  - ADR, TDR, design docs, and tests for the stable world snapshot architecture.
  - A browser-backed 3D physics demo that mounts the shared harbor showcase in
    a physics-focused validation mode.

- **Changed**
  - Physics worker manifests now route visual follow-up work through explicit
    `authoritativeCommit`, `animationStateInputs`, and `worldSnapshot` stages.
  - The browser demo now consumes `@plasius/gpu-shared` as the shared harbor
    runtime instead of importing private viewer files.
  - Package docs now direct users to the browser demo first, while retaining the
    CLI example for quick export checks.

- **Fixed**
  - (placeholder)

- **Security**
  - (placeholder)

## [0.1.8] - 2026-03-14

- **Added**
  - (placeholder)

- **Changed**
  - (placeholder)

- **Fixed**
  - (placeholder)

- **Security**
  - (placeholder)

## [0.1.7] - 2026-03-13

- **Added**
  - Added worker-governance manifest exports for `gameplay` and `cinematic`
    physics profiles.
  - Added authoritative vs degradable job metadata compatible with
    `@plasius/gpu-performance` and `@plasius/gpu-debug`.
  - Added ADR, TDR, and design docs for physics worker-budget integration.
  - Added DAG scheduler metadata for authoritative physics stage ordering and
    post-solver visual or assistive follow-up jobs.

- **Changed**
  - Clarified package guidance for worker-first physics scheduling and optional
    debug instrumentation.
  - Documented the authoritative dependency chain that physics manifests publish
    into the shared worker-governance model.
  - Updated GitHub Actions workflows to run JavaScript actions on Node 24,
    refreshed core workflow action versions, and switched Codecov uploads to
    the Codecov CLI.

- **Fixed**
  - (placeholder)

- **Security**
  - (placeholder)

## [0.1.6] - 2026-03-04

- **Added**
  - (placeholder)

- **Changed**
  - (placeholder)

- **Fixed**
  - (placeholder)

- **Security**
  - (placeholder)

## [0.1.2] - 2026-03-01

- **Added**
  - `lint`, `typecheck`, and security audit scripts for local and CI enforcement.

- **Changed**
  - CI now fails early on lint/typecheck/runtime dependency audit before build/test.

- **Fixed**
  - Pack-check regex cleanup to remove an unnecessary path escape.

- **Security**
  - Runtime dependency vulnerability checks are now enforced in CI.

## [0.1.1] - 2026-02-28

- **Added**
  - (placeholder)

- **Changed**
  - Removed direct `@react-three/rapier` bridge dependency and switched to framework-neutral physics boundary components.
  - Removed legacy Three.js stack dev dependencies from the package.

- **Fixed**
  - (placeholder)

- **Security**
  - (placeholder)

## [0.1.0] - 2026-02-11

- **Added**
  - Initial release.

- **Changed**
  - (placeholder)

- **Fixed**
  - (placeholder)

- **Security**
  - (placeholder)
[0.1.1]: https://github.com/Plasius-LTD/gpu-physics/releases/tag/v0.1.1
[0.1.2]: https://github.com/Plasius-LTD/gpu-physics/releases/tag/v0.1.2
[0.1.6]: https://github.com/Plasius-LTD/gpu-physics/releases/tag/v0.1.6
[0.1.7]: https://github.com/Plasius-LTD/gpu-physics/releases/tag/v0.1.7
[0.1.8]: https://github.com/Plasius-LTD/gpu-physics/releases/tag/v0.1.8
[0.1.9]: https://github.com/Plasius-LTD/gpu-physics/releases/tag/v0.1.9
[0.1.10]: https://github.com/Plasius-LTD/gpu-physics/releases/tag/v0.1.10
[0.1.11]: https://github.com/Plasius-LTD/gpu-physics/releases/tag/v0.1.11
[0.1.12]: https://github.com/Plasius-LTD/gpu-physics/releases/tag/v0.1.12
[0.1.13]: https://github.com/Plasius-LTD/gpu-physics/releases/tag/v0.1.13
[0.1.16]: https://github.com/Plasius-LTD/gpu-physics/releases/tag/v0.1.16
[0.1.17]: https://github.com/Plasius-LTD/gpu-physics/releases/tag/v0.1.17
[0.1.18]: https://github.com/Plasius-LTD/gpu-physics/releases/tag/v0.1.18
[0.1.19]: https://github.com/Plasius-LTD/gpu-physics/releases/tag/v0.1.19
[0.1.20]: https://github.com/Plasius-LTD/gpu-physics/releases/tag/v0.1.20
[0.2.0]: https://github.com/Plasius-LTD/gpu-physics/releases/tag/v0.2.0
[0.3.0]: https://github.com/Plasius-LTD/gpu-physics/releases/tag/v0.3.0
[0.4.0]: https://github.com/Plasius-LTD/gpu-physics/releases/tag/v0.4.0
