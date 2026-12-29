import { openPhysicsScene, verifyPhysicsScenes, benchmarkVoxelIslands, benchmarkVoxelLattice } from "../src/scenes.js";
import test from "node:test";
import assert from "node:assert/strict";
import { makeScene, initial, audit } from "../src/scenes/crash.js";
import { GPUCrash, connect } from "../src/scenes/crash-gpu.js";
import { proof, assessCrash } from "../src/scenes/crash-proof.js";

test("C5 default reset has the complete unrestrained rig and dormant children", () => {
  const scene = makeScene();
  const state = initial(scene);
  assert.equal(scene.speed, 10);
  assert.equal(scene.belt, false);
  assert.equal(state.bodies.length, 338);
  assert.equal(state.edgeStates.length, 1021);
  assert.equal(scene.subdivision.length, 12);
  for (const { children } of scene.subdivision) {
    assert.equal(children.length, 8);
    assert.ok(children.every((id) => state.bodies[id].group === 0));
  }
  const before = audit(scene, state);
  assert.equal(before.finite, true);
  assert.equal(before.cabinEscape, 0);
  assert.equal(before.microFragments, 0);
  assert.equal(before.detachedIntactPanels, 0);
  assert.equal(Object.keys(before.jointAngles).length, 9);
  state.bodies[scene.dummy[0]].p[0] += 10;
  assert.ok(audit(scene, state).cabinEscape > 1);
  assert.notDeepEqual(state.bodies[scene.dummy[0]].p, scene.particles[scene.dummy[0]].p);
  state.edgeStates[0][1] = NaN;
  assert.equal(audit(scene, state).finite, false);
});

test("C5 thresholds reject a missing or invalid frame, contact or fracture", () => {
  const scene = makeScene();
  const baseline = audit(scene, initial(scene));
  // Boundary tests for the numerical predicate only. No simulated GPU results.
  const frames = Array.from({ length: 97 }, (_, i) => ({ ...baseline, ticks: i * 5 }));
  Object.assign(frames.at(-1), { barrierHits: 1, debrisObjectHits: 1 });
  Object.assign(frames[35], { microFragments: 8, detachedIntactPanels: 1 });
  assert.equal(assessCrash(frames).pass, true);
  assert.equal(assessCrash(frames.slice(1)).pass, false);
  for (const [field, value] of Object.entries({
    cabinEscape: 0.005,
    cabinPenetration: 0.04,
    limbPenetration: 0.04,
    maxJointError: 0.15,
    torsoStrain: 0.04,
    angleViolation: 8,
    hingeViolation: 0.12,
    finite: false,
    microFragments: 0,
    detachedIntactPanels: 0,
    ticks: 176,
  })) {
    const altered = frames.with(35, { ...frames[35], [field]: value });
    assert.equal(assessCrash(altered).pass, false, field);
  }
  for (const field of ["barrierHits", "debrisObjectHits"]) {
    assert.equal(assessCrash(frames.with(-1, { ...frames.at(-1), [field]: 0 })).pass, false, field);
  }
});

test("WebGPU absence and unavailable adapter reject cleanly", async (t) => {
  setGlobal(t, "navigator", {});
  await assert.rejects(connect(), /WebGPU/);
  navigator.gpu = { requestAdapter: async () => null };
  await assert.rejects(connect(), /adapter/);
});

function setGlobal(t, key, value) {
  const prev = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { configurable: true, value });
  t.after(() => {
    if (prev) Object.defineProperty(globalThis, key, prev);
    else delete globalThis[key];
  });
}

