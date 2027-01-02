import test from 'node:test';
import assert from 'node:assert/strict';
import * as collision from '../src/collision.js';
const profile={origin:[0,0,0],dimensions:[4,4,4],cellSize:1,occupied:[1+4*(0+4*1),1+4*(1+4*1)]};
const tile=(overrides={})=>({translation:[0,0,0],scale:1,yawRadians:0,mirrorZ:false,...overrides});
const request=(fromFoot,toFoot,overrides={})=>({fromFoot,toFoot,heightM:1.65,radiusM:.38,placement:tile(),allowOverlappingOutwardRetreat:false,...overrides});
test('native occupied grids block body sweep, not empty space or overhead clearance',()=>{
 const collider=collision.createOccupiedVoxelCapsuleColliderV1({schemaVersion:1,centre:[1.5,1,1.5],profiles:[profile]});
 assert.equal(collider.sweep(request([0,0,1.5],[2.5,0,1.5])).blocked,true);
 assert.equal(collider.sweep(request([0,0,3.5],[2.5,0,3.5])).blocked,false);
 assert.equal(collider.sweep(request([0,3,1.5],[2.5,3,1.5])).blocked,false);
 const overlap=collider.sweep(request([1.5,0,1.5],[1.5,0,1.5]));assert.equal(overlap.blocked,true);assert.equal(overlap.overlapsStart,true);
 assert.equal(collider.sweep(request([1.5,0,1.5],[.9,0,1.5])).blocked,true);
 assert.equal(collider.sweep(request([1.5,0,1.5],[.9,0,1.5],{allowOverlappingOutwardRetreat:true})).blocked,false);
 assert.equal(collider.sweep(request([1.3,0,1.5],[1.5,0,1.5],{allowOverlappingOutwardRetreat:true})).blocked,true);
 assert.equal(collider.sweep(request([0,0,1.5],[1.5,0,1.5],{allowOverlappingOutwardRetreat:true})).blocked,true);
});
test('mirrored scaled rotated placement remains authoritative across native tier union and does not retain mutable source state',()=>{
 const finer={origin:[0,0,0],dimensions:[8,8,8],cellSize:.5,occupied:[6+8*(0+8*5)]};
 const collider=collision.createOccupiedVoxelCapsuleColliderV1({schemaVersion:1,centre:[1.5,1,1.5],profiles:[profile,finer]});
 const placement=tile({translation:[10,-.2,20],scale:2,yawRadians:.63,mirrorZ:true}),c=Math.cos(.63)*2,s=Math.sin(.63)*2;
 const world=([x,y,z])=>[10+c*x-s*z,-.2+2*y,20-s*x-c*z];
 const hit=collider.sweep(request(world([2.1,0,2.75]),world([3.5,0,2.75]),{placement}));assert.equal(hit.blocked,true);
 finer.occupied.length=0;
 assert.deepEqual(collider.sweep(request(world([2.1,0,2.75]),world([3.5,0,2.75]),{placement})),hit);
 assert.equal(collider.sweep(request(world([2.1,0,3.75]),world([3.5,0,3.75]),{placement})).blocked,false);
});
test('unknown/unbounded geometry and invalid movement inputs reject before any result',()=>{
 const config={schemaVersion:1,centre:[1.5,1,1.5],profiles:[profile]};
 for(const invalid of [{...config,schemaVersion:2},{...config,profiles:[]},{...config,profiles:[{...profile,occupied:[64]}]},{...config,profiles:[{...profile,occupied:[17,17]}]},{...config,profiles:[{...profile,dimensions:[257,1,1]}]},{...config,profiles:[{...profile,cellSize:0}]},{...config,centre:[0,0,NaN]}]) assert.throws(()=>collision.createOccupiedVoxelCapsuleColliderV1(invalid));
 const collider=collision.createOccupiedVoxelCapsuleColliderV1(config);
 for(const r of [request([NaN,0,0],[0,0,1]),request([0,0,0],[1,0,1],{placement:tile({scale:0})}),request([0,0,0],[1,0,1],{placement:tile({mirrorZ:'yes'})}),request([0,0,0],[1,0,1],{heightM:.5}),request([0,0,0],[1,0,1],{allowOverlappingOutwardRetreat:'yes'}),request([0,0,0],[100,0,0])])assert.throws(()=>collider.sweep(r));
});

