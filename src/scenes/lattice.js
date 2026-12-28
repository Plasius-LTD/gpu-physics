// Independent translating 4×4×4 lattices. Alternating planes and spheres load
// faces. Nodes move freely in Y and Z in the translating local frame.
import { requestSceneDevice } from "./crash-gpu.js";
import { runBenchmark } from "./benchmark.js";

// Reflect traversal order across each midplane so mirror pairs accumulate
// in the same order. One directed list per cell, shared by all islands.
export function latticeBonds() {
  const bonds = new Float32Array(64 * 18 * 4);
  for (let i = 0; i < 64; i++) {
    const x = i % 4,
      y = (i >> 2) % 4,
      z = i >> 4;
    let j = i * 18 * 4;
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (let c = -1; c <= 1; c++) {
          const distance = a * a + b * b + c * c;
          if (distance !== 1 && distance !== 2) continue;
          const dx = x < 2 ? a : -a,
            dy = y < 2 ? b : -b,
            dz = z < 2 ? c : -c;
          if ([x + dx, y + dy, z + dz].some((v) => v < 0 || v > 3)) continue;
          // A compliant central seam between two stiff blocks.
          const soft = x < 2 !== x + dx < 2;
          bonds.set([dx, dy, dz, soft ? 0.35 : 0.9], j);
          j += 4;
        }
  }
  return bonds;
}

const shader = /* wgsl */ `
struct Cell {d:vec4f,v:vec4f} // xyz displacement and velocity, w peak strains
struct Lattice {
 pose:vec4f,
 left:atomic<u32>,right:atomic<u32>,pad:vec2f,
 cells:array<Cell,64>
}
struct Params {n:u32,loaded:u32,full:u32,pad:u32}
@group(0) @binding(0) var<storage,read_write> blocks:array<Lattice>;
@group(0) @binding(1) var<storage,read_write> jobs:array<u32>;
@group(0) @binding(2) var<uniform> u:Params;
@group(0) @binding(3) var<storage,read_write> args:array<atomic<u32>>;
@group(0) @binding(4) var<storage,read> links:array<vec4f>;

@compute @workgroup_size(64) fn classify(@builtin(global_invocation_id) id:vec3u){
 let i=id.x;if(i>=u.n){return;}
 var pose=blocks[i].pose;
 pose.x+=1.0/1024.0;pose.y+=1.0;
 pose.z=select(0.0,clamp((pose.y-8.0)*.0025,0.0,.04),i<u.loaded);
 blocks[i].pose=pose;
 if(u.full!=0u||pose.z>0.0||pose.w>0.0){
  let slot=atomicAdd(&args[0],1u);
  jobs[slot]=i;
 }
}

var<workgroup> offsets:array<vec3f,64>;
@compute @workgroup_size(64) fn refine(@builtin(workgroup_id) g:vec3u,@builtin(local_invocation_index) lane:u32){
 let i=jobs[g.x];
 let travel=blocks[i].pose.z;
 let old=blocks[i].cells[lane];
 var d=old.d.xyz+old.v.xyz*(.8/120.0);
 let x=lane%4u;
 var hit=false;
 var soft=old.d.w;var stiff=old.v.w;
 // Four Jacobi projections, then one independent strain measurement.
 for(var k=0u;k<=4u;k++){
  offsets[lane]=d;
  workgroupBarrier();
  var correction=vec3f(0);
  for(var j=0u;j<18u;j++){
   let link=links[lane*18u+j];if(link.w==0.0){break;}
   let other=u32(i32(lane)+i32(dot(link.xyz,vec3f(1,4,16))));
   let rest=link.xyz*.25;
   let edge=rest+(offsets[other]-d);
   let len=length(edge);
   let targetLength=length(rest);
   let error=len-targetLength;
   if(k<4u){
    correction+=link.w*error*edge/max(len,1e-6);
   }else{
    let strain=abs(error)/targetLength;
    if(link.w<.5){soft=max(soft,strain);}else{stiff=max(stiff,strain);}
   }
  }
  workgroupBarrier();
  if(k<4u){
   d+=correction*.09;
   if((i&1u)==0u){
    if(x==0u&&d.x<travel){d.x=travel;hit=true;}
    if(x==3u&&d.x> -travel){d.x= -travel;hit=true;}
   }else if(travel>0.0&&(x==0u||x==3u)){
    // Opposing half-metre sphere punches initially touch the four
    // innermost face samples. Project along the actual surface normal.
    let signX=select(-1.0,1.0,x==0u);
    let rel=vec3f(signX*(sqrt(.21875)-travel),
                  (f32((lane/4u)%4u)-1.5)*.25,(f32(lane/16u)-1.5)*.25)+d;
    let radius=length(rel);
    if(radius<.5){d+=rel*((.5-radius)/max(radius,1e-6));hit=true;}
   }
  }
 }
 blocks[i].cells[lane]=Cell(vec4f(d,soft),vec4f((d-old.d.xyz)*120.0,stiff));
 if(lane==0u){blocks[i].pose.w+=1.0;}
 if(hit&&x==0u){atomicAdd(&blocks[i].left,1u);}
 if(hit&&x==3u){atomicAdd(&blocks[i].right,1u);}
}
`;
async function pipelines(device) {
  const module = device.createShaderModule({ code: shader });
  const errors = (await module.getCompilationInfo()).messages.filter((m) => m.type === "error");
  if (errors.length) throw Error(errors.map((e) => e.message).join(" | "));
  return await Promise.all(
    ["classify", "refine"].map((entryPoint) =>
      device.createComputePipelineAsync({
        layout: "auto",
        compute: { module, entryPoint },
      }),
    ),
  );
}