// A no-op command recorder exercises resource cleanup and must never
// qualify as a successful GPU proof. No integration occurs in this test.
function noOpDevice(t, markers = false) {
  const calls = { groups: [], bindings: [], encoders: 0, submissions: 0, maps: 0, copies: [] };
  setGlobal(t, "GPUBufferUsage", { STORAGE: 1, COPY_DST: 2, COPY_SRC: 4, UNIFORM: 8, MAP_READ: 16, INDIRECT: 32 });
  setGlobal(t, "GPUMapMode", { READ: 1 });
  const buffers = [];
  let dispatches = 0;
  const pass = {
    setPipeline(entry) {
      this.entry = entry;
    },
    setBindGroup(_, group) {
      calls.bindings.push([this.entry, group]);
    },
    dispatchWorkgroups(n,y=1) {
      (calls.grid??=[]).push([this.entry?.name,n,y]);
      calls.groups.push([this.entry, n]);
      dispatches++;
    },
    dispatchWorkgroupsIndirect(args, offset) {
      if(args.size===36){
        assert.equal(offset,{evaluate:0,advance:12,exchange:24}[this.entry.name]);
      }else if(args.size===24){
        assert.equal(offset,this.entry.name==="evaluate"?0:12);
      }else{
        assert.equal(offset, 0);
        assert.deepEqual([...args.initial], [0, 1, 1]);
      }
      calls.groups.push([this.entry, args]);
      dispatches++;
    },
    end() {},
  };
  const device = {
    destructions: 0,
    destroy() {
      this.destructions++;
    },
    createShaderModule() {
      return { getCompilationInfo: async () => ({ messages: [] }) };
    },
    createBindGroupLayout() {},
    createPipelineLayout() {},
    async createComputePipelineAsync({ compute }) {
      return compute.entryPoint;
    },
    queue: {
      writeBuffer(b, offset, data) {
        b.initial = data;
      },
      submit() {
        calls.submissions++;
      },
    },
    createBuffer({ size }) {
      const b = {
        size,
        data: new ArrayBuffer(size),
        destroyed: false,
        destroy() {
          this.destroyed = true;
        },
        async mapAsync() {
          calls.maps++;
        },
        getMappedRange() {
          return this.data;
        },
        unmap() {},
      };
      buffers.push(b);
      return b;
    },
    createBindGroup({ entries }) {
      return entries;
    },
    pushErrorScope() {},
    async popErrorScope() {
      return null;
    },
    createCommandEncoder() {
      calls.encoders++;
      return {
        clearBuffer(args, offset, size) {
          assert.equal(args.size, 12);
          assert.equal(offset, 0);
          assert.equal(size, 4);
        },
        beginComputePass() {
          return pass;
        },
        copyBufferToBuffer(src, _, dst, offset, size) {
          calls.copies.push([dispatches, offset, size]);
          if (markers) {
            // Replay uploaded bytes with a dispatch marker to test offset decoding only.
            const data = src.initial ?? buffers[0].initial;
            new Uint8Array(dst.data, offset, size).set(new Uint8Array(data.buffer ?? data));
            new Float32Array(dst.data, offset, 1)[0] = dispatches;
          }
        },
        finish() {},
      };
    },
  };
  setGlobal(t, "GPUShaderStage", { COMPUTE: 4 });
  setGlobal(t, "navigator", {
    gpu: { requestAdapter: async () => ({ requestDevice: async () => device }) },
  });
  return { calls, device, buffers, pipes: {}, dispatchCount: () => dispatches };
}

test("No-op dispatch fails the very first distance fixture and frees every buffer", async (t) => {
  const conn = noOpDevice(t);
  await assert.rejects(proof(conn, { full: false }), /Rigid-distance fixture/);
  assert.ok(conn.dispatchCount() > 0);
  assert.ok(conn.buffers.length > 0 && conn.buffers.every((b) => b.destroyed));
});

test("C5 bounds requests and releases buffers even when setup or readback fails", async (t) => {
  const conn = noOpDevice(t);
  const scene = makeScene();
  assert.throws(() => new GPUCrash(conn, { ...scene, coreIds: [0] }), /noncoplanar/);
  assert.ok(conn.buffers.every((b) => b.destroyed));
  const solver = new GPUCrash(conn, scene);
  try {
    for (const n of [0, 1.25, 721]) await assert.rejects(solver.run(n), /tick request/);
    assert.equal(conn.dispatchCount(), 0);
    conn.device.popErrorScope = async () => ({ message: "invalid frame" });
    const pending = solver.run(5);
    await assert.rejects(solver.run(1), /concurrent/);
    await assert.rejects(pending, /invalid frame/);
    assert.equal(conn.dispatchCount(), 260);
  } finally {
    solver.destroy();
  }
  assert.ok(conn.buffers.every((b) => b.destroyed));
  await assert.rejects(solver.run(1), /disposed/);
});

