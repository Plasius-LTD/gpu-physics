import {
  captureC5SharedWorld, benchmarkC5SharedWorld, verifyC5MissingContact,
  verifyC5ClippedStrike, captureC5ClippedStrike, benchmarkC5ClippedStrike,
  verifyC5ClippedContacts,
  openPhysicsScene,
  benchmarkPhysicsScene,
  benchmarkVoxelIslands,
  benchmarkVoxelLattice,
  benchmarkC5Impact,
  benchmarkC5RigidImpact,
  diagnoseC5GroundTorque,
  verifyRollingFloor,
  benchmarkC5Cabin,
  captureC5Cabin,
  diagnoseC5Cabin,
  diagnoseC5Fragments,
  verifyC5DebrisStrike,
  benchmarkC5DebrisStrike,captureC5DebrisStrike,
  diagnoseC5Grid,
  profileC5Grid,
  verifyPhysicsScenes,
  STEP,
  type Vec3,
} from "@plasius/gpu-physics/scenes";
async function review() {
  const crash = await openPhysicsScene("crash", { speed: 10, belt: true });
  try {
    const position: Vec3 = (await crash.step(5)).bodies[crash.scene.nodes.head]
      .p;
    const frames = await crash.capture(12, 10);
    console.log(frames[0].metrics.cabinEscape);
    console.log(position, crash.initial.metrics.torsoStrain);
  } finally {
    crash.dispose();
  }
  const chamber = await openPhysicsScene("no-contacts", { seed: 0 });
  try {
    console.log((await chamber.capture(3))[0].balls.length);
    console.log(chamber.initial.balls[0].p, (await chamber.step()).pairHits);
  } finally {
    chamber.dispose();
  }
  console.log((await benchmarkVoxelLattice()).work.peakSoftStrain);
  console.log((await benchmarkC5Impact({copies: 2, loadedFraction: .5})).trace[0].momentumError);
  console.log((await benchmarkC5RigidImpact({miss:false})).trace[0].secondarySpinPeak);
  console.log((await diagnoseC5GroundTorque()).trace[0].primaryTorqueError);
  console.log((await verifyRollingFloor())[0].slip);
  console.log((await benchmarkC5Cabin({split:true})).trace[0].capsuleHits);
  console.log((await benchmarkC5Cabin({mode:"partitioned",replicas:2})).batch.replicaMatch);
  console.log((await captureC5Cabin({profile:true})).frames[1].xyz[0]);
  console.log((await diagnoseC5Cabin({left:"prune",right:"flight",rightReference:false})).first?.field);
  console.log((await diagnoseC5Fragments({mode:"wall"})).birth.age);
  console.log((await diagnoseC5Grid({replicas:4})).intact.trace[0].children);
  console.log((await benchmarkC5RigidImpact({articulated:true})).trace[0].neckDegrees);
  const scaled = await benchmarkVoxelIslands({cells: 256, loadedFraction: 0.25});
  console.log(scaled.work.refinedCellTicks);
  const report = await benchmarkPhysicsScene("closed", {
    onProgress: (s) => console.log(s.mode, s.frame),
  });
  console.log(
    report.resident.summary.gpuMs?.p95,
    report.readback.worstContact?.ticks,
  );
  await verifyPhysicsScenes({ onFrame: (s) => console.log(s.ticks * STEP) });
  // @ts-expect-error crash options cannot control a chamber
  await openPhysicsScene("closed", { belt: true });
  // @ts-expect-error no automatic CPU solver
  await openPhysicsScene("cpu");
}
void review;
void profileC5Grid({mode:"grid-fast", replicas:32}).then(p=>p.stages.map(s=>s.work));
void diagnoseC5Fragments({mode:"support"}).then(r=>[r.pinned.peak,r.surface.jump]);
void benchmarkC5Cabin({mode:"grid-combined",replicas:2});
void verifyC5DebrisStrike().then(r=>r.transfer.records.map(s=>s.observed));
void captureC5DebrisStrike().then(r=>r.audit.siblings.octantOnly);
void benchmarkC5DebrisStrike({response:"supported"}).then(r=>r.audit.transfer.hits);
void verifyC5ClippedContacts().then(r=>r.pairs);
void verifyC5DebrisStrike({response:"clipped"}).then(r=>r.siblings.pairChecks);
void verifyC5ClippedStrike().then(r=>r.forecast.first.candidates[0].depth);
void captureC5ClippedStrike({reference:true}).then(r=>r.audit.forecast.sphereOnly);
void benchmarkC5ClippedStrike().then(r=>r.audit.forecast.checks);
// @ts-expect-error the clipped case has a fixed law
void verifyC5ClippedStrike({response:"original"});
void captureC5SharedWorld({layout:"dense",reference:true}).then(r=>r.audit.world.rigidPairCount);
void benchmarkC5SharedWorld({layout:"rack"}).then(r=>r.work.activeCells);
void verifyC5MissingContact().then(r=>r.step);
// @ts-expect-error independent copies do not define a shared world
void captureC5SharedWorld({replicas:8});
import {openImpactSparks, verifyImpactSparks, benchmarkImpactSparks, type C5WorldRecording} from "@plasius/gpu-physics/scenes";
async function proofSparks(scene:C5WorldRecording){
 const s=await openImpactSparks(scene);
 await s.next();await s.inspect();s.reset();s.close();
 return [await verifyImpactSparks(scene),await benchmarkImpactSparks(scene,{capacity:100000})];
}
void proofSparks;
import {captureMaterialYard} from "@plasius/gpu-physics/scenes";
void captureMaterialYard({speed:12}).then(result=>result.summary.deflection);
import { verifyDeckOverload } from "@plasius/gpu-physics/scenes";
void captureMaterialYard({speed:1.5,masks:true,overload:true}).then(verifyDeckOverload);
import { verifyMasonry } from "@plasius/gpu-physics/scenes";
void captureMaterialYard({speed:12,masonry:true}).then(verifyMasonry);
import {verifyBrickStrike} from "@plasius/gpu-physics/scenes";
void captureMaterialYard({speed:1.5,masonry:true,striped:true,anyImpact:true,striker:true}).then(verifyBrickStrike);
import {assessSupport, verifySupport} from "@plasius/gpu-physics/scenes";
void captureMaterialYard({speed:1.5,masonry:true,striped:true,anyImpact:true,support:"braced",trial:"rest"}).then(r=>[assessSupport(r).maximum.panel,verifySupport(r).jitter]);
import {verifyWallLedger,yardYawProbe} from "@plasius/gpu-physics/scenes";
void captureMaterialYard({ledger:true,masonry:true,anyImpact:true,support:"braced",striped:true}).then(verifyWallLedger);
void yardYawProbe(5).peakForce;
import {verifyYardTruss} from "@plasius/gpu-physics/scenes";
void verifyYardTruss().then(r=>r.samples[0].torque);
void captureMaterialYard({support:"truss",speed:1.5,masonry:true,trial:"roll"});
import {assessCrush} from "@plasius/gpu-physics/scenes";
void captureMaterialYard({support:"fold",speed:12,masonry:true,anyImpact:true,striped:true}).then(r=>assessCrush(r).peakCrush);
import {verifyYardWork} from "@plasius/gpu-physics/scenes";
void captureMaterialYard({support:"fold",speed:12,barrier:true,striped:true,ledger:true,energyAudit:true}).then(r=>verifyYardWork(r).curve);
