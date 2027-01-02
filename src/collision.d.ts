export type CollisionVector3 = readonly [number, number, number];
export interface CollisionSphere { readonly center: CollisionVector3; readonly radius: number }
export interface CollisionAabb { readonly min: CollisionVector3; readonly max: CollisionVector3 }
export interface CollisionContact {
  /** Unit normal pointing from the stationary shape toward the moving shape. */
  readonly normal: CollisionVector3;
  /** Contact point on the stationary shape. */
  readonly point: CollisionVector3;
  readonly penetration: number;
}
export interface CollisionSweepHit extends CollisionContact {
  /** Fraction of displacement travelled, in [0, 1]. */
  readonly time: number;
  /** Moving sphere/box centre at first contact. */
  readonly position: CollisionVector3;
  readonly startsInContact: boolean;
}
export interface KinematicState { readonly position: CollisionVector3; readonly velocity: CollisionVector3 }
export const collisionLimits: Readonly<{
  maxCoordinate: 1000000; maxVelocity: 100000; maxAcceleration: 1000000;
  maxStepSeconds: 0.25; contactTolerance: 1e-8;
}>;
/** All queries reject invalid/nonfinite/out-of-bounds inputs. Touching is contact. */
export function intersectSpheres(a: CollisionSphere, b: CollisionSphere): CollisionContact | null;
export function intersectSphereAabb(a: CollisionSphere, b: CollisionAabb): CollisionContact | null;
export function intersectAabbs(a: CollisionAabb, b: CollisionAabb): CollisionContact | null;
export function sweepSphere(moving: CollisionSphere, displacement: CollisionVector3, target: CollisionSphere): CollisionSweepHit | null;
export function sweepSphereAabb(moving: CollisionSphere, displacement: CollisionVector3, target: CollisionAabb): CollisionSweepHit | null;
export function sweepAabb(moving: CollisionAabb, displacement: CollisionVector3, target: CollisionAabb): CollisionSweepHit | null;
/** One semi-implicit Euler step, without mutation. Throws if the result exceeds bounds. */
export function integrateKinematic(state: KinematicState, acceleration: CollisionVector3, deltaSeconds: number): KinematicState;

/** Upright capsule in metres. The fixed step uses caller-supplied collision snapshots. */
export interface CharacterControllerConfig {
  readonly schemaVersion: 1;
  readonly radiusM: number;
  readonly heightM: number;
  readonly tileSizeM: number;
  readonly fixedStepSeconds: number;
  /** Positive downward gravity magnitude. */
  readonly gravityMps2: number;
  readonly maxHorizontalSpeedMps: number;
  readonly maxFallSpeedMps: number;
}
export interface CharacterCollisionColumnV1 {
  /** Integer x/z coordinates in the host's continuous collision grid. */
  readonly tx: number;
  readonly tz: number;
  readonly revision: number;
  /** Both qualities are authoritative; visual meshes must not be substituted. */
  readonly quality: "detail" | "coarse";
  /** Complete stationary collision in this column, including known-empty []. */
  readonly colliders: readonly CollisionAabb[];
}
export interface CharacterCollisionQuery {
  readonly schemaVersion: 1;
  /** Monotonic authoritative collision revision; every column must match it. */
  readonly revision: number;
  readonly tiles: readonly CharacterCollisionColumnV1[];
}
export interface CharacterMovementInput {
  /** Desired x/z velocity in metres/second. */
  readonly horizontalVelocityMps: readonly [number, number];
}
export interface CharacterMovementFrame {
  readonly schemaVersion: 1;
  readonly tick: number;
  readonly collisionRevision: number | null;
  readonly status: "ready" | "advanced" | "missing-collision" | "stale-collision" | "overlapping-collision";
  readonly collisionQuality: "detail" | "coarse" | null;
  /** Capsule centre in world metres. */
  readonly position: CollisionVector3;
  readonly velocity: CollisionVector3;
  /** False while blocked: an unloaded or stale world cannot certify support. */
  readonly grounded: boolean;
}
export interface CharacterControllerV1 {
  /** One configured fixed step; a blocked step retains position, velocity and tick. */
  step(input: CharacterMovementInput, query: CharacterCollisionQuery): CharacterMovementFrame;
  getSnapshot(): CharacterMovementFrame;
}
/** Deterministic upright capsule vs static AABBs, with complete-column coverage admission. */
export function createCharacterControllerV1(config: CharacterControllerConfig, initialCenter: CollisionVector3): CharacterControllerV1;

/** Exact bounded occupied-cell profiles; indices are x + dx * (y + dy * z). */
export interface OccupiedVoxelProfileV1 {
  readonly origin: readonly number[];
  readonly dimensions: readonly number[];
  readonly cellSize: number;
  readonly occupied: readonly number[];
}
export interface OccupiedVoxelCapsuleConfigV1 {
  readonly schemaVersion: 1;
  readonly centre: readonly number[];
  readonly profiles: readonly OccupiedVoxelProfileV1[];
}
export interface OccupiedVoxelPlacementV1 {
  readonly translation: CollisionVector3;
  readonly scale: number;
  readonly yawRadians: number;
  readonly mirrorZ: boolean;
}
export interface OccupiedVoxelCapsuleSweepV1 {
  readonly fromFoot: CollisionVector3;
  readonly toFoot: CollisionVector3;
  readonly heightM: number;
  readonly radiusM: number;
  readonly placement: OccupiedVoxelPlacementV1;
  /** Only positive initial overlap may retreat strictly outward from the asset centre. */
  readonly allowOverlappingOutwardRetreat: boolean;
}
export interface OccupiedVoxelCapsuleReceiptV1 {
  readonly blocked: boolean;
  readonly overlapsStart: boolean;
  readonly legacyRetreat: boolean;
}
export interface OccupiedVoxelCapsuleColliderV1 {
  sweep(request: OccupiedVoxelCapsuleSweepV1): OccupiedVoxelCapsuleReceiptV1;
}
export const occupiedVoxelCapsuleLimits: Readonly<{
  maxProfiles: 4; maxDimension: 256; maxCellsPerProfile: 1048576;
  maxTotalCells: 2097152; maxDisplacementM: 16;
}>;
/** Deterministic immutable union of verified occupancy tiers, independent of render LOD. */
export function createOccupiedVoxelCapsuleColliderV1(config: OccupiedVoxelCapsuleConfigV1): OccupiedVoxelCapsuleColliderV1;