test('initial contact cannot tunnel through a clear opposite endpoint',()=>{
 const collider=collision.createOccupiedVoxelCapsuleColliderV1({schemaVersion:1,centre:[.5,.5,.5],profiles:[{origin:[0,0,0],dimensions:[1,1,1],cellSize:1,occupied:[0]}]});
 const sweep=(from,to,allowOverlappingOutwardRetreat=false)=>collider.sweep(request(from,to,{allowOverlappingOutwardRetreat}));
 assert.equal(sweep([-.38,0,.5],[2,0,.5]).blocked,true);
 assert.equal(sweep([-.38,0,.5],[-1,0,.5]).blocked,false);
});
test('legacy retreat cannot cross its centre even if the endpoint is farther outward',()=>{
 const collider=collision.createOccupiedVoxelCapsuleColliderV1({schemaVersion:1,centre:[.5,.5,.5],profiles:[{origin:[0,0,0],dimensions:[1,1,1],cellSize:1,occupied:[0]}]});
 const sweep=(from,to)=>collider.sweep(request(from,to,{allowOverlappingOutwardRetreat:true}));
 assert.equal(sweep([.8,0,.5],[-1,0,.5]).blocked,true);
 assert.equal(sweep([.8,0,.5],[2,0,.5]).legacyRetreat,true);
 assert.equal(sweep([.5,0,.5],[2,0,.5]).legacyRetreat,true);
});

test('both exact lower and upper swept grid-face contacts are admitted inclusively',()=>{
 const collider=collision.createOccupiedVoxelCapsuleColliderV1({schemaVersion:1,centre:[.5,.5,.5],profiles:[{origin:[0,0,0],dimensions:[1,1,1],cellSize:1,occupied:[0]}]});
 const sweep=(from,to)=>collider.sweep(request(from,to,{heightM:2,radiusM:.5}));
 assert.equal(sweep([-1,0,.5],[-.5,0,.5]).blocked,true);
 assert.equal(sweep([2,0,.5],[1.5,0,.5]).blocked,true);
});
test('tangential initial touch can slide without penetration, but stationary contact and incoming motion remain blocked',()=>{
 const collider=collision.createOccupiedVoxelCapsuleColliderV1({schemaVersion:1,centre:[.5,.5,.5],profiles:[{origin:[0,0,0],dimensions:[1,1,1],cellSize:1,occupied:[0]}]});
 const sweep=(from,to)=>collider.sweep(request(from,to));
 assert.equal(sweep([-.38,0,.3],[-.38,0,.7]).blocked,false);
 assert.equal(sweep([-.38,0,.3],[-.38,0,.3]).blocked,true);
 assert.equal(sweep([-.38,0,.3],[-.2,0,.7]).blocked,true);
});
test('validated scaled world geometry near a local coordinate boundary uses internal bounded contact kernels',()=>{
 const collider=collision.createOccupiedVoxelCapsuleColliderV1({schemaVersion:1,centre:[999999.5,.5,.5],profiles:[{origin:[999999,0,0],dimensions:[1,1,1],cellSize:1,occupied:[0]}]});
 const p=tile({scale:.001});
 // The exact reported tiny cell is below the rounded bottom capsule
 // edge here; it is clear geometrically, but must not throw. Move the
 // foot .5m down to put the cell against the central capsule segment.
 assert.equal(collider.sweep(request([1000.1,0,.0005],[1000.2,0,.0005],{placement:p})).blocked,false);
 assert.equal(collider.sweep(request([1000.1,-.5,.0005],[1000.2,-.5,.0005],{placement:p})).blocked,true);
 assert.equal(collider.sweep(request([1001,0,.0005],[1001.1,0,.0005],{placement:p})).blocked,false);
});