for (const id of ["closed", "crash"]) {
  test(`${id} session rejects invalid or concurrent steps and disposes after zero readback`, async (t) => {
    const conn = noOpDevice(t);
    const session = await openPhysicsScene(id);
    assert.equal(session.id, id);
    const { initial } = session;
    assert.equal(initial.ticks, 0);
    assert.equal(initial.dispatches, 0);
    assert.equal(initial.metrics.finite, true);
    if (id === "closed") {
      assert.equal(initial.balls.length, 200);
      assert.equal(initial.open, false);
    } else {
      assert.equal(initial.bodies.length, 338);
      assert.equal(initial.metrics.microFragments, 0);
    }
    for (const ticks of [0, -1, 1.5, 121, NaN]) await assert.rejects(session.step(ticks), RangeError);
    assert.equal(conn.dispatchCount(), 0);
    const pending = session.step();
    await assert.rejects(session.step(), /busy/);
    await assert.rejects(pending, /readback did not advance/);
    assert.equal(conn.dispatchCount(), id === "crash" ? 52 : 6);
    assert.ok(conn.buffers.length > 0 && conn.buffers.every((b) => b.destroyed));
    assert.equal(conn.device.destructions, 1);
    await assert.rejects(session.step(), /disposed/);
    session.dispose();
    assert.equal(conn.device.destructions, 1);
  });
  test(`${id} shader compilation failure rejects before allocating buffers and destroys device`, async (t) => {
    const conn = noOpDevice(t);
    conn.device.createShaderModule = () => ({
      getCompilationInfo: async () => ({
        messages: [{ type: "error", message: "fixture shader error" }],
      }),
    });
    await assert.rejects(openPhysicsScene(id), /fixture shader error/);
    assert.equal(conn.buffers.length, 0);
    assert.equal(conn.device.destructions, 1);
  });
}

test("public verification rejects a zero sphere readback even after dispatch", async (t) => {
  const conn = noOpDevice(t);
  await assert.rejects(verifyPhysicsScenes(), /Sphere velocity mismatch/);
  assert.equal(conn.dispatchCount(), 6);
  assert.ok(conn.buffers.length > 0 && conn.buffers.every((b) => b.destroyed));
  assert.equal(conn.device.destructions, 1);
});

for (const id of ["closed", "crash"]) {
  test(
    id + " capture decodes distinct stride snapshots in one submission and reuses storage",
    async (t) => {
      const { calls, buffers } = noOpDevice(t, true);
      const session = await openPhysicsScene(id);
      try {
        for (const args of [[0], [13], [1.5], [1, 0], [1, 1.25], [12, 11], [1, Infinity]]) {
          await assert.rejects(session.capture(...args), RangeError);
        }
        assert.equal(calls.encoders, 0);
        const batch = session.capture(3, 2);
        await assert.rejects(session.step(), /busy/);
        const frames = await batch;
        const perTick = id === "closed" ? 6 : 52;
        assert.deepEqual(
          frames.map((f) => f.ticks),
          [2, 4, 6],
        );
        for (const f of frames) {
          assert.equal(f.dispatches, f.ticks * perTick);
          assert.equal(f.metrics.finite, true);
          assert.equal((f.balls ?? f.bodies)[0].p[0], f.dispatches);
          if (id === "closed") assert.equal(f.collisionDispatches, f.ticks * 4);
          else assert.equal(f.edgeStates[0][0], f.dispatches);
        }
        assert.equal(calls.encoders, 1);
        assert.equal(calls.submissions, 1);
        assert.equal(calls.maps, 1);
        assert.equal(calls.copies.length, id === "closed" ? 3 : 6);
        if (id === "crash") {
          const { bindings } = calls;
          for (let tick = 0; tick < 6; tick++) {
            for (let k = 0; k < 16; k++) {
              const i = tick * perTick + 3 + k * 3;
              const [projection, body, limb] = bindings.slice(i, i + 3);
              assert.equal(projection[0], k % 2 ? "projectRig" : "projectRigCore");
              assert.equal(body[0], "contact");
              assert.equal(limb[0], "limbContact");
              assert.equal(projection[1][1].resource.buffer, body[1][0].resource.buffer);
              assert.equal(body[1][1].resource.buffer, limb[1][0].resource.buffer);
            }
          }
        }
        const allocated = buffers.length;
        assert.deepEqual(
          (await session.capture(2)).map((f) => f.ticks),
          [7, 8],
        );
        assert.equal((await session.step()).ticks, 9);
        assert.equal(buffers.length, allocated);
      } finally {
        session.dispose();
      }
      assert.ok(buffers.every((b) => b.destroyed));
      await assert.rejects(session.capture(1), /disposed/);
    },
  );
}

