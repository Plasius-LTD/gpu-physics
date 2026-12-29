import test from "node:test";
import assert from "node:assert/strict";
import { impactMesh, auditImpact, impactWords } from "../src/scenes/impact.js";
import { benchmarkC5Impact } from "../src/scenes.js";
test("C5 shell keeps every structural bond and reciprocal wake route", () => {
  const { cells, tiles, links, edges } = impactMesh();
  assert.equal(cells.length, 215);
  assert.equal(edges, 981);
  assert.ok(tiles.length > 20);
  assert.equal(tiles.flatMap((t) => t.ids).length, 215);
  for (const [i, a] of links.entries())
    for (const e of a) {
      const inverse = links[e.other].find((b) => b.other === i);
      assert.equal(inverse.k, e.k);
      assert.equal(inverse.kind, e.kind);
      if (cells[i].tile !== cells[e.other].tile)
        assert.ok(tiles[cells[e.other].tile].neighbors.includes(cells[i].tile));
    }
  assert.equal(links.flat().filter((e) => e.kind === 1).length, 32);
  assert.equal(links.flat().filter((e) => e.kind === 3).length, 32);
});
test("impact rejects inactive or nonfinite GPU state and invalid options", async () => {
  const mesh = impactMesh();
  const data = new Float32Array(impactWords(mesh, 1));
  assert.throws(() => auditImpact(data, mesh, 2, 1, 1, false), /clock/);
  data[0] = NaN;
  assert.throws(() => auditImpact(data, mesh, 2, 1, 1, false), /Invalid/);
  for (const bad of [
    { copies: 0 },
    { copies: 17 },
    { copies: 1.2 },
    { loadedFraction: -1 },
    { loadedFraction: NaN },
    { reference: 1 },
    { onProgress: 1 },
  ])
    await assert.rejects(benchmarkC5Impact(bad));
});

test("an unloaded shell translates as one frame and rejects hidden forces", () => {
  const mesh = impactMesh();
  const data = new Float32Array(impactWords(mesh, 1));
  data.set([32, 1 / 6, 32, 0], data.length - 4);
  const check = () => auditImpact(data, mesh, 2, 1, 0, false);
  const r = check();
  assert.ok(Math.abs(r.energyRatio - 1) < 1e-12);
  assert.ok(r.momentumError < 1e-12);
  assert.equal(r.solves, 0);
  data[4] = 0.01;
  assert.throws(check, /Free-flight/);
  data[4] = 0;
  data[12] = -1;
  assert.throws(check, /Asymmetric/);
  data[12] = 0;
  const key = mesh.cells.length * 32;
  data[key + 3] = -1;
  assert.throws(check, /Asymmetric/);
  data[key + 3] = 0;
  data[key + 5] = 1;
  assert.throws(check, /Missing bond/);
  data[key + 5] = 0;
  assert.equal(r.workgroups, 1);
  assert.equal(r.bondEvaluations, 0);
  data[8] = 1000;
  assert.throws(check, /balance/);
  data[8] = 0;
  data[9] = 1;
  assert.throws(check, /onset/);
  data[9] = 0;
  data[7] = 3;
  assert.throws(check, /wake/);
});

test("each undirected edge owns a single slot read with opposite signs", () => {
  const { links, edges, bonds, incidence } = impactMesh();
  assert.equal(bonds.length, edges * 8);
  const signs = Array.from({ length: edges }, () => []);
  links.forEach((row, i) =>
    row.forEach((link, j) => {
      const id = incidence[i * 18 + j];
      assert.equal(Math.abs(id), link.edge + 1);
      assert.equal(bonds[8 * link.edge + (id > 0 ? 3 : 7)], i);
      signs[link.edge].push(Math.sign(id));
    }),
  );
  assert.ok(signs.every((s) => s.length === 2 && s[0] === -s[1]));
});

test("rolling impact rejects phantom transfers and spin without torque", async () => {
  const { benchmarkC5RigidImpact } = await import("../src/scenes.js");
  await assert.rejects(benchmarkC5RigidImpact({ miss: 42 }), /workload/);
  const { rigidSetup, auditRigid } =
    await import("../src/scenes/rigid-impact.js");
  const mesh = impactMesh();
  rigidSetup(mesh, false);
  const a = mesh.balls.slice();
  const check = () => auditRigid(a, [0, 0, 0], 0, false, 480);
  assert.throws(check, /transfer/);
  a[8] = 1;
  assert.throws(check, /torque/);
  a[8] = 0;
  a[15] = 0;
  assert.throws(check, /orientation/);
});

