import test from "node:test";
import assert from "node:assert/strict";
import {compare} from "./browser/isolation/compare.mjs";
const frame=(d=52)=>({ticks:1,dispatches:d,metrics:{dispatches:d,pairHits:0,maxFloorOverlap:0},
  bodies:[{p:[0,1,0],v:[1,0,0],group:1,invMass:1}],edgeStates:[[1,1,0,0]]});
test("isolation ignores only matching dispatch counters",()=>{
 const a=frame(),b=frame(36);
 assert.equal(compare([a],[b]).exact,true);
 b.bodies[0].p[0]=5e-11;
 const result=compare([a],[b]);
 assert.equal(result.exact,false);
 assert.equal(result.firstDifference.path,".bodies.0.p.0");
 assert.equal(result.maxPosition.car,5e-11);
 b.metrics.dispatches=3;
 assert.throws(()=>compare([a],[b]),/counters/);
});
test("isolation exposes contact, topology and kinetic differences independently",()=>{
 const a=frame(),b=frame();
 b.bodies[0].v[0]=2;
 b.bodies[0].group=3;
 b.metrics.pairHits++;
 const r=compare([a],[b]);
 assert.equal(r.maxEnergyDelta,1.5);
 assert.equal(r.firstTopology.slot,0);
 assert.equal(r.firstContact,1);
 b.bodies[0].v[0]=NaN;
 assert.throws(()=>compare([a],[b]),/Nonfinite/);
 assert.throws(()=>compare([a],[]),/Missing/);
});