test("Oversized crash fixtures cannot silently exceed the GPU bounds table", (t) => {
  const conn = noOpDevice(t);
  assert.throws(() => new GPUCrash(conn, {particles: Array(513), bonds: []}), /tile capacity/);
  assert.equal(conn.buffers.length, 0);
});


test("C5 dispatches disjoint voxel and articulated endpoint jobs", async (t) => {
  const { calls } = noOpDevice(t, true);
  const session = await openPhysicsScene("crash");
  try {
    await session.step();
    const limbs = calls.groups.filter(([entry]) => entry === "limbContact");
    assert.equal(limbs.length, 16);
    // Four voxel receivers per group plus one cooperative group per endpoint.
    assert.ok(limbs.every(([, n]) => n === Math.ceil(338 / 4) + 15));
  } finally {
    session.dispose();
  }
});

test("A joint referencing a chassis body keeps the separate projection passes", async (t) => {
  const conn = noOpDevice(t, true);
  const scene = makeScene();
  scene.angles[0].ids[0] = scene.coreIds[0];
  const solver = new GPUCrash(await connect(), scene);
  try {
    await solver.run(1);
    assert.equal(conn.dispatchCount(), 84);
    assert.equal(conn.calls.groups.filter(([name]) => name === "projectDummy").length, 16);
  } finally {
    solver.destroy();
  }
});

for (const [name, benchmark, reason] of [
  ["island", benchmarkVoxelIslands, /Invalid rigid translation/],
  ["lattice", benchmarkVoxelLattice, /Invalid translation or solve count/],
]) {
  test(
    name + " benchmark rejects no-op indirect dispatch and releases warmup buffers",
    async (t) => {
      const { calls, device, buffers } = noOpDevice(t);
      device.queue.onSubmittedWorkDone = async () => {};
      device.createComputePipelineAsync = async ({ compute }) => ({
        name: compute.entryPoint,
        getBindGroupLayout() {},
      });
      await assert.rejects(benchmark(), reason);
      assert.equal(calls.groups.length, 40);
      assert.equal(calls.maps, 1);
      for (let i = 0; i < calls.groups.length; i += 4) {
        const row = calls.groups.slice(i, i + 4);
        assert.deepEqual(
          row.map(([pipeline]) => pipeline.name),
          ["classify", "refine", "classify", "refine"],
        );
        assert.notEqual(row[1][1], row[3][1]);
      }
      assert.ok(buffers.length && buffers.every((b) => b.destroyed));
      assert.equal(device.destructions, 1);
    },
  );
}

for(const loadedFraction of [0,1]){
 test("C5 rejects no-op dispatch and checks command counts for load "+loadedFraction, async (t) => {
  const { benchmarkC5Impact } = await import("../src/scenes.js");
  const { calls, device, buffers } = noOpDevice(t);
  device.queue.onSubmittedWorkDone = async () => {};
  device.createComputePipelineAsync = async ({compute}) => ({name:compute.entryPoint,getBindGroupLayout() {}});
  await assert.rejects(benchmarkC5Impact({copies:16,loadedFraction}), /clock/);
  const perFrame=loadedFraction?65:1;
  assert.equal(calls.groups.length,10*perFrame);
  for(let i=0;i<calls.groups.length;i++){
    const [pipeline,groups]=calls.groups[i];
    const slot=i%perFrame;
    assert.equal(pipeline.name,slot===0?"classify":slot%2?"evaluate":"advance");
    if(!slot)assert.equal(groups,1);
  }
  assert.equal(calls.maps,1);
  assert.ok(buffers.length && buffers.every((b) => b.destroyed));
  assert.equal(device.destructions,1);
 });
}

test("full crash entry keeps D's physically qualified WGSL separate from the structural benchmark", async (t) => {
  const { createHash } = await import("node:crypto");
  const { device } = noOpDevice(t);
  const create = device.createShaderModule;
  let digest;
  device.createShaderModule = (descriptor) => {
    digest = createHash("sha256").update(descriptor.code).digest("hex");
    return create(descriptor);
  };
  const session = await openPhysicsScene("crash");
  try {
    assert.equal(digest, "c8e9360d17de4ab3fe3560f9b8dbdc11ca9399418c4b280781c8b21291fce86f");
  } finally {
    session.dispose();
  }
});