test("rigid audit checks both endpoints, rest control and kinetic energy", async () => {
  const { rigidSetup, auditRigid } =
    await import("../src/scenes/rigid-impact.js");
  const mesh = impactMesh();
  rigidSetup(mesh, true);
  const state = mesh.balls.slice(),
    p = [0, 0, 0];
  assert.equal(auditRigid(state, p, 0, true, 480).energy, 0);
  assert.deepEqual(p, [0, 0, 0]);
  state[11] = 1;
  assert.throws(
    () => auditRigid(state, p, 0, true, 480),
    /Unexpected transfer/,
  );
  state[21] = 1;
  assert.throws(() => auditRigid(state, p, 0, false, 10), /Nonreciprocal/);
  state[53] = 1;
  state[20] = 1;
  assert.throws(() => auditRigid(state, p, 0, false, 10), /Nonreciprocal/);
  state[4] = 2;
  state[36] = -1;
  const momentum = [0, 0, 0];
  assert.equal(auditRigid(state, momentum, 1, false, 10).energy, 76);
  assert.deepEqual(momentum, [58, 0, 0]);
  state[22] = 0.03;
  assert.throws(() => auditRigid(state, p, 1, false, 10), /overlap/);
});

test("ground impulse reconstruction is independent of agreement between omega and stored momentum", async () => {
  const { rigidSetup, auditRigid } =
    await import("../src/scenes/rigid-impact.js");
  const mesh = impactMesh();
  rigidSetup(mesh, false);
  const data = new Float32Array(64 + 128);
  data.set(mesh.balls);
  data[65] = 0.01;
  const check = () =>
    auditRigid(data, [0, 0, 0], 0, false, 2, { sum: new Float64Array(6) });
  assert.throws(
    check,
    /Ground torque imbalance.*primary.*ticks.*2.*independent/,
  );
  data[24] = -data[3] * data[65];
  data[8] = data[24] / (0.4 * data[7] * data[3] ** 2);
  assert.ok(check().fields.primaryTorqueError < 1e-7);
  data[8] += 0.01;
  assert.throws(check, /Ground torque imbalance.*primary.*ticks.*2.*omega/);
});

test("seat rig uses the six C5 torso nodes and reciprocal head springs", () => {
  const m = impactMesh(true);
  assert.equal(m.cells.length, 222);
  assert.equal(m.links[m.rig.head].length, 4);
  assert.equal(m.rig.torso.length, 6);
  for (const i of m.rig.torso)
    assert.ok(
      m.links[i].some((e) => m.cells[e.other].material?.startsWith("seat")),
    );
});

test("seat rig checks the rest angle, excessive neck bending and false work before wake", async () => {
  const { rigidSetup, rigidShader } =
    await import("../src/scenes/rigid-impact.js");
  const mesh = impactMesh(true);
  rigidSetup(mesh, true);
  assert.equal(mesh.lead, 0);
  assert.match(rigidShader(false, mesh.rig), /neckImpulse/);
  assert.doesNotMatch(rigidShader(false), /neckImpulse/);
  mesh.journal = true;
  const data = new Float32Array(impactWords(mesh, 1));
  data.set([32, 1 / 6, 32, 0], data.length - 260);
  data.set(mesh.balls, data.length - 256);
  const check = () =>
    auditImpact(data, mesh, 2, 1, 1, false, { sum: new Float64Array(6) });
  const row = check();
  assert.ok(Math.abs(row.neckDegrees - 170.074) < 0.001);
  assert.ok(row.torsoStrain < 1e-10);
  assert.equal(row.frameReductions, 0);
  data[data.length - 1] = 1;
  assert.throws(check, /exchange counters/);
  data[data.length - 1] = 0;
  data[mesh.rig.head * 32] = 0.4;
  assert.throws(check, /Rig response/);
  data[mesh.rig.head * 32] = 0;
  data[mesh.rig.head * 32 + 4] = 1e-5;
  assert.throws(check, /Unforced seat motion/);
});

test("floor oracle rejects wrong direction and excessive friction", async () => {
  const { auditFloor } = await import("../src/scenes/rigid-impact.js");
  const b = new Float32Array(32);
  b[7] = 35;
  b[3] = 0.42;
  b[4] = (0.002 * 5) / 7;
  b[10] = b[4] / b[3];
  assert.throws(() => auditFloor(b, 0.002, -0.02), /floor impulse/);
  b[10] *= -1;
  assert.ok(auditFloor(b, 0.002, -0.02).uncapped);
  assert.throws(() => auditFloor(b, 1, -35), /floor impulse/);
});

test("coupled C5 contains the complete passenger, four wheels and one conservative octet", () => {
  const m = impactMesh(true, { split: true });
  const { first, parent, capsules, wheels } = m.rig.cabin;
  assert.equal(capsules.length, 14);
  assert.equal(wheels.length, 4);
  const kids = m.cells.slice(first);
  assert.equal(kids.length, 8);
  const b = m.cells[parent];
  for (const k of kids) {
    assert.equal(k.m * 8, b.m);
    assert.equal(k.r * 2, b.r);
  }
  for (const axis of [0, 1, 2])
    assert.ok(
      Math.abs(kids.reduce((a, c) => a + c.p[axis] / 8, 0) - b.p[axis]) < 1e-10,
    );
});

