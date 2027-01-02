import test from "node:test";
import assert from "node:assert/strict";
import { createCharacterControllerV1 } from "../src/collision.js";

const config = {
  schemaVersion: 1, radiusM: .4, heightM: 1.8, tileSizeM: 4,
  fixedStepSeconds: .1, gravityMps2: 10, maxHorizontalSpeedMps: 12, maxFallSpeedMps: 40,
};
const tile = (tx, tz, revision = 0, extras = [], quality = "detail") => ({
  tx, tz, revision, quality,
  colliders: [{min:[tx*4,-1,tz*4],max:[(tx+1)*4,0,(tz+1)*4]}, ...extras],
});
const query = (revision, tiles) => ({schemaVersion:1, revision, tiles});
const input = (x=0,z=0) => ({horizontalVelocityMps:[x,z]});
const close = (actual, expected) => assert.ok(Math.abs(actual-expected)<1e-7,`${actual} != ${expected}`);

test("upright capsule falls continuously to real ground, walks across coplanar tile seams and slides along walls", () => {
  const c=createCharacterControllerV1(config,[2,3,2]);
  const world=query(0,[tile(0,0),tile(1,0,0,[{min:[6,0,0],max:[6.2,3,4]}]),tile(2,0)]);
  let frame;
  for(let i=0;i<20;i++) frame=c.step(input(),world);
  close(frame.position[1],.9);
  assert.equal(frame.grounded,true);
  for(let i=0;i<8;i++) frame=c.step(input(6,0),world);
  close(frame.position[0],5.6);
  close(frame.position[1],.9);
  assert.equal(frame.grounded,true);
  frame=c.step(input(6,4),world);
  close(frame.position[0],5.6);close(frame.position[2],2.4);
  assert.equal(frame.velocity[0],0);
  assert.equal(frame.status,"advanced");
});

test("missing and stale streamed tiles hold the last safe state and never invent a floor", () => {
  const c=createCharacterControllerV1(config,[3.25,.9,2]);
  const settled=c.step(input(),query(0,[tile(0,0)]));
  assert.equal(settled.grounded,true);
  let frame=c.step(input(6),query(1,[tile(0,0,1)]));
  assert.equal(frame.status,"missing-collision");
  assert.equal(frame.grounded,false);
  assert.deepEqual(frame.position,settled.position);
  assert.deepEqual(frame.velocity,settled.velocity);
  assert.equal(frame.tick,settled.tick);
  // A delayed pre-edit complete working set is not allowed to resume movement.
  frame=c.step(input(6),query(0,[tile(0,0),tile(1,0)]));
  assert.equal(frame.status,"stale-collision");
  assert.equal(frame.collisionRevision,1);
  assert.deepEqual(frame.position,settled.position);
  // A tile at the wrong revision cannot be substituted.
  assert.throws(()=>c.step(input(6),query(1,[tile(0,0,1),tile(1,0,0)])),/revision/i);
  const recovered=c.step(input(6),query(1,[tile(0,0,1),tile(1,0,1,[],"coarse")]));
  assert.equal(recovered.status,"advanced");
  assert.equal(recovered.collisionQuality,"coarse");
  close(recovered.position[0],3.85);
  const next=c.step(input(6),query(2,[tile(0,0,2),{...tile(1,0,2),colliders:[]}]));
  close(next.position[0],4.45);
  assert.equal(next.grounded,false);
  assert.ok(next.position[1]<.9);
});

test("falling pauses without elapsed time when collision disappears and resumes from actual known-empty data", () => {
  const c=createCharacterControllerV1(config,[2,5,2]);
  const empty={...tile(0,0),colliders:[]};
  const falling=c.step(input(),query(0,[empty]));
  assert.deepEqual(falling.velocity,[0,-1,0]);close(falling.position[1],4.9);
  const blocked=c.step(input(),query(1,[]));
  assert.deepEqual(blocked.velocity,falling.velocity);assert.equal(blocked.tick,falling.tick);
  const next=c.step(input(),query(1,[{...empty,revision:1}]));
  assert.deepEqual(next.velocity,[0,-2,0]);close(next.position[1],4.7);
});

test("exact upright capsule avoids phantom square-corner obstacles and does not tunnel through thin walls", () => {
  const c=createCharacterControllerV1(config,[1,.9,1]);
  const obstacle={min:[2,0,1.39],max:[2.1,2,1.6]};
  let frame=c.step(input(10),query(0,[tile(0,0,0,[obstacle])]));
  assert.ok(frame.position[0]>1.9);assert.ok(frame.position[0]<2);
  close(frame.position[1],.9);
  const wall={min:[2,0,0],max:[2.01,3,4]};
  const fast=createCharacterControllerV1({...config,fixedStepSeconds:.25},[1,.9,1]);
  frame=fast.step(input(12),query(0,[tile(0,0,0,[wall]),tile(1,0)]));
  close(frame.position[0],1.6);
  assert.equal(frame.velocity[0],0);
});

