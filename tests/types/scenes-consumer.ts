import {
  openPhysicsScene,
  verifyPhysicsScenes,
  STEP,
  type Vec3,
} from "@plasius/gpu-physics/scenes";
async function review() {
  const crash = await openPhysicsScene("crash", { speed: 10, belt: true });
  try {
    const position: Vec3 = (await crash.step(5)).bodies[crash.scene.nodes.head]
      .p;
    console.log(position, crash.initial.metrics.torsoStrain);
  } finally {
    crash.dispose();
  }
  const chamber = await openPhysicsScene("no-contacts", { seed: 0 });
  try {
    console.log(chamber.initial.balls[0].p, (await chamber.step()).pairHits);
  } finally {
    chamber.dispose();
  }
  await verifyPhysicsScenes({ onFrame: (s) => console.log(s.ticks * STEP) });
  // @ts-expect-error crash options cannot control a chamber
  await openPhysicsScene("closed", { belt: true });
  // @ts-expect-error no automatic CPU solver
  await openPhysicsScene("cpu");
}
void review;