test("cabin audit rejects missing children, altered birth velocity and uncontained passenger", async () => {
  const { auditCabin } = await import("../src/scenes/cabin.js");
  const m = impactMesh(true, { split: true });
  const { parent, first, wheels, start } = m.rig.cabin;
  const mass = m.cells.slice(0, first).reduce((a, c) => a + c.m, 0);
  const data = new Float32Array(m.cells.length * 32 + 248);
  const check = () => auditCabin(data, m, 2, mass);
  for (const wheel of wheels) data[wheel * 32 + 24] = 1;
  assert.equal(check().children, 0);
  assert.throws(() => auditCabin(data, m, 2, mass + 1), /ownership/);
  data[32 * parent + 3] = -1;
  assert.throws(check, /octet/);
  for (let i = first; i < first + 8; i++) data[i * 32 + 3] = 1;
  assert.equal(check().children, 8);
  data[data.length - 1] = 0.01;
  assert.throws(check, /birth/);
  data[data.length - 1] = 0;
  data[start * 32 + 2] = 3;
  assert.throws(check, /contact limit/);
  data[start * 32 + 2] = 0;
  data[32 * parent + 4] = -8;
  assert.throws(check, /Unloaded/);
  data[32 * parent + 4] = 0;
  data[wheels[0] * 32 + 24] = 0;
  assert.throws(check, /orientation/);
  assert.throws(
    () => auditCabin(data, impactMesh(true, { split: false }), 2, mass),
    /ownership/,
  );
});

test("cabin solver only uses the supported one-group layout", async () => {
  const { benchmarkC5Cabin } = await import("../src/scenes.js");
  await assert.rejects(benchmarkC5Cabin({ split: 0 }), /subdivision/);
  const m = impactMesh(true, { split: false });
  const { first, start, wheels, capsules } = m.rig.cabin;
  assert.ok(m.cells.length <= 256);
  assert.deepEqual(wheels, [191, 192, 193, 194]);
  for (const id of wheels) assert.equal(m.links[id].length, 4);
  assert.equal(first + 8, m.cells.length);
  for (const [a, b, r] of capsules) {
    assert.ok(a >= start && a < start + 15 && b >= start && b < start + 15);
    assert.ok(r <= Math.min(m.cells[a].r, m.cells[b].r));
  }
});

test("coupled flight never skips the first swept support or a new obstacle",async()=>{
 const {freeFrames}=await import("../src/scenes/cabin.js");
 const {rigidSetup}=await import("../src/scenes/rigid-impact.js");
 const m=impactMesh(true,{split:true});
 rigidSetup(m,false);
 assert.equal(freeFrames(m),3);
 m.balls[0]=-5;
 assert.equal(freeFrames(m),0);
 m.balls[0]=0;
 m.cells[191].p[1]=m.cells[191].r;
 assert.equal(freeFrames(m),0);
});

test("recorded world transforms preserve topology, clocks and independent stage counts",async()=>{
 const {recordCabin}=await import("../src/scenes/cabin-replay.js");
 const {rigidSetup}=await import("../src/scenes/rigid-impact.js");
 const m=impactMesh(true,{split:true});
 rigidSetup(m,false);
 const {parent,first}=m.rig.cabin;
 const data=new Float32Array(32*m.cells.length+8*m.edges+68);
 const base=32*m.cells.length+8*m.edges;
 data[base+1]=2;
 data[base+4]=5;
 data[0]=.5;
 const run={capture:async(a,b,c,p)=>{
   p.stage?.("exchange",1);p.stage?.("exchange",1);
   p.record(data,{children:8,contacts:1,candidateVisits:1,projections:1,childHits:1,capsuleHits:1});
 }};
 const rec=await recordCabin({details:{isFallbackAdapter:true}},m,run,false,true,()=> "digest");
 assert.equal(rec.frames.length,241);
 assert.equal(rec.frames[0].xyz[first],null);
 assert.deepEqual(rec.frames[0].xyz[parent],m.cells[parent].p);
 assert.equal(rec.frames[1].xyz[parent],null);
 assert.equal(rec.frames[1].xyz[first][0],m.cells[first].p[0]+2);
 assert.equal(rec.frames[1].xyz[0][0],m.cells[0].p[0]+2.5);
 assert.equal(rec.frames[1].xyz.at(-2)[0],5);
 assert.equal(rec.stages.length,25);
 assert.deepEqual(rec.stages[0].work.exchange,{dispatches:2,groups:2,gpuMs:null});
});