test("collider edits that overlap the capsule block instead of teleporting or inventing contact", () => {
  const c=createCharacterControllerV1(config,[2,.9,2]);
  const start=c.getSnapshot();
  const result=c.step(input(1),query(4,[tile(0,0,4,[{min:[1,0,1],max:[3,2,3]}])]));
  assert.equal(result.status,"overlapping-collision");
  assert.deepEqual(result.position,start.position);
  assert.equal(result.grounded,false);
  assert.equal(result.tick,0);
  assert.equal(result.collisionRevision,4);
  assert.equal(c.step(input(),query(3,[tile(0,0,3)])).status,"stale-collision");
});

test("invalid geometry, configuration, revisions and movement do not change the controller", () => {
  for(const bad of [{schemaVersion:2},{radiusM:NaN},{heightM:.5},{tileSizeM:0},{fixedStepSeconds:.5},{gravityMps2:0},{maxHorizontalSpeedMps:0},{maxFallSpeedMps:-1}])
    assert.throws(()=>createCharacterControllerV1({...config,...bad},[2,1,2]));
  assert.throws(()=>createCharacterControllerV1(config,[2,NaN,2]));
  const c=createCharacterControllerV1(config,[2,.9,2]);
  const before=c.getSnapshot();
  const badQueries=[
    query(-1,[]),{...query(0,[]),schemaVersion:2},query(0,[tile(0,0),tile(0,0)]),
    query(0,[{...tile(0,0),quality:"visual"}]),query(0,[{...tile(0,0),tx:.5}]),
    query(0,[{...tile(0,0),colliders:[{min:[-1,0,0],max:[1,1,1]}]}]),
    query(0,[{...tile(0,0),colliders:[{min:[1,0,0],max:[0,1,1]}]}]),
    query(0,[{...tile(0,0),colliders:[{min:[0,-1,0],max:[4,Infinity,4]}]}]),
    query(0,Array.from({length:257},(_,i)=>tile(i,0))),
    query(0,[{...tile(0,0),colliders:Array(4097).fill(tile(0,0).colliders[0])}]),
  ];
  for(const q of badQueries) assert.throws(()=>c.step(input(),q));
  for(const bad of [{horizontalVelocityMps:[1]},{horizontalVelocityMps:[Infinity,0]},input(12,12),null])
    assert.throws(()=>c.step(bad,query(0,[tile(0,0)])));
  assert.deepEqual(c.getSnapshot(),before);
});

test("repeatable traversal is independent of supplied tile and collider order; snapshots cannot mutate state", () => {
  const a=createCharacterControllerV1(config,[3,.9,2]);
  const b=createCharacterControllerV1(config,[3,.9,2]);
  const tiles=[tile(0,0),tile(1,0,0,[{min:[6,0,3],max:[6.1,3,4]}]),tile(2,0)];
  const reversed=tiles.toReversed().map(t=>({...t,colliders:t.colliders.toReversed()}));
  for(let i=0;i<20;i++) assert.deepEqual(a.step(input(3,.2),query(0,tiles)),b.step(input(3,.2),query(0,reversed)));
  const snapshot=a.getSnapshot();
  snapshot.position[0]=900;
  snapshot.velocity[0]=700;
  assert.deepEqual(a.getSnapshot(),b.getSnapshot());
});

test("long traversal maintains actual ground contact under tile eviction including negative grid coordinates", () => {
  const c=createCharacterControllerV1(config,[-2,.9,2]);
  let frame=c.getSnapshot();
  const revisions=new Set();
  for(let tick=0;tick<800;tick++) {
    const tx=Math.floor(frame.position[0]/4);
    const tiles=[tile(tx-1,0,tick),tile(tx,0,tick),tile(tx+1,0,tick)];
    frame=c.step(input(10,0),query(tick,tiles));
    close(frame.position[1],.9);
    assert.equal(frame.grounded,true);
    assert.equal(frame.status,"advanced");
    assert.equal(frame.tick,tick+1);
    revisions.add(tx);
  }
  close(frame.position[0],798);
  assert.equal(revisions.size,201);
});

