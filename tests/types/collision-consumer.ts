import "./simulation-plans.js";
import { sweepSphereAabb, integrateKinematic, type CollisionSweepHit, type KinematicState } from "@plasius/gpu-physics/collision";
import { intersectAabbs } from "@plasius/gpu-physics/browser";
import { intersectSpheres, type CollisionVector3 } from "@plasius/gpu-physics";

const zero: CollisionVector3 = [0, 0, 0];
const state: KinematicState = integrateKinematic({ position: zero, velocity: zero }, zero, 1/60);
const result: CollisionSweepHit | null = sweepSphereAabb({ center: state.position, radius: 1 }, zero, { min: zero, max: zero });
intersectAabbs({ min: zero, max: zero }, { min: zero, max: zero });
intersectSpheres({ center: zero, radius: 1 }, { center: zero, radius: 2 });
if (result) { const time: number = result.time; const normal: CollisionVector3 = result.normal; void time; void normal; }
// @ts-expect-error A collision vector has exactly three components.
integrateKinematic({position:[0,0], velocity:zero}, zero, 1/60);
// @ts-expect-error A box cannot be passed as a sphere.
intersectSpheres({min:zero,max:zero}, {center:zero,radius:1});

import {
  createCharacterControllerV1, type CharacterCollisionQuery,
  type CharacterControllerConfig, type CharacterMovementFrame,
} from "@plasius/gpu-physics/collision";
import { createCharacterControllerV1 as fromBrowser } from "@plasius/gpu-physics/browser";
import { createCharacterControllerV1 as fromRoot } from "@plasius/gpu-physics";

const config: CharacterControllerConfig = {
  schemaVersion: 1, radiusM: .4, heightM: 1.8, tileSizeM: 4,
  fixedStepSeconds: .1, gravityMps2: 10, maxHorizontalSpeedMps: 12, maxFallSpeedMps: 40,
};
const query: CharacterCollisionQuery = {
  schemaVersion: 1, revision: 0,
  tiles: [{tx:0,tz:0,revision:0,quality:"coarse",colliders:[]}],
};
const controller = createCharacterControllerV1(config,[2,.9,2]);
const movement: CharacterMovementFrame = controller.step({horizontalVelocityMps:[1,0]},query);
const grounded: boolean = movement.grounded;
void grounded;
fromBrowser(config,[2,.9,2]);fromRoot(config,[2,.9,2]);
// @ts-expect-error renderer meshes are not authoritative collision columns.
controller.step({horizontalVelocityMps:[0,0]}, {...query,tiles:[{tx:0,tz:0,revision:0,quality:"visual",colliders:[]}]});
// @ts-expect-error movement configuration has exactly two horizontal velocity components.
controller.step({horizontalVelocityMps:[0,0,0]},query);
// @ts-expect-error schema version is explicit and immutable.
const unsupported: CharacterCollisionQuery = {...query,schemaVersion:2};
void unsupported;

import { createOccupiedVoxelCapsuleColliderV1,type OccupiedVoxelCapsuleSweepV1 } from '@plasius/gpu-physics/collision';
const occupied=createOccupiedVoxelCapsuleColliderV1({schemaVersion:1,centre:[.5,.5,.5],profiles:[{origin:[0,0,0],dimensions:[1,1,1],cellSize:1,occupied:[0]}]});
const sweep:OccupiedVoxelCapsuleSweepV1={fromFoot:[-1,0,.5],toFoot:[1,0,.5],heightM:1.65,radiusM:.38,placement:{translation:[0,0,0],scale:1,yawRadians:0,mirrorZ:true},allowOverlappingOutwardRetreat:false};
const blocked:boolean=occupied.sweep(sweep).blocked;void blocked;
// @ts-expect-error A complete world-space foot coordinate is required.
occupied.sweep({...sweep,fromFoot:[0,0]});
// @ts-expect-error Version is explicit and immutable.
createOccupiedVoxelCapsuleColliderV1({schemaVersion:2,centre:[0,0,0],profiles:[]});