test("cabin diagnostics name the first exact physical difference, including signed zero",async()=>{
 const {firstCabinDelta}=await import("../src/scenes/cabin-replay.js");
 const a=new Float32Array(50),b=a.slice();
 assert.equal(firstCabinDelta(a,b,1,1),null);
 b[34]=-0;
 assert.deepEqual(firstCabinDelta(a,b,1,1),{region:"bond",index:0,field:2,left:0,right:-0,leftBits:0,rightBits:2147483648});
 b[4]=.5;
 assert.equal(firstCabinDelta(a,b,1,1).region,"cell");
});

test("diagonal child envelope can touch despite the unsplit parent's gap",async()=>{
 const {subdivisionControl}=await import("../src/scenes/fragment-audit.js");
 const result=subdivisionControl();
 assert.ok(Math.abs(result.parentGap-.015)<1e-12);
 assert.ok(Math.abs(result.childDepth-(.0575*(Math.sqrt(3)+2)-.1875))<1e-12);
 assert.equal(result.axialDepth,0);
});

test("child witnesses retain pre/post geometry, ties and independent atomic depth",async()=>{
 const {childWitness,observeFragments}=await import("../src/scenes/fragment-audit.js");
 const cells=[0,1,2,3].map((id)=>({id,p:[id===1?0:id===0?.1875:.0575,0,0],r:id===1?.115:.0575}));
 const mesh={cells,wall:.245,rig:{cabin:{first:2,parent:1,start:4}},fragments:{peak:0,records:[]}};
 const a=new Float32Array(128),b=a.slice();
 a[96]=0;
 b[96]=-.035;
 const w=childWitness(mesh,a,b,4,2,.115);
 assert.equal(w.age,2);
 assert.equal(w.pairs.length,1);
 assert.equal(w.pairs[0].kind,"siblings");
 assert.ok(w.pairs[0].post.depth<w.pairs[0].pre.depth);
 assert.throws(()=>childWitness(mesh,a,b,4,2,.1),/Unmatched GPU/);
 const input=new Float32Array(32*130);
 input.set(a,31*130);input[32*130-1]=Math.fround(.115);
 observeFragments(mesh,input,b,{releaseSubstep:32,ticks:2,childDepth:Math.fround(.115)});
 assert.equal(mesh.fragments.birth.age,0);
 assert.equal(mesh.fragments.records[0].substep,32);
});

test("symmetric child contacts retain both indices and positive prior clearance",async()=>{
 const {childWitness}=await import("../src/scenes/fragment-audit.js");
 const cells=[.2,-.2,0,.1,-.1].map((x,id)=>({id,p:[x,0,0],r:id===2?.115:.0575}));
 const mesh={cells,wall:1,rig:{cabin:{first:3,parent:2,start:5}}};
 const data=new Float32Array(160);
 const event=childWitness(mesh,data,data,1,1,.015);
 assert.deepEqual(event.pairs.map(p=>p.indices),[[0,3],[1,4]]);
 assert.ok(event.pairs.every(p=>p.parentGapAtBirth>0&&p.axis==="x"&&p.kind==="vehicle-child"));
});

test("grid readback catches foreign writes in either parity without skipping the journal",async()=>{
 const {gridReadback}=await import("../src/scenes/cabin-grid.js");
 const bindings=[{size:8},{size:4}];
 const bytes=new Uint8Array([1,2,3,4,1,2,3,4,5,6,5,6]);
 const result=gridReadback(bytes,bindings,4,3,2,true);
 assert.deepEqual(result.map(r=>Array.from(r)),[[1,2,5],[3,4,6]]);
 assert.throws(()=>gridReadback(bytes,bindings,4,3,2,false),/Replica 1 diverged/);
 for(const i of [2,3]){
   const bad=bytes.slice();
   bad[8+i]++;
   assert.throws(()=>gridReadback(bad,bindings,4,3,2,true),/diverged at tick 2/);
 }
 assert.throws(()=>gridReadback(bytes,[{size:5}],4,3,2,true),/stride/);
 assert.throws(()=>gridReadback(bytes,[{size:8}],4,3,2,true),/layout/);
});