const words = 8 + 64 * 8;
function engine(device, pipes, n, loaded, reference, summary) {
  const resources = [];
  const buffer = (size, usage) => {
    const b = device.createBuffer({ size, usage });
    resources.push(b);
    return b;
  };
  const destroy = () => resources.forEach((b) => b.destroy());
  try {
    const { STORAGE, COPY_SRC, COPY_DST, MAP_READ, UNIFORM, INDIRECT } = GPUBufferUsage;
    const size = n * words * 4;
    const blocks = buffer(size, STORAGE | COPY_SRC);
    const jobs = buffer(n * 4, STORAGE);
    const params = buffer(16, UNIFORM | COPY_DST);
    device.queue.writeBuffer(params, 0, new Uint32Array([n, loaded, +reference, 0]));
    const staging = buffer(size, MAP_READ | COPY_DST);
    const group = (pipeline, buffers) =>
      device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: buffers.map((buffer, binding) => ({ binding, resource: { buffer } })),
      });
    const steps = [0, 1].map(() => {
      const args = buffer(12, STORAGE | COPY_DST | INDIRECT);
      device.queue.writeBuffer(args, 0, new Uint32Array([0, 1, 1]));
      return { args, bind: group(pipes[0], [blocks, jobs, params, args]) };
    });
    const topology = latticeBonds();
    const links = buffer(topology.byteLength, STORAGE | COPY_DST);
    device.queue.writeBuffer(links, 0, topology);
    const refine = device.createBindGroup({
      layout: pipes[1].getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: blocks } },
        { binding: 1, resource: { buffer: jobs } },
        { binding: 4, resource: { buffer: links } },
      ],
    });
    let ticks = 0;
    return {
      destroy,
      async capture(count, stride, settings, probe) {
        if (count !== 1 || stride !== 2) throw Error("Expected a two-tick frame");
        const encoder = device.createCommandEncoder();
        for (const s of steps) encoder.clearBuffer(s.args, 0, 4);
        const pass = encoder.beginComputePass(probe.pass);
        for (const { args, bind } of steps) {
          pass.setPipeline(pipes[0]);
          pass.setBindGroup(0, bind);
          pass.dispatchWorkgroups(Math.ceil(n / 64));
          pass.setPipeline(pipes[1]);
          pass.setBindGroup(0, refine);
          pass.dispatchWorkgroupsIndirect(args, 0);
        }
        pass.end();
        if (!probe.resident) encoder.copyBufferToBuffer(blocks, 0, staging, 0, size);
        device.queue.submit([encoder.finish()]);
        ticks += 2;
        await probe.submitted();
        if (probe.resident) {
          if (!probe.final) return [];
          const end = device.createCommandEncoder();
          end.copyBufferToBuffer(blocks, 0, staging, 0, size);
          device.queue.submit([end.finish()]);
        }
        await staging.mapAsync(GPUMapMode.READ);
        probe.mapped = performance.now();
        let bytes;
        try {
          bytes = new Uint8Array(staging.getMappedRange().slice(0));
        } finally {
          staging.unmap();
        }
        if (probe.final) probe.bytes = bytes;
        const state = inspectLattice(new Float32Array(bytes.buffer), ticks, n, loaded, reference);
        if (probe.final) Object.assign(summary, state);
        return [state];
      },
    };
  } catch (error) {
    destroy();
    throw error;
  }
}