test("terminal fall velocity, finite collision bounds and footprint budget are enforced", () => {
  const c=createCharacterControllerV1({...config,maxFallSpeedMps:2},[2,10,2]);
  const empty={...tile(0,0),colliders:[]};
  for(let i=0;i<6;i++) c.step(input(),query(0,[empty]));
  assert.equal(c.getSnapshot().velocity[1],-2);
  close(c.getSnapshot().position[1],8.9);
  assert.throws(()=>createCharacterControllerV1(config,[1000000,1,1]),/capsule/);
  const wide=createCharacterControllerV1({...config,tileSizeM:1,maxHorizontalSpeedMps:100,fixedStepSeconds:.25},[0,2,0]);
  assert.throws(()=>wide.step(input(70,70),query(0,[])),/footprint/);
  assert.throws(()=>c.step(input(),query(1,[{...tile(0,0,1),tx:250000}])),/column max/);
  assert.throws(()=>c.step(input(),query(1,[{...tile(0,0,1),colliders:[{min:[0,0,0],max:[4,1000000,4]}]}])),/box.max/);
  assert.throws(()=>c.step(input(),{...query(1,[]),tiles:null}),/columns/);
  assert.throws(()=>c.step(input(),query(1,[{...tile(0,0,1),colliders:null}])),/colliders/);
});

test("a capsule walks under a touching cave ceiling but cannot enter a lower passage", () => {
  const c=createCharacterControllerV1(config,[1,.9,2]);
  const ceiling={min:[0,1.8,0],max:[4,2,4]};
  const obstruction={min:[2.5,1.5,0],max:[3,2,4]};
  const world=query(0,[tile(0,0,0,[ceiling,obstruction])]);
  const clear=c.step(input(8),world);
  close(clear.position[0],1.8);
  assert.equal(clear.grounded,true);
  const limited=c.step(input(8),world);
  assert.ok(limited.position[0]>2.1 && limited.position[0]<2.5);
  assert.equal(limited.velocity[0],0);
  assert.equal(limited.grounded,true);
});

test("unsupported rounded floor edge slides off without cancelling gravity or penetrating real collision",()=>{
  const floor={min:[0,-1,0],max:[2,0,4]};
  const c=createCharacterControllerV1(config,[2.39,2,2]);
  const world=query(0,[{...tile(0,0),colliders:[floor]}]);
  let frame=c.getSnapshot(),observedEdge=false;
  for(let i=0;i<30;i++){
    frame=c.step(input(),world);
    assert.equal(frame.status,"advanced");
    assert.equal(frame.grounded,false);
    if(frame.position[1]<.9&&frame.position[0]<2.4)observedEdge=true;
    // The actual capsule is the sphere against the vertically expanded floor.
    const closest=frame.position.map((p,k)=>Math.max([0,-1.5,0][k],Math.min([2,.5,4][k],p)));
    assert.ok(Math.hypot(...frame.position.map((p,k)=>p-closest[k]))>=.4-1e-8);
  }
  assert.ok(observedEdge||frame.position[0]>=2.4);
  assert.ok(frame.position[1]<-1,JSON.stringify(frame));
  assert.ok(frame.position[0]>=2.4);
  assert.ok(frame.velocity[1]<0);
});

test("edge clearance admission checks additional streamed columns before moving off the edge",()=>{
  const floor={min:[0,-1,0],max:[3.199,0,4]};
  const c=createCharacterControllerV1(config,[3.589,2,2]);
  const only={...tile(0,0),colliders:[floor]};
  let previous=c.getSnapshot(),blocked;
  for(let i=0;i<10;i++){
    const frame=c.step(input(),query(0,[only]));
    if(frame.status==="missing-collision"){blocked=frame;break;}
    previous=frame;
  }
  assert.ok(blocked);
  assert.equal(blocked.tick,previous.tick);
  assert.deepEqual(blocked.position,previous.position);
  assert.deepEqual(blocked.velocity,previous.velocity);
  const resumed=c.step(input(),query(0,[only,{...tile(1,0),colliders:[]}]));
  assert.equal(resumed.status,"advanced");
  assert.equal(resumed.grounded,false);
  assert.ok(resumed.position[0]>3.589&&resumed.position[1]<previous.position[1]);
});

test("opposing unsupported wedge contacts cannot invent support or tunnel and remain deterministic",()=>{
  const colliders=[{min:[0,-1,0],max:[1.61,0,4]},{min:[2.39,-1,0],max:[4,0,4]}];
  const a=createCharacterControllerV1(config,[2,2,2]),b=createCharacterControllerV1(config,[2,2,2]);
  let final;
  for(let i=0;i<12;i++){
    final=a.step(input(),query(0,[{...tile(0,0),colliders}]));
    assert.deepEqual(final,b.step(input(),query(0,[{...tile(0,0),colliders:colliders.toReversed()}])));
    assert.equal(final.grounded,false);
    assert.equal(final.status,"advanced");
  }
  close(final.position[0],2);assert.ok(final.velocity[1]<-5);
});