test("C5 contact bins cover the full physical support including wheels and released children",()=>{
 const {cells,rig:{cabin:c}}=impactMesh(true,{split:true});
 assert.equal(c.first+8,cells.length);
 assert.equal(c.capsules.length,14);
 // Both expansions include the narrow phase epsilon. Points before
 // the origin must use floor, and a 64-bin wrap may only add a hit.
 for(const child of [false,true]){
  const shapes=child?cells.slice(c.first).map(b=>b.r):[
    ...cells.slice(c.start,c.start+15).map(b=>b.r),...c.capsules.map(l=>l[2])];
  const max=Math.max(...cells.filter((_,i)=>child||i<191||i>=c.first).map(b=>b.r));
  const margin=child ? .4001 : .2091;
  assert.ok(max+.00001<margin);
  for(const r of shapes)for(const x of [-8.01,-.125,-.00001,0,7.999,8.125]){
   const lo=Math.floor((x-margin-r)*8),hi=Math.floor((x+margin+r)*8);
   const bins=new Set(Array.from({length:Math.min(64,hi-lo+1)},(_,i)=>(lo+i)&63));
   for(const sign of [-1,1])assert.ok(bins.has(Math.floor((x+sign*(max+r+.00001))*8)&63));
  }
 }
});

test("spherical parent and released children have identical external support",async()=>{
 const {subdivisionControl}=await import("../src/scenes/fragment-audit.js");
 const control=subdivisionControl();
 assert.ok(control.parentGap>0&&control.childDepth>.027);
 assert.ok(Math.abs(control.octantGap-control.parentGap)<1e-12);
 assert.ok(control.supportJump<1e-12);
 const {cells,rig:{cabin:{parent,first}}}=impactMesh(true,{split:true});
 const p=cells[parent],children=cells.slice(first);
 assert.equal(children.length,8);
 for(const k of [0,1,2])assert.ok(Math.abs(children.reduce((v,c)=>v+c.m*(c.p[k]-p.p[k]),0))<1e-12);
 assert.ok(Math.abs(children.reduce((v,c)=>v+c.m,0)-p.m)<1e-12);
});

test("release witness rejects a displaced child even when its parent's centre is unchanged",async()=>{
 const {birthSurface}=await import("../src/scenes/fragment-audit.js");
 const m=impactMesh(true,{split:true});
 const {first,parent}=m.rig.cabin;
 const state=new Float32Array(m.cells.length*32);
 const legacy=birthSurface(m,state);
 assert.ok(legacy.jump>0);
 m.rig.cabin.octants=true;
 assert.ok(birthSurface(m,state).jump<1e-6);
 const c=m.cells[first];
 for(const k of [0,1,2])state[first*32+k]=m.cells[49].p[k]-c.p[k];
 assert.equal(state[parent*32],0);
 assert.throws(()=>birthSurface(m,state),/expanded/);
});

test("octant union preserves shell clearance for axes, edges, diagonal and off-axis points",async()=>{
 const {closestOctant}=await import("../src/scenes/fragment-audit.js");
 const r=.0575;
 for(const axis of [[1,0,0],[0,-1,1],[1,1,1],[-1,-1,-1],[2,-3,7]]){
   for(const d of [.14,.1725,.1875]){
     const point=axis.map(v=>v*d/Math.hypot(...axis));
     let nearest=Infinity;
     for(let j=0;j<8;j++){
       const centre=axis.map((_,k)=>j&(1<<k)?r:-r);
       const q=closestOctant(point,centre,r,j);
       assert.ok(q.every((v,k)=>Math.abs(v-centre[k])<=r+1e-12));
       nearest=Math.min(nearest,Math.hypot(...q.map((v,k)=>v-point[k])));
     }
     assert.ok(Math.abs(nearest-r-(d-3*r))<1e-12);
   }
 }
});

test("sphere contact oracle distinguishes tangency, separation, compression and moving support",async()=>{
 const {sphereWitness}=await import("../src/scenes/fragment-oracle.js");
 const ball={p:[1,0,0],v:[0,0,0],r:.5,m:2};
 const body={p:[0,0,0],v:[1,0,0],r:.5,m:2};
 assert.equal(sphereWitness(body,ball).impulse,0);
 body.p[0]=-.125;
 assert.equal(sphereWitness(body,ball).impulse,0);
 body.p[0]=.125;
 const hit=sphereWitness(body,ball);
 assert.equal(hit.depth,.125);
 assert.equal(hit.rate,-1);
 assert.equal(hit.impulse,37);
 assert.deepEqual(hit.normal,[1,0,0]);
 ball.v[0]=40;
 assert.equal(sphereWitness(body,ball).impulse,0);
 ball.v[0]=1;
 assert.equal(sphereWitness(body,ball).impulse,36);
});

test("direct-strike fixture requires actual released debris, prior pair and independent momentum",async()=>{
 const {verifyStrikeReport}=await import("../src/scenes/fragment-oracle.js");
 const event={id:288,material:"micro",cellHits:1,rate:-1,octantDepth:.001,impulse:.2};
 const r={birth:{substep:30},trace:Array.from({length:240},(_,i)=>({ticks:2*(i+1),secondaryPairHits:1,secondaryShellHits:1})),transfer:{steps:7680,hits:1,maxError:0,records:[{step:200,events:[event]}]}};
 assert.equal(verifyStrikeReport(r),r);
 for(const mutate of [x=>x.transfer.steps--,x=>x.transfer.records.length=0,x=>x.transfer.maxError=.002,x=>x.trace.forEach(t=>t.secondaryPairHits=0),x=>x.birth.substep=201,x=>x.transfer.records[0].events[0].octantDepth=0,x=>x.transfer.records[0].events[0].id=34,x=>x.transfer.records[0].events[0].rate=1]){
  const x=structuredClone(r);mutate(x);
  assert.throws(()=>verifyStrikeReport(x),/debris strike/);
 }
});