test("rigid exchange runs between every frozen evaluation and gather, leaving M unchanged",async(t)=>{
 const {benchmarkC5Impact,benchmarkC5RigidImpact}=await import("../src/scenes.js");
 const {createHash}=await import("node:crypto");
 const {calls,device}=noOpDevice(t);
 device.queue.onSubmittedWorkDone=async()=>{};
 device.createComputePipelineAsync=async({compute})=>({name:compute.entryPoint,getBindGroupLayout(){}});
 const create=device.createShaderModule;
 let digest;
 device.createShaderModule=d=>{digest=createHash("sha256").update(d.code).digest("hex");return create(d)};
 await assert.rejects(benchmarkC5RigidImpact(),/clock/);
 assert.equal(calls.groups.length,970);
 calls.groups.forEach(([pipeline],i)=>assert.equal(pipeline.name,i%97?["evaluate","exchange","advance"][(i%97-1)%3]:"classify"));
 await assert.rejects(benchmarkC5Impact(),/clock/);
 assert.equal(digest,"6b1d1cd7a6da2d0a91cbb268e6ad67aff158b0e3cdec447d63e3109f9cb40a0c");
});

test("the N diagnostic preserves the exact failed shader and audits the first frame",async(t)=>{
 const {diagnoseC5GroundTorque}=await import("../src/scenes.js");
 const {createHash}=await import("node:crypto");
 const {calls,device}=noOpDevice(t);
 device.queue.onSubmittedWorkDone=async()=>{};
 device.createComputePipelineAsync=async({compute})=>({name:compute.entryPoint,getBindGroupLayout(){}});
 const create=device.createShaderModule;
 let digest;
 device.createShaderModule=d=>{digest=createHash("sha256").update(d.code).digest("hex");return create(d)};
 await assert.rejects(diagnoseC5GroundTorque(),/clock/);
 assert.equal(calls.groups.length,97);
 assert.equal(digest,"bc1118a0c7d3d6c47b5597d6ebb05f6ed48aa5612ce21b5db13e42db13a674a4");
});

test("floor controls reject a suppressed GPU and release their storage",async t=>{
 const {verifyRollingFloor}=await import("../src/scenes.js");
 const {device,buffers}=noOpDevice(t);
 device.createComputePipelineAsync=async({compute})=>({name:compute.entryPoint,getBindGroupLayout(){}});
 await assert.rejects(verifyRollingFloor(),/floor impulse/);
 assert.ok(buffers.length&&buffers.every(b=>b.destroyed));
});

test("coupled controls reject no-op dispatch before any measured frame",async t=>{
 const {benchmarkC5Cabin}=await import("../src/scenes.js");
 const {device,buffers,calls}=noOpDevice(t);
 device.queue.onSubmittedWorkDone=async()=>{};
 device.createComputePipelineAsync=async({compute})=>({name:compute.entryPoint,getBindGroupLayout(){}});
 await assert.rejects(benchmarkC5Cabin(),/clock/);
 assert.equal(calls.groups.length,970);
 assert.ok(buffers.length&&buffers.every(b=>b.destroyed));
});

test("cabin recording refuses invalid options and a suppressed backend",async t=>{
 const {captureC5Cabin}=await import("../src/scenes.js");
 for(const key of ["profile","split","unconstrained"])assert.throws(()=>captureC5Cabin({[key]:1}),/Invalid recording/);
 const {device,buffers}=noOpDevice(t);
 device.queue.onSubmittedWorkDone=async()=>{};
 device.createComputePipelineAsync=async({compute})=>({name:compute.entryPoint,getBindGroupLayout(){}});
 await assert.rejects(captureC5Cabin(),/clock/);
 assert.ok(buffers.length&&buffers.every(b=>b.destroyed));
});

