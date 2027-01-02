import test, { before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import * as collision from "../src/collision.js";
import * as browser from "../src/browser.js";
import * as root from "../src/index.js";

// Build from source, so this test also works in a clean checkout with no dist.
before(() => execFileSync("npm", ["run", "build"], { encoding: "utf8", timeout: 60_000 }));
test("existing entrypoints expose additive collision queries", () => {
  for (const name of Object.keys(collision)) {
    assert.equal(browser[name], collision[name]); assert.equal(root[name], collision[name]);
  }
});
test("published collision subpath works in ESM and CJS without browser globals", async () => {
  const esm = await import("@plasius/gpu-physics/collision");
  const cjs = createRequire(import.meta.url)("@plasius/gpu-physics/collision");
  assert.deepEqual(Object.keys(esm).sort(), Object.keys(collision).sort());
  assert.deepEqual(Object.keys(cjs).sort(), Object.keys(collision).sort());
  for (const api of [esm, cjs]) {
    const result = api.sweepSphereAabb({ center: [-10,0,0], radius: 1 }, [20,0,0], { min: [-1,-1,-1], max: [1,1,1] });
    assert.equal(result.time,.4); assert.deepEqual(result.position,[-2,0,0]);
    assert.equal(typeof api.integrateKinematic,"function");
  }
});

test("built portable entrypoints exercise actual character traversal and stale/missing admission", async () => {
  const esm = await import("@plasius/gpu-physics/collision");
  const cjs = createRequire(import.meta.url)("@plasius/gpu-physics/collision");
  for (const api of [esm,cjs]) {
    const controller=api.createCharacterControllerV1({
      schemaVersion:1,radiusM:.4,heightM:1.8,tileSizeM:4,
      fixedStepSeconds:.1,gravityMps2:10,maxHorizontalSpeedMps:12,maxFallSpeedMps:40,
    },[3,.9,2]);
    const tile=(tx,revision)=>({tx,tz:0,revision,quality:"detail",colliders:[{min:[tx*4,-1,0],max:[(tx+1)*4,0,4]}]});
    const step=(revision,tiles)=>controller.step({horizontalVelocityMps:[10,0]},{schemaVersion:1,revision,tiles});
    const first=step(0,[tile(0,0),tile(1,0)]);
    assert.deepEqual(first.position,[4,.9,2]);
    assert.equal(first.grounded,true);
    assert.equal(step(1,[tile(0,1)]).status,"missing-collision");
    assert.equal(step(0,[tile(0,0),tile(1,0)]).status,"stale-collision");
    const resumed=step(1,[tile(0,1),tile(1,1)]);
    assert.deepEqual(resumed.position,[5,.9,2]);
    assert.equal(resumed.tick,2);
  }
});

test('built ESM and CJS occupied voxel query share the same mirrored physical result and retreat policy', async () => {
  const esm=await import('@plasius/gpu-physics/collision');
  const cjs=createRequire(import.meta.url)('@plasius/gpu-physics/collision');
  const receipts=[esm,cjs].map(api=>{
    const collider=api.createOccupiedVoxelCapsuleColliderV1({schemaVersion:1,centre:[.5,.5,.5],profiles:[{origin:[0,0,0],dimensions:[1,1,1],cellSize:1,occupied:[0]}]});
    const sweep=(fromFoot,toFoot)=>collider.sweep({fromFoot,toFoot,heightM:1.65,radiusM:.38,placement:{translation:[5,0,5],scale:2,yawRadians:0,mirrorZ:true},allowOverlappingOutwardRetreat:true});
    return [sweep([4,0,4],[6,0,4]),sweep([6,0,4],[8,0,4]),sweep([4,0,1],[8,0,1])];
  });
  assert.deepEqual(receipts[0],receipts[1]);assert.deepEqual(receipts[0].map(v=>v.blocked),[true,false,false]);
  assert.equal(receipts[0][1].legacyRetreat,true);
});