test("substep contact reconstruction rejects both omitted and invented impulses",async()=>{
 const {transferOracle}=await import("../src/scenes/fragment-oracle.js");
 const mesh={cells:[{id:1,p:[0,0,0],m:2,r:.5}],rig:{cabin:{first:1,parent:1}},fragments:{transfer:{tested:0,steps:0,hits:0,maxError:0,records:[]}}};
 const a=new Float32Array(32),next=a.slice(),b=new Float32Array(64);
 b.set([.875,0,0,.5,0,0,0,2],32);b[0]=10;b[7]=1;
 a[4]=-9;
 assert.throws(()=>transferOracle(mesh,1,a,next,b,b),/count disagreement/);
 const updated=b.slice();updated[52]=1;next[31]=1;
 assert.throws(()=>transferOracle(mesh,1,a,next,b,updated),/momentum disagreement/);
 updated[36]=18.5;
 transferOracle(mesh,1,a,next,b,updated);
 assert.equal(mesh.fragments.transfer.maxError,0);
 b[32]=2;
 assert.throws(()=>transferOracle(mesh,1,a,next,b,updated),/count disagreement/);
});

test("later secondary impulses must still be released children and first impact must be 288",async()=>{
 const {verifyStrikeReport}=await import("../src/scenes/fragment-oracle.js");
 const event={material:"micro",cellHits:1,rate:-1,octantDepth:.001,impulse:.2};
 const r={birth:{substep:30},trace:Array.from({length:240},(_,i)=>({ticks:2*(i+1),secondaryPairHits:1,secondaryShellHits:2})),transfer:{steps:7680,hits:2,maxError:0,records:[{step:200,events:[{id:288,...event}]},{step:220,events:[{id:283,...event}]}]}};
 assert.equal(verifyStrikeReport(r),r);
 r.transfer.records[1].events[0].id=280;
 assert.throws(()=>verifyStrikeReport(r),/debris strike/);
 r.transfer.records[1].events[0].id=288;r.transfer.records[0].events[0].id=283;
 assert.throws(()=>verifyStrikeReport(r),/debris strike/);
});

test("positive strike timing cannot be returned on a mismatched trajectory",async()=>{
 const {matchStrike}=await import("../src/scenes/strike-check.js");
 const trace=Array.from({length:240},(_,i)=>({ticks:2*(i+1),childDepth:.005,dispatches:97}));
 const proof={stateSha256:"a",trace,reference:false,adapter:{vendor:"A"}};
 const run={...structuredClone(proof),stateMatch:true};
 run.trace[100].dispatches=65;
 matchStrike(proof,run);
 for(const corrupt of [r=>r.trace.pop(),r=>r.trace[101].childDepth=.006,r=>r.stateSha256="b",r=>r.stateMatch=false,r=>r.adapter.vendor="B"]){
  const b=structuredClone(run);corrupt(b);assert.throws(()=>matchStrike(proof,b),/strike/i);
 }
});

test("octant siblings require intersection of half-spaces and both curved surfaces",async()=>{
 const {octantOverlap}=await import("../src/scenes/strike-check.js");
 const a=[-.5,-.5,-.5],b=[.5,-.5,-.5];
 assert.equal(octantOverlap(a,b,.5,0,1),false);
 assert.equal(octantOverlap(a,[.49,-.5,-.5],.5,0,1),true);
 assert.equal(octantOverlap([.49,-.5,-.5],a,.5,1,0),true);
 assert.equal(octantOverlap(a,[.4,-1.6,-.5],.5,0,1),false);
 assert.equal(octantOverlap(a,[.25,.5,.25],.5,0,7),false);
 assert.equal(octantOverlap(a,[.25,.25,.25],.5,0,7),true);
});

