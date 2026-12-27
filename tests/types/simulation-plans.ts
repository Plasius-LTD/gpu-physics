import {
  createPhysicsSimulationPlan,
  physicsSimulationPlans,
  type PhysicsSimulationStageId,
} from "@plasius/gpu-physics";
import {
  createPhysicsSimulationPlan as createBrowserPlan,
  physicsSimulationPlans as browserPlans,
} from "@plasius/gpu-physics/browser";

for (const plans of [physicsSimulationPlans, browserPlans]) {
  const description: string = plans.gameplay.description;
  const snapshot: "worldSnapshot" = plans.cinematic.snapshotStageId;
  const stage: PhysicsSimulationStageId = plans.gameplay.stages[0].id;
  const secondary: readonly PhysicsSimulationStageId[] = plans.cinematic.secondarySimulationStageIds;

  // @ts-expect-error Only gameplay and cinematic are published profiles.
  plans.unknown;
  // @ts-expect-error Catalog entries cannot be replaced.
  plans.gameplay = plans.cinematic;
  // @ts-expect-error Individual entries are read-only.
  plans.cinematic.description = "changed";
  // @ts-expect-error Stage order is immutable.
  plans.gameplay.stages.reverse();
  // @ts-expect-error Only the factory supplies the selected profile.
  plans.gameplay.profile;
  // @ts-expect-error Only the factory derives stageOrder.
  plans.cinematic.stageOrder;
  // @ts-expect-error Only the factory adds snapshot stability.
  plans.cinematic.snapshotStability;
}

for (const create of [createPhysicsSimulationPlan, createBrowserPlan]) {
  const { profile, stageOrder, snapshotStability } = create("cinematic");
  const firstStage: PhysicsSimulationStageId = stageOrder[0];
}
