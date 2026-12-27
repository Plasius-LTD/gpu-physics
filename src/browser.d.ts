export type PhysicsWorkerQueueClass = "simulation" | "render";
export type PhysicsWorkerAuthority =
  | "authoritative"
  | "non-authoritative-simulation"
  | "visual";
export type PhysicsWorkerImportance = "low" | "medium" | "high" | "critical";
export type PhysicsWorkerProfile = "gameplay" | "cinematic";
export type PhysicsSimulationStageId =
  | "intentResolution"
  | "broadphase"
  | "narrowphase"
  | "solver"
  | "authoritativeCommit"
  | "clothAssist"
  | "fracturePreview"
  | "animationStateInputs"
  | "worldSnapshot"
  | "transforms"
  | "contactVisuals";
export type PhysicsSimulationStagePhase =
  | "simulation"
  | "secondary-simulation"
  | "animation-inputs"
  | "handoff"
  | "visual-follow-up";
export type PhysicsSnapshotStability = "post-authoritative-commit";

export interface PhysicsWorkerBudgetLevelConfig {
  readonly maxDispatchesPerFrame: number;
  readonly maxJobsPerDispatch: number;
  readonly cadenceDivisor: number;
  readonly workgroupScale: number;
  readonly maxQueueDepth: number;
  readonly metadata: Readonly<Record<string, unknown>>;
}

export interface PhysicsWorkerBudgetLevel {
  readonly id: "low" | "medium" | "high";
  readonly estimatedCostMs: number;
  readonly config: PhysicsWorkerBudgetLevelConfig;
}

export interface PhysicsWorkerJobManifest {
  readonly key: string;
  readonly label: string;
  readonly worker: Readonly<{
    jobType: string;
    queueClass: PhysicsWorkerQueueClass;
    priority: number;
    dependencies: readonly string[];
    schedulerMode: "dag";
  }>;
  readonly performance: Readonly<{
    id: string;
    jobType: string;
    queueClass: PhysicsWorkerQueueClass;
    domain: string;
    authority: PhysicsWorkerAuthority;
    importance: PhysicsWorkerImportance;
    levels: readonly PhysicsWorkerBudgetLevel[];
  }>;
  readonly debug: Readonly<{
    owner: string;
    queueClass: PhysicsWorkerQueueClass;
    jobType: string;
    tags: readonly string[];
    suggestedAllocationIds: readonly string[];
  }>;
}

export interface PhysicsWorkerManifest {
  readonly schemaVersion: 1;
  readonly owner: string;
  readonly profile: PhysicsWorkerProfile;
  readonly schedulerMode: "dag";
  readonly description: string;
  readonly suggestedAllocationIds: readonly string[];
  readonly jobs: readonly PhysicsWorkerJobManifest[];
}

export interface PhysicsSimulationStage {
  readonly id: PhysicsSimulationStageId;
  readonly phase: PhysicsSimulationStagePhase;
  readonly authority: PhysicsWorkerAuthority;
  readonly queueClass?: PhysicsWorkerQueueClass;
  readonly jobType?: string;
  readonly dependencies: readonly PhysicsSimulationStageId[];
  readonly output: string;
}

export interface PhysicsSimulationPlan {
  readonly profile: PhysicsWorkerProfile;
  readonly description: string;
  readonly snapshotStageId: "worldSnapshot";
  readonly snapshotStability: PhysicsSnapshotStability;
  readonly stageOrder: readonly PhysicsSimulationStageId[];
  readonly secondarySimulationStageIds: readonly PhysicsSimulationStageId[];
  readonly stages: readonly PhysicsSimulationStage[];
}

export interface PhysicsWorldSnapshot {
  readonly schemaVersion: 1;
  readonly stage: "worldSnapshot";
  readonly stability: PhysicsSnapshotStability;
  readonly profile: PhysicsWorkerProfile;
  readonly frameId: string;
  readonly tick: number;
  readonly simulationTimeMs: number;
  readonly authoritativeTransformRevision: number;
  readonly secondarySimulationRevision?: number;
  readonly animationInputRevision?: number;
  readonly bodyCount?: number;
  readonly dynamicBodyCount?: number;
  readonly contactCount?: number;
  readonly includesSecondarySimulation: boolean;
  readonly metadata: Readonly<Record<string, unknown>>;
}

export const physicsDebugOwner: "physics";
export const physicsWorkerQueueClasses: Readonly<{
  simulation: "simulation";
  render: "render";
}>;
export const defaultPhysicsWorkerProfile: "gameplay";
export const physicsSimulationStageOrder: readonly [
  "intentResolution",
  "broadphase",
  "narrowphase",
  "solver",
  "authoritativeCommit",
  "secondarySimulation",
  "animationStateInputs",
  "worldSnapshot",
  "visualFollowUp",
];
export const physicsWorkerManifests: Readonly<
  Record<PhysicsWorkerProfile, PhysicsWorkerManifest>
>;
export const physicsWorkerProfileNames: readonly PhysicsWorkerProfile[];
export function getPhysicsWorkerManifest(
  profile?: PhysicsWorkerProfile
): PhysicsWorkerManifest;
export const physicsSimulationPlans: Readonly<
  Record<
    PhysicsWorkerProfile,
    Pick<
      PhysicsSimulationPlan,
      "description" | "snapshotStageId" | "secondarySimulationStageIds" | "stages"
    >
  >
>;
export function createPhysicsSimulationPlan(
  profile?: PhysicsWorkerProfile
): PhysicsSimulationPlan;
export function createPhysicsWorldSnapshot(input: {
  frameId: string;
  tick: number;
  simulationTimeMs: number;
  profile?: PhysicsWorkerProfile;
  authoritativeTransformRevision: number;
  secondarySimulationRevision?: number;
  animationInputRevision?: number;
  bodyCount?: number;
  dynamicBodyCount?: number;
  contactCount?: number;
  metadata?: Readonly<Record<string, unknown>>;
}): PhysicsWorldSnapshot;
export * from "./collision.js";