test("cosmetic surfaces respect octant bounds and the ledger records both disagreement directions",async()=>{
 const {octantSurface,inspectSiblings}=await import("../src/scenes/strike-check.js");
 for(let bits=0;bits<8;bits++){
  const sign=[0,1,2].map(k=>bits&(1<<k)?1:-1);
  for(const v of octantSurface(bits,.5)){
   assert.ok(v.every(x=>Math.abs(x)<=.500001));
   assert.ok(Math.hypot(...v.map((x,k)=>x+.5*sign[k]))<=1.000001);
  }
 }
 const cells=Array.from({length:8},(_,id)=>({r:.5,id,p:[id*10,0,0]}));
 const state=new Float32Array(256);
 const siblings={both:0,octantOnly:0,sphereOnly:0,examples:{}};
 const mesh={cells,rig:{cabin:{first:0}},fragments:{siblings}};
 cells[1].p=[.9,.6,0];cells[7].p=[-.5,-.5,-.5];
 inspectSiblings(mesh,state,3);
 assert.equal(siblings.examples.octantOnly.step,3);
 assert.deepEqual(siblings.examples.sphereOnly.ids,[0,7]);
 cells[1].p=[.9,0,0];inspectSiblings(mesh,state,4);
 assert.equal(siblings.both,1);
});

test("interior and exterior sphere witnesses use signed octant exits",async()=>{
 const {ballOctant}=await import("../src/scenes/fragment-oracle.js");
 for(const [x,d] of [[.001,.011],[-.001,.009],[-.011,-.001],[0,.01]]){
  const a={p:Array(3).fill(.0575),v:[0,0,0],r:.0575,m:2};
  const b={p:[x,.02,.03],v:[0,0,0],r:.01,m:1};
  const w=ballOctant(a,b,7);
  assert.ok(Math.abs(w.gap+d)<1e-9);
  assert.equal(w.normal[0],-1);
  assert.equal(w.impulse>0,d>0);
  assert.ok(Number.isFinite(w.impulse));
 }
});
test("clipped response rejects tangencies and separates opposite octants",async()=>{
 const {siblingContact}=await import("../src/scenes/strike-check.js");
 const a=[-.5,-.5,-.5];
 for(const [x,d] of [[.5,0],[.4,.1],[-1.4,.1],[-1.51,0]]){
  const b=[x,-.5,-.5],w=siblingContact(a,b,.5,0,1);
  assert.ok(Math.abs(w.depth-d)<1e-9);
  if(d)assert.equal(w.normal[0],x>0?1:-1);
 }
});

test("pair ledger rejects lost contacts and spurious GPU detections",async()=>{
 const {inspectSiblings}=await import("../src/scenes/strike-check.js");
 const cells=Array.from({length:8},(_,id)=>({id,r:.5,p:[id*10,0,0]}));
 const state=new Float32Array(256),siblings={both:0,octantOnly:0,sphereOnly:0,examples:{}};
 const mesh={cells,rig:{cabin:{first:0}},fragments:{siblings}};
 assert.throws(()=>inspectSiblings(mesh,state,1,0),/Missing pair/);
 assert.throws(()=>inspectSiblings(mesh,state,1,0x30000001),/mask mismatch/);
 cells[1].p=[.9,.6,0];
 assert.throws(()=>inspectSiblings(mesh,state,1,0x30000000),/mask mismatch/);
 inspectSiblings(mesh,state,1,0x30000001);
 assert.equal(siblings.octantOnly,1);
});

test("geometry audit catches velocity signs, missing contacts and bad normals",async()=>{
 const {auditGeometry}=await import("../src/scenes/strike-check.js");
 const input=new Float32Array([.9,0,0,1,1.1,0,0,1]);
 const out=new Float32Array(32);
 out.set([-2.112,0,0,.011,-1.728,0,0,.009]);
 out[12]=-out[0]/2;out[16]=-out[4]/2;out.set([1,0,0,.1],24);
 assert.equal(auditGeometry(input,out).hits,1);
 for(const [k,x] of [[0,NaN],[12,0],[24,-1],[27,0],[31,.02]]){
  const bad=out.slice();bad[k]=x;assert.throws(()=>auditGeometry(input,bad));
 }
});

test("clipped forecast distinguishes a false proxy and an independently closing surface",async()=>{
 const {forecastOctant}=await import("../src/scenes/fragment-oracle.js");
 const body={p:[.5,.5,.5],v:[0,0,0],r:.5,m:2};
 const b={p:[.81,.81,.81],v:[-1,-1,-1],r:.1,m:1};
 b.p=[.77,.77,.77];
 const miss=forecastOctant(body,b,7);
 assert.ok(miss.sphereDepth>0&&miss.depth===0);
 b.p=[1.04,0,0];
 const hit=forecastOctant(body,b,7);
 assert.ok(Math.abs(hit.depth-.06)<1e-9&&hit.sphereDepth===0&&hit.rate===-1&&hit.impulse>0);
 b.v=[50,0,0];assert.equal(forecastOctant(body,b,7).impulse,0);
 b.p=[.01,.2,.3];assert.equal(forecastOctant(body,b,7).normal[0],-1);
});