export function inspectLattice(data, ticks, n, loaded, reference) {
  if (data.length !== n * words || !data.every(Number.isFinite))
    throw Error("Invalid lattice output");
  const counts = new Uint32Array(data.buffer, data.byteOffset, data.length);
  let sphericalContacts = 0,
    contacts = 0,
    solves = 0,
    peakSoftStrain = 0,
    peakStiffStrain = 0,
    maxTransverse = 0,
    maxImbalance = 0;
  for (let i = 0; i < n; i++) {
    const o = i * words,
      hot = i < loaded && ticks > 8;
    const expected = reference ? ticks : hot ? ticks - 8 : 0;
    if (data[o] !== ticks / 1024 || data[o + 1] !== ticks || data[o + 3] !== expected)
      throw Error("Invalid translation or solve count");
    const left = counts[o + 4],
      right = counts[o + 5];
    if (left !== right || hot !== left > 0) throw Error("Invalid opposing contacts");
    const travel = data[o + 2];
    if (Math.abs(travel - (hot ? Math.min(0.04, (ticks - 8) * 0.0025) : 0)) > 1e-6)
      throw Error("Invalid platen travel");
    contacts += left + right;
    if (i % 2) sphericalContacts += left + right;
    solves += expected;
    let soft = 0,
      stiff = 0,
      transverse = 0;
    for (let j = 0; j < 64; j++) {
      const cell = o + 8 + 8 * j;
      const x = data[cell],
        y = data[cell + 1],
        z = data[cell + 2];
      if (i % 2 && (j % 4 === 0 || j % 4 === 3)) {
        const distance = Math.hypot(
          (j % 4 ? -1 : 1) * (Math.sqrt(0.21875) - travel) + x,
          (((j >> 2) % 4) - 1.5) * 0.25 + y,
          ((j >> 4) - 1.5) * 0.25 + z,
        );
        if (distance < 0.5 - 1e-6) throw Error("Spherical punch penetration");
      } else if ((j % 4 === 0 && x < travel) || (j % 4 === 3 && x > -travel)) {
        throw Error("Platen penetration");
      }
      soft = Math.max(soft, data[cell + 3]);
      stiff = Math.max(stiff, data[cell + 7]);
      transverse = Math.max(transverse, Math.abs(y), Math.abs(z));
      for (let k = 0; k < 3; k++) {
        const mirror = o + 8 + 8 * (j ^ (3 << (2 * k)));
        maxImbalance = Math.max(maxImbalance, Math.abs(data[cell + k] + data[mirror + k]));
        if (!hot && (data[cell + k] || data[cell + 4 + k])) throw Error("Unloaded cell moved");
      }
    }
    if (hot ? !(soft > 0 && stiff > 0 && transverse > 0) : soft || stiff)
      throw Error("Invalid lattice response");
    peakSoftStrain = Math.max(peakSoftStrain, soft);
    peakStiffStrain = Math.max(peakStiffStrain, stiff);
    maxTransverse = Math.max(maxTransverse, transverse);
  }
  if (maxImbalance > 1e-5) throw Error("Opposing loads lost mirror symmetry: " + maxImbalance);
  return {
    ticks,
    translation: ticks / 1024,
    contacts,
    sphericalContacts,
    solves,
    peakSoftStrain,
    peakStiffStrain,
    peakStrain: Math.max(peakSoftStrain, peakStiffStrain),
    maxImbalance,
    maxTransverse,
    dispatches: 2 * ticks,
    workgroups: ticks * Math.ceil(n / 64) + solves,
    refinedCellTicks: 64 * solves,
    bondsPerIsland: 360,
    bondProjections: 360 * 4 * solves,
  };
}
export async function benchmarkVoxelLattice({
  cells = 256,
  loadedFraction = 0.25,
  reference = false,
  onProgress,
} = {}) {
  if (
    !Number.isInteger(cells) ||
    cells < 64 ||
    cells > 4096 ||
    cells % 64 !== 0 ||
    !Number.isFinite(loadedFraction) ||
    loadedFraction < 0 ||
    loadedFraction > 1 ||
    typeof reference !== "boolean"
  )
    throw new RangeError(
      "Expected 64–4096 cells in multiples of 64, a load fraction in [0,1] and a boolean reference mode",
    );
  if (onProgress !== undefined && typeof onProgress !== "function")
    throw new TypeError("Expected an onProgress callback");
  const n = cells / 64,
    loaded = Math.round(n * loadedFraction);
  const conn = await requestSceneDevice(true);
  try {
    const pipes = await pipelines(conn.device);
    const work = {};
    let finalState;
    const result = await runBenchmark(
      "lattice",
      conn,
      {
        startPositions: [0],
        recordFinal: (bytes) => {
          finalState = bytes.slice();
        },
        validate: (state) => ({ positions: [state.translation], hits: state.contacts }),
        create: () => engine(conn.device, pipes, n, loaded, reference, work),
      },
      onProgress,
    );
    // Ignore only the execution count when comparing with the full solver.
    const values = new Float32Array(finalState.buffer);
    for (let i = 0; i < n; i++) values[i * words + 3] = 0;
    const digest = await crypto.subtle.digest("SHA-256", finalState);
    const stateSha256 = Array.from(new Uint8Array(digest), (x) =>
      x.toString(16).padStart(2, "0"),
    ).join("");
    return { ...result, cells, islands: n, loadedIslands: loaded, reference, work, stateSha256 };
  } finally {
    conn.device.destroy();
  }
}