test("cabin profile resolves timestamp pairs and frees independent query resources",async t=>{
 const {recordCabin}=await import("../src/scenes/cabin-replay.js");
 const {impactMesh}=await import("../src/scenes/impact.js");
 const {rigidSetup}=await import("../src/scenes/rigid-impact.js");
 const mesh=impactMesh(true,{split:true});
 rigidSetup(mesh,false);
 const {device,buffers}=noOpDevice(t);
 let disposed=false;
 device.features=new Set(["timestamp-query"]);
 device.createQuerySet=()=>({destroy:()=>{disposed=true}});
 device.createCommandEncoder=()=>({resolveQuerySet(){},copyBufferToBuffer(){},finish(){}});
 device.queue.submit=()=>{};
 const data=new Float32Array(32*mesh.cells.length+8*mesh.edges+68);
 const run={capture:async(a,b,c,p)=>{
   if(p.stage){
    assert.equal(p.stage("classify",1).timestampWrites.endOfPassWriteIndex,1);
    assert.equal(p.stage("advance",4).timestampWrites.beginningOfPassWriteIndex,2);
   }
   p.record(data,{children:0,contacts:0,candidateVisits:0,projections:0,childHits:0,capsuleHits:0});
 }};
 const rec=await recordCabin({device,details:{isFallbackAdapter:false}},mesh,run,false,true,()=> "digest");
 assert.equal(rec.stages[0].work.advance.gpuMs,0);
 assert.ok(disposed&&buffers.every(b=>b.destroyed));
});

test("cabin isolation preserves the P and Q shaders and never qualifies suppressed work",async t=>{
 const {benchmarkC5Cabin,diagnoseC5Cabin}=await import("../src/scenes.js");
 const {device,calls}=noOpDevice(t);
 device.queue.onSubmittedWorkDone=async()=>{};
 device.createComputePipelineAsync=async({compute})=>({name:compute.entryPoint,getBindGroupLayout(){}});
 const create=device.createShaderModule;
 const {createHash}=await import("node:crypto");
 let digest;
 device.createShaderModule=d=>{digest=createHash("sha256").update(d.code).digest("hex");return create(d)};
 for(const [mode,hash,n] of [
  ["baseline","5ab1e9e612cd8f422fa24ec96950b41603f79035895da504855d8a999f01d7a2",970],
  ["q","a74cbea5666022493e1945fdbfe9a0ac3c1121c42d636145269bcc023c1a7a59",682],
  ["fused","3e0b12a7f0b24c426a8e8208b749ef9fdfddd9c34143da2bac19fcd65a91399d",650]]){
  calls.groups.length=0;
  await assert.rejects(benchmarkC5Cabin({mode}),/clock/);
  assert.equal(digest,hash);assert.equal(calls.groups.length,n);
 }
 const report=await diagnoseC5Cabin({left:"prune",right:"flight"});
 assert.equal(report.exact,false);assert.equal(report.compared,1);
 assert.ok(report.runs.every(r=>!r.passed&&/clock/.test(r.error)));
 await assert.rejects(benchmarkC5Cabin({mode:"fake"}),/Invalid cabin/);
});

test("partitioned contact and advance preserve ordered two-dispatch substeps and reject no-op work",async t=>{
 const {benchmarkC5Cabin}=await import("../src/scenes.js");
 const {device,calls}=noOpDevice(t);
 device.queue.onSubmittedWorkDone=async()=>{};
 device.createComputePipelineAsync=async({compute})=>({name:compute.entryPoint,getBindGroupLayout(){}});
 await assert.rejects(benchmarkC5Cabin({mode:"partitioned"}),/clock/);
 assert.equal(calls.groups.length,650);
 assert.deepEqual(calls.groups.slice(0,3).map(([p,n])=>[p.name,n]),[["classify",1],["evaluate",21],["exchange",5]]);
});

test("scaled cabins use distinct bindings in one pass and retain the final audit",async t=>{
 const {benchmarkC5Cabin}=await import("../src/scenes.js");
 const {device,calls,buffers}=noOpDevice(t);
 device.queue.onSubmittedWorkDone=async()=>{};
 device.createComputePipelineAsync=async({compute})=>({name:compute.entryPoint,getBindGroupLayout(){}});
 await assert.rejects(benchmarkC5Cabin({mode:"partitioned",replicas:2}),/clock/);
 assert.equal(calls.groups.length,1300);
 assert.notEqual(calls.bindings[0][1][1].resource.buffer,calls.bindings[1][1][1].resource.buffer);
 assert.ok(buffers.every(b=>b.destroyed));
 await assert.rejects(benchmarkC5Cabin({mode:"flight",replicas:4}),/Invalid cabin scale/);
 await assert.rejects(benchmarkC5Cabin({mode:"fused",replicas:16}),/Invalid cabin scale/);
});

