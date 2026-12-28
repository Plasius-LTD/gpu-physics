// Independent straight bars in disjoint tracks. Each translates along Y.
// Opposing frictionless platens act only along the bar's local X axis.
// There is no torque in this fixture. It does not approximate a rotating car.
import { requestSceneDevice } from "./crash-gpu.js";
import { runBenchmark } from "./benchmark.js";

const shader = /* wgsl */ `
struct Bar {
 pose:vec4f, // common translation, tick, platen travel, cumulative solves
 stats:vec4f, // peak strain, current strain, left and right contact counts
 nodes:array<vec2f,16> // local displacement and velocity
}
struct Params {n:u32,loaded:u32,full:u32,pad:u32}
@group(0) @binding(0) var<storage,read_write> bars:array<Bar>;
@group(0) @binding(1) var<storage,read_write> jobs:array<u32>;
@group(0) @binding(2) var<uniform> u:Params;
@group(0) @binding(3) var<storage,read_write> args:array<atomic<u32>>;

@compute @workgroup_size(64) fn classify(@builtin(global_invocation_id) id:vec3u){
 let i=id.x;if(i>=u.n){return;}
 var p=bars[i].pose;
 p.x+=1.0/1024.0;p.y+=1.0;
 // Both bounds approach by 5 mm per tick after eight translation ticks.
 let travel=select(0.0,clamp((p.y-8.0)*.005,0.0,.08),i<u.loaded);
 p.z=travel;bars[i].pose=p;
 // A positive local load is sufficient even if the resultant is zero.
 // Never contract an island again once it has begun deforming.
 if(u.full!=0u||travel>0.0||p.w>0.0){
  let slot=atomicAdd(&args[0],1u);
  jobs[slot]=i;
 }
}
var<workgroup> x:array<f32,16>;
var<workgroup> strain:array<f32,16>;
@compute @workgroup_size(16) fn refine(@builtin(workgroup_id) g:vec3u,@builtin(local_invocation_index) lane:u32){
 let i=jobs[g.x];let travel=bars[i].pose.z;
 let previous=bars[i].nodes[lane];
 var d=previous.x+previous.y*(.80/120.0);
 var hit=false;
 // Jacobi iterations. Stage all reads before replacing any lane's value.
 for(var k=0u;k<16u;k++){
  x[lane]=d;
  workgroupBarrier();
  var correction=0.0;
  if(lane>0u){correction+=x[lane-1u]-d;}
  if(lane<15u){correction+=x[lane+1u]-d;}
  d+=.45*correction;
  if(lane==0u && d<travel){d=travel;hit=true;}
  if(lane==15u && d> -travel){d= -travel;hit=true;}
  workgroupBarrier();
 }
 x[lane]=d;
 workgroupBarrier();
 var local=0.0;
 if(lane<15u){local=abs(x[lane+1u]-d)/.25;}
 strain[lane]=local;
 workgroupBarrier();
 for(var step=8u;step>0u;step>>=1u){
  if(lane<step){strain[lane]=max(strain[lane],strain[lane+step]);}
  workgroupBarrier();
 }
 bars[i].nodes[lane]=vec2f(d,(d-previous.x)*120.0);
 if(lane==0u){
  bars[i].pose.w+=1.0;
  bars[i].stats.x=max(bars[i].stats.x,strain[0]);
  bars[i].stats.y=strain[0];
  if(hit){bars[i].stats.z+=1.0;}
 }
 if(lane==15u && hit){bars[i].stats.w+=1.0;}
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

const words = 40;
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
    const bars = buffer(size, STORAGE | COPY_SRC);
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
      return { args, bind: group(pipes[0], [bars, jobs, params, args]) };
    });
    const refine = group(pipes[1], [bars, jobs]);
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
        if (!probe.resident) encoder.copyBufferToBuffer(bars, 0, staging, 0, size);
        device.queue.submit([encoder.finish()]);
        ticks += 2;
        await probe.submitted();
        if (probe.resident) {
          if (!probe.final) return [];
          const end = device.createCommandEncoder();
          end.copyBufferToBuffer(bars, 0, staging, 0, size);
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
        const state = inspectBars(new Float32Array(bytes.buffer), ticks, n, loaded, reference);
        if (probe.final) Object.assign(summary, state);
        return [state];
      },
    };
  } catch (error) {
    destroy();
    throw error;
  }
}

export function inspectBars(data, ticks, n, loaded, reference) {
  let contacts = 0,
    solves = 0,
    peakStrain = 0,
    maxImbalance = 0;
  if (data.length !== n * words || !data.every(Number.isFinite))
    throw Error("Invalid island output");
  for (let i = 0; i < n; i++) {
    const o = i * words;
    const hot = i < loaded && ticks > 8;
    const expected = reference ? ticks : hot ? ticks - 8 : 0;
    if (data[o] !== ticks / 1024 || data[o + 1] !== ticks || data[o + 3] !== expected)
      throw Error("Invalid rigid translation or indirect count");
    const left = data[o + 6],
      right = data[o + 7];
    if (hot && (!left || !right || data[o + 4] <= 0)) throw Error("Missed opposing contact");
    if (!hot && (left || right || data[o + 4])) throw Error("Spurious deformation");
    for (let j = 0; j < 16; j++) {
      const x = data[o + 8 + 2 * j];
      if (!hot && (x !== 0 || data[o + 9 + 2 * j] !== 0)) throw Error("Unloaded bar changed");
      maxImbalance = Math.max(maxImbalance, Math.abs(x + data[o + 8 + 2 * (15 - j)]));
    }
    if (hot && (data[o + 8] < data[o + 2] || data[o + 38] > -data[o + 2]))
      throw Error("Platen penetration");
    contacts += left + right;
    solves += data[o + 3];
    peakStrain = Math.max(peakStrain, data[o + 4]);
  }
  if (maxImbalance > 1e-6) throw Error("Opposing loads moved the centre");
  return {
    ticks,
    translation: ticks / 1024,
    contacts,
    peakStrain,
    maxImbalance,
    solves,
    dispatches: 2 * ticks,
    workgroups: ticks * Math.ceil(n / 64) + solves,
    refinedCellTicks: 16 * solves,
    bondProjections: 15 * 16 * solves,
  };
}

export async function benchmarkVoxelIslands({
  cells = 256,
  loadedFraction = 0.25,
  reference = false,
  onProgress,
} = {}) {
  if (
    !Number.isInteger(cells) ||
    cells < 64 ||
    cells > 4096 ||
    cells % 16 !== 0 ||
    !Number.isFinite(loadedFraction) ||
    loadedFraction < 0 ||
    loadedFraction > 1 ||
    typeof reference !== "boolean"
  )
    throw new RangeError(
      "Expected 64–4096 cells in multiples of 16, a load fraction in [0,1] and a boolean reference mode",
    );
  if (onProgress !== undefined && typeof onProgress !== "function")
    throw new TypeError("Expected an onProgress callback");
  const n = cells / 16,
    loaded = Math.round(n * loadedFraction);
  const conn = await requestSceneDevice(true);
  try {
    const pipes = await pipelines(conn.device);
    const work = {};
    let finalState;
    const result = await runBenchmark(
      "islands",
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