test("predicted strike is separate from 288 and requires complete geometry and conservation",async()=>{
 const {verifyClippedReport,verifyStrikeReport}=await import("../src/scenes/fragment-oracle.js");
 const hit={id:286,material:"micro",cellHits:1,normal:[1,0,0],rate:-1,depth:.001,octantDepth:.001,impulse:.2};
 const birth=1637,steps=7681-birth;
 const row={secondaryPairHits:1,secondaryShellHits:1,cabinEscape:0,angleViolation:0,massError:0,birthError:0,energyRatio:1,momentumError:0,children:8};
 const r={birth:{substep:birth},response:"clipped",trace:Array.from({length:240},(_,i)=>({...row,ticks:2*(i+1)})),transfer:{steps:7680,hits:1,maxError:0,records:[{step:2848,events:[hit]}]},forecast:{checks:8*steps,first:{step:2848,candidates:[{...hit}]}},siblings:{pairChecks:28*steps,detected:1}};
 assert.equal(verifyClippedReport(r),r);
 assert.throws(()=>verifyStrikeReport(r),/debris strike/);
 for(const mutate of [x=>x.forecast.first.step--,x=>x.forecast.first.candidates[0].id++,x=>x.forecast.first.candidates[0].rate=1,x=>x.forecast.first.candidates[0].impulse*=2,x=>x.forecast.checks--,x=>x.siblings.pairChecks--,x=>x.transfer.records[0].events[0].octantDepth=0,x=>x.trace[1].cabinEscape=.1,x=>x.trace[4].energyRatio=2,x=>x.transfer.maxError=.01]){
  const b=structuredClone(r);mutate(b);assert.throws(()=>verifyClippedReport(b));
 }
});

test("a spherical false positive needs a real positive control and zero clipped response",async()=>{
 const {auditProxyControl}=await import("../src/scenes/strike-check.js");
 const v=[1,1,1,.6-.27*Math.sqrt(3),0,0,0,0];
 assert.ok(auditProxyControl(v).sphereDepth>0);
 for(const k of [0,3,4,7]){
  const bad=v.slice();bad[k]=k<4?0:.001;
  assert.throws(()=>auditProxyControl(bad));
 }
});

test("shared rack layouts start separated and preserve the two AA bodies",async()=>{
 const {attachRack}=await import("../src/scenes/rack.js");
 for(const [name,n] of [["rack",6],["dense",15]]){
  const mesh={rig:{cabin:{}},balls:new Float32Array(64)};
  mesh.balls[3]=.42;
  attachRack(mesh,name);
  assert.equal(mesh.balls[3],Math.fround(.42));
  assert.equal(mesh.balls.length,32*(n+2));
  for(let i=64;i<mesh.balls.length;i+=32){
   const b=mesh.balls.subarray(i);
   assert.ok(b[2]>7&&b[0]+b[3]<3.5&&b[7]>0&&b[4]===0);
   for(let j=64;j<i;j+=32)assert.ok(Math.hypot(b[0]-mesh.balls[j],b[2]-mesh.balls[j+2])>2*b[3]);
  }
 }
});

test("shared pair witnesses reject unilateral, omitted and momentum-free responses",async()=>{
 const {rackOracle}=await import("../src/scenes/fragment-oracle.js");
 const old=new Float32Array(96);
 for(const [i,x] of [[0,-10],[32,0],[64,.999]])old.set([x,.5,0,.5,0,0,0,2],i);
 const next=old.slice();
 next[53]=1;next[85]=1;
 const impulse=288*(1-old[64]);
 next[36]=-impulse/2;next[68]=impulse/2;
 const mask=[0,0,4,4,2,2];
 const run=(bits,state=next)=>{
  const world={pairs:[],steps:0,maxError:0};
  const m={rig:{cabin:{first:0,parent:0}},cells:[],fragments:{world}};
  rackOracle(m,1,[],old,state,0,bits);
  return world;
 };
 const w=run(mask);
 assert.equal(w.pairs[0].a,1001);
 assert.equal(w.pairs[0].b,1002);
 assert.equal(w.pairs[0].total,impulse);
 assert.equal(w.steps,1);
 assert.throws(()=>run([0,0,4,4,0,0]),/Nonreciprocal/);
 assert.throws(()=>run([0,0,0,0,0,0]),/geometry mismatch/);
 const stopped=next.slice();stopped[68]=0;
 assert.throws(()=>run(mask,stopped),/impulse imbalance/);
});
test("shared layouts reject invalid scene names without requesting a device",async()=>{
 const {captureC5SharedWorld,benchmarkC5SharedWorld}=await import("../src/scenes.js");
 await assert.rejects(captureC5SharedWorld({layout:"copies"}),RangeError);
 await assert.rejects(benchmarkC5SharedWorld({reference:"true"}),RangeError);
 await assert.rejects(benchmarkC5SharedWorld({onProgress:1}),TypeError);
});