test("fragment observation rejects unsupported schedules and no-op dispatch",async t=>{
 const {diagnoseC5Fragments}=await import("../src/scenes.js");
 const {device,buffers}=noOpDevice(t);
 device.queue.onSubmittedWorkDone=async()=>{};
 device.createComputePipelineAsync=async({compute})=>({name:compute.entryPoint,getBindGroupLayout(){}});
 await assert.rejects(diagnoseC5Fragments({mode:"partitioned"}),/Invalid fragment schedule/);
 await assert.rejects(diagnoseC5Fragments(),/clock/);
 assert.ok(buffers.length&&buffers.every(b=>b.destroyed));
});

test("grid dispatch count is constant across all supported cabin counts",async t=>{
 const {benchmarkC5Cabin}=await import("../src/scenes.js");
 const {device,calls,buffers}=noOpDevice(t);
 device.queue.onSubmittedWorkDone=async()=>{};
 device.createComputePipelineAsync=async({compute})=>({name:compute.entryPoint,getBindGroupLayout(){}});
 for(const mode of ["grid","grid-fused"])for(const replicas of [1,2,4,8]){
  calls.grid=[];
  await assert.rejects(benchmarkC5Cabin({mode,replicas}),/clock/);
  assert.equal(calls.grid.length,650);
  assert.deepEqual(calls.grid.slice(0,3),[
   ["classify",1,replicas],["evaluate",mode==="grid"?21:17,replicas],["exchange",mode==="grid"?5:1,replicas]]);
 }
 assert.ok(buffers.every(b=>b.destroyed));
});

test("alternating grid rejects incomplete rows and a suppressed clock",async t=>{
 const {diagnoseC5Grid}=await import("../src/scenes.js");
 const {device,buffers}=noOpDevice(t);
 device.queue.onSubmittedWorkDone=async()=>{};
 device.createComputePipelineAsync=async({compute})=>({name:compute.entryPoint,getBindGroupLayout(){}});
 await assert.rejects(diagnoseC5Grid({replicas:1}),/Invalid isolation/);
 await assert.rejects(diagnoseC5Grid({mode:"partitioned"}),/Invalid isolation/);
 await assert.rejects(diagnoseC5Grid({replicas:4}),/clock/);
 assert.ok(buffers.every(b=>b.destroyed));
});

test("grid experiments vary one stage and retain independent large batches",async t=>{
 const {benchmarkC5Cabin,profileC5Grid}=await import("../src/scenes.js");
 const {device,calls,buffers}=noOpDevice(t);
 device.queue.onSubmittedWorkDone=async()=>{};
 device.createComputePipelineAsync=async({compute})=>({name:compute.entryPoint,getBindGroupLayout(){}});
 for(const [mode,replicas,clock] of [["grid-fused",16,false],["grid-clock",32,true],["grid-dual",2,false],["grid-mask",1,false],["grid-fast",64,true]]){
  calls.grid=[];
  await assert.rejects(benchmarkC5Cabin({mode,replicas}),/clock/);
  assert.equal(calls.grid.length,clock?640:650);
  assert.deepEqual(calls.grid.slice(clock?0:1,clock?2:3),[["evaluate",17,replicas],["exchange",1,replicas]]);
 }
 await assert.rejects(benchmarkC5Cabin({mode:"grid",replicas:128}),/scale/);
 await assert.rejects(profileC5Grid({mode:"flight"}),/grid profile/);
 assert.ok(buffers.every(b=>b.destroyed));
});

test("shared worlds reject a suppressed GPU and allocate independent target ledgers",async t=>{
 const {captureC5SharedWorld}=await import("../src/scenes.js");
 const {device}=noOpDevice(t);
 device.queue.onSubmittedWorkDone=async()=>{};
 device.createComputePipelineAsync=async({compute})=>({name:compute.entryPoint,getBindGroupLayout(){}});
 const create=device.createShaderModule;
 let shader="";
 device.createShaderModule=d=>{shader=d.code;return create(d)};
 for(const [layout,n] of [["rack",8],["dense",17]]){
  await assert.rejects(captureC5SharedWorld({layout}),/clock/);
  assert.ok(shader.includes("const ballCount="+n+"u;"));
  assert.ok(shader.includes("rackContact(i,p,v)")&&shader.includes("rackStep(i,"));
 }
});
