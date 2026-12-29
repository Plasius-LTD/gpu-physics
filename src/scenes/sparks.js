// One-way consumer of verified AB contact data. No state returned to the solver.
import { connectGPU } from "./chamber.js";
import { BARRIER } from "./crash.js";
const wall = BARRIER.lo[0];
const vector = (v) =>
  Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
export function sparkEvents(record) {
  const out = [];
  const admit = (e) => {
    if (
      Number.isInteger(e.frame) &&
      e.frame > 0 &&
      e.frame < record.frames.length &&
      vector(e.position) &&
      vector(e.normal) &&
      Math.abs(Math.hypot(...e.normal) - 1) < 1e-5 &&
      Number.isFinite(e.impulse) &&
      e.impulse > 0
    )
      out.push(e);
  };
  for (const p of record.audit.world.pairs)
    if (p.first.depth > 0 && p.first.rate < 0)
      admit({
        ...p.first,
        frame: Math.ceil(p.step / 32),
        body: p.a,
        other: p.b,
      });
  for (const e of record.platen ?? []) admit(e);
  return out.sort((a, b) => a.frame - b.frame || b.impulse - a.impulse);
}
// Limit simultaneous emitters by descending impulse. Ring ownership is unique
// within a frame, even when a burst crosses slot zero.
export function sparkBatch(
  events,
  n,
  start,
  frame,
  stress = false,
  disabled = false,
) {
  const data = new Float32Array(8 + 16 * 8);
  let count = 0,
    i = 0;
  for (const e of events) {
    if (count === n || i === 16) break;
    count += Math.min(
      n - count,
      stress ? n : Math.ceil(420 * Math.sqrt(e.impulse)),
    );
    data.set(
      [
        ...e.position,
        count,
        ...e.normal,
        Math.min(13, 2 + Math.sqrt(e.impulse) * 1.8),
      ],
      8 + i++ * 8,
    );
  }
  data.set([start, n, count, frame, i, +stress, +disabled, wall]);
  return { data, count, next: (start + count) % n };
}
// Particle storage and hash_u32 adapted from @plasius/gpu-particles 0.1.22
// sparks/prelude.wgsl. Two vec4s, with remaining and initial life in W.
const common = `
struct Particle {pos:vec4f,vel:vec4f}
fn hash_u32(x:u32)->u32 {
 var v=x;
 v=(v^(v>>16u))*0x7feb352du;
 v=(v^(v>>15u))*0x846ca68bu;
 return v^(v>>16u);
}
fn rand01(x:u32)->f32{return f32(hash_u32(x)&0xffffffu)/16777216.;}
`;
const code =
  common +
  `
struct Event {point:vec4f,axis:vec4f}
struct Params {ring:vec4f,flags:vec4f,burst:array<Event,16>}
@group(0) @binding(0) var<storage,read_write> sparks:array<Particle>;
@group(0) @binding(1) var<uniform> u:Params;
@group(0) @binding(2) var<storage,read_write> stats:array<atomic<u32>,8>;
fn spawn(i:u32,b:Event)->Particle{
 let seed=hash_u32(i+u32(u.ring.w)*100003u);
 let a=6.2831853*rand01(seed);
 let h=rand01(seed^7u)*1.9-.9;
 let d=sqrt(max(0.,1.-h*h));
 let dir=normalize(vec3f(d*cos(a),h+.38,d*sin(a))+.48*b.axis.xyz);
 let life=select(.44,5.,u.flags.y>0.)+rand01(seed^19u)*1.12;
 return Particle(vec4f(b.point.xyz,life),vec4f(dir*b.axis.w*(.25+.75*rand01(seed^11u)),life));
}
@compute @workgroup_size(128)
fn step(@builtin(global_invocation_id) id:vec3u){
 let i=id.x;let n=u32(u.ring.y);
 if(i>=n){return;}
 var s=sparks[i];let j=(i+n-u32(u.ring.x))%n;
 if(j<u32(u.ring.z)){
  for(var k=0u;k<u32(u.flags.x);k++){
   let b=u.burst[k];if(f32(j)<b.point.w){s=spawn(i,b);break;}
  }
 }
 if(s.pos.w<=0.){return;}
 var p=s.pos.xyz;var v=s.vel.xyz;
 let dt=1./120.;
 for(var k=0;k<2;k++){
  v.y-=9.81*dt;v*=1.-.36*dt;p+=v*dt;
  if(u.flags.z==0.){
   if(p.y<0. && v.y<0.){
    p.y=-p.y*.52;v*=vec3f(.84,-.52,.84);
    if(v.y<.07){p.y=0.;v.y=0.;}
   }
   if(p.x>u.flags.w && v.x>0.){
    p.x=u.flags.w-(p.x-u.flags.w)*.67;v*=vec3f(-.67,.91,.91);
   }
  }
 }
 sparks[i]=Particle(vec4f(p,max(0.,s.pos.w-2.*dt)),vec4f(v,s.vel.w));
}
// Separate diagnostic dispatch. Never copy the full particle array to JS.
@compute @workgroup_size(128)
fn audit(@builtin(global_invocation_id) id:vec3u){
 let i=id.x;if(i>=arrayLength(&sparks)){return;}
 let s=sparks[i];
 if(!all(abs(s.pos)<vec4f(128))||!all(abs(s.vel)<vec4f(128))||s.pos.y<0.||s.pos.x>3.50001){atomicAdd(&stats[1],1u);}
 if(s.pos.w>0.){
  atomicAdd(&stats[0],1u);
  atomicXor(&stats[2],hash_u32(i^bitcast<u32>(s.pos.x)^hash_u32(bitcast<u32>(s.pos.y))^bitcast<u32>(s.pos.z)));
  if(s.pos.w<s.vel.w){atomicAdd(&stats[3],1u);}
  if(length(s.vel.xyz)>.001){atomicAdd(&stats[4],1u);}
 }
}
`;
const paint =
  common +
  `
@group(0) @binding(0) var<storage,read> pool:array<Particle>;
struct Pixel {@builtin(position) xy:vec4f,@location(0) uv:vec2f,@location(1) heat:f32}
fn project(v:vec3f)->vec2f{return vec2f(v.x+.69*v.z,v.y-.38*v.z);}
@vertex fn streak(@builtin(vertex_index) j:u32,@builtin(instance_index) i:u32)->Pixel{
 let s=pool[i];if(s.pos.w<=0.){return Pixel(vec4f(2,2,0,1),vec2f(0),0.);}
 let uv=array<vec2f,6>(vec2f(-1,-1),vec2f(1,-1),vec2f(-1,1),vec2f(-1,1),vec2f(1,-1),vec2f(1,1))[j];
 let vel=project(s.vel.xyz);let axis=vel/max(.001,length(vel));
 let radius=.011+.025*rand01(i);
 let q=project(s.pos.xyz)+vec2f(-axis.y,axis.x)*radius*uv.y+axis*radius*uv.x+vel*.009*(uv.x-1.);
 return Pixel(vec4f((q-vec2f(2,-.8))/vec2f(14,7.875),0,1),uv,s.pos.w/s.vel.w);
}
@fragment fn glow(p:Pixel)->@location(0) vec4f{
 let r=length(vec2f((p.uv.x-.35)*.75,p.uv.y));
 let hot=smoothstep(.12,.95,p.heat);
 let light=(exp(-r*r*10.)+.16*max(0.,1.-r))*(.5+.5*p.uv.x)*smoothstep(0.,.38,p.heat);
 return vec4f(light*vec3f(1.,.085+hot*.61,.012+hot*hot*.30),light);
}`;
async function engine(device, n, canvas, offline = false) {
  const buf = (size, usage) => device.createBuffer({ size, usage });
  const U = GPUBufferUsage;
  const pool = buf(n * 32, U.STORAGE | U.COPY_SRC | U.COPY_DST),
    params = buf(544, U.UNIFORM | U.COPY_DST),
    stats = buf(32, U.STORAGE | U.COPY_SRC | U.COPY_DST);
  const module = device.createShaderModule({ code });
  const diagnostics = (await module.getCompilationInfo()).messages.filter(
    (m) => m.type === "error",
  );
  if (diagnostics.length)
    throw Error(diagnostics.map((m) => m.lineNum + " " + m.message).join("\n"));
  const pipeline = async (entryPoint, bindings) => {
    const pipe = await device.createComputePipelineAsync({
      layout: "auto",
      compute: { module, entryPoint },
    });
    const bind = device.createBindGroup({
      layout: pipe.getBindGroupLayout(0),
      entries: bindings.map((binding) => ({
        binding,
        resource: { buffer: [pool, params, stats][binding] },
      })),
    });
    return (pass) => {
      pass.setPipeline(pipe);
      pass.setBindGroup(0, bind);
      pass.dispatchWorkgroups(Math.ceil(n / 128));
      pass.end();
    };
  };
  const update = await pipeline("step", [0, 1]),
    audit = await pipeline("audit", [0, 2]);
  let context, render, image, pixels, present;
  if (canvas) {
    // Headless software adapters may lack swapchain sharing. Only copy
    // finished pixels for that diagnostic display, never particle records.
    const format = offline
      ? "rgba8unorm"
      : navigator.gpu.getPreferredCanvasFormat();
    if (offline) {
      const { width, height } = canvas,
        stride = Math.ceil(width / 64) * 256;
      const target = canvas.getContext("2d");
      image = device.createTexture({
        size: [width, height],
        format,
        usage: GPUTextureUsage.COPY_SRC | GPUTextureUsage.RENDER_ATTACHMENT,
      });
      pixels = buf(stride * height, U.COPY_DST | U.MAP_READ);
      present = async () => {
        await pixels.mapAsync(GPUMapMode.READ);
        const raw = new Uint8Array(pixels.getMappedRange()),
          out = target.createImageData(width, height);
        for (let j = 0; j < height; j++)
          out.data.set(
            raw.subarray(j * stride, j * stride + width * 4),
            j * width * 4,
          );
        pixels.unmap();
        target.putImageData(out, 0, 0);
      };
    } else {
      context = canvas.getContext("webgpu");
      context.configure({ device, format, alphaMode: "opaque" });
    }
    const shader = device.createShaderModule({ code: paint });
    const add = { srcFactor: "one", dstFactor: "one", operation: "add" };
    const pipe = await device.createRenderPipelineAsync({
      layout: "auto",
      vertex: { module: shader, entryPoint: "streak" },
      fragment: {
        module: shader,
        entryPoint: "glow",
        targets: [{ format, blend: { color: add, alpha: add } }],
      },
    });
    const bind = device.createBindGroup({
      layout: pipe.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer: pool } }],
    });
    render = (enc, renderTiming) => {
      const pass = enc.beginRenderPass({
        ...renderTiming,
        colorAttachments: [
          {
            view: (image ?? context.getCurrentTexture()).createView(),
            clearValue: [0, 0, 0, 1],
            loadOp: "clear",
            storeOp: "store",
          },
        ],
      });
      pass.setPipeline(pipe);
      pass.setBindGroup(0, bind);
      pass.draw(6, n);
      pass.end();
      if (image)
        enc.copyTextureToBuffer(
          { texture: image },
          { buffer: pixels, bytesPerRow: Math.ceil(image.width / 64) * 256 },
          [image.width, image.height],
        );
    };
  }
  let start = 0;
  const queue = device.queue;
  return {
    pool,
    present,
    reset() {
      const enc = device.createCommandEncoder();
      enc.clearBuffer(pool);
      queue.submit([enc.finish()]);
      start = 0;
    },
    step(
      events,
      frame,
      stress = false,
      disabled = false,
      timing = {},
      draw = true,
      renderTiming = {},
    ) {
      const b = sparkBatch(events, n, start, frame, stress, disabled);
      start = b.next;
      queue.writeBuffer(params, 0, b.data);
      const enc = device.createCommandEncoder();
      update(enc.beginComputePass(timing));
      if (draw) render?.(enc, renderTiming);
      queue.submit([enc.finish()]);
      return b.count;
    },
    async inspect() {
      const enc = device.createCommandEncoder();
      enc.clearBuffer(stats);
      audit(enc.beginComputePass());
      const read = buf(96, U.COPY_DST | U.MAP_READ);
      enc.copyBufferToBuffer(stats, 0, read, 0, 32);
      enc.copyBufferToBuffer(pool, 0, read, 32, Math.min(64, n * 32));
      queue.submit([enc.finish()]);
      await read.mapAsync(GPUMapMode.READ);
      const raw = read.getMappedRange();
      const [live, invalid, hash, aged, moving] = new Uint32Array(raw);
      const sample = Array.from(new Float32Array(raw, 32));
      read.destroy();
      return { live, invalid, hash, aged, moving, sample };
    },
    close() {
      context?.unconfigure();
      pixels?.destroy();
      image?.destroy();
      for (const b of [pool, params, stats]) b.destroy();
    },
  };
}
const requireSpark = (ok, msg) => {
  if (!ok) throw Error("Spark proof failed · " + msg);
};
function sourceEvents(record) {
  requireSpark(
    record?.mode === "shared-world" &&
      record.frames.length === 241 &&
      record.stateSha256 === record.audit.stateSha256,
    "expected verified AB recording",
  );
  const events = sparkEvents(record);
  requireSpark(events.length > 0, "empty contact stream");
  return events;
}
export async function openImpactSparks(
  record,
  { capacity = 100000, canvas, stress = false } = {},
) {
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 100000)
    throw RangeError("Expected 1–100000 sparks");
  const events = sourceEvents(record);
  const { device, details } = await connectGPU();
  try {
    const sim = await engine(
      device,
      capacity,
      canvas,
      details.isFallbackAdapter === true,
    );
    let frame = 0;
    return {
      adapter: details,
      events,
      capacity,
      async next() {
        if (frame === 240) throw RangeError("Recording ended");
        frame++;
        const bursts = events.filter((e) => e.frame === frame);
        const births = sim.step(
          stress && frame !== events[0].frame ? [] : bursts,
          frame,
          stress,
        );
        await device.queue.onSubmittedWorkDone();
        await sim.present?.();
        return { frame, births, contacts: bursts.length };
      },
      reset() {
        sim.reset();
        frame = 0;
      },
      inspect: sim.inspect,
      close() {
        sim.close();
        device.destroy();
      },
    };
  } catch (e) {
    device.destroy();
    throw e;
  }
}
export async function verifyImpactSparks(record) {
  const events = sourceEvents(record);
  const { device, details } = await connectGPU();
  try {
    const sim = await engine(device, 100000);
    sim.step([], 1);
    requireSpark((await sim.inspect()).live === 0, "spontaneous emission");
    const probes = new Float32Array([
      0,
      0.001,
      0,
      2,
      1,
      -3,
      0,
      2,
      wall - 0.001,
      1,
      0,
      2,
      3,
      0,
      1,
      2,
    ]);
    const probe = async (disabled) => {
      device.queue.writeBuffer(sim.pool, 0, probes);
      sim.step([], 2, false, disabled);
      return sim.inspect();
    };
    const off = await probe(true),
      on = await probe(false);
    const d = 1 - 0.36 / 120,
      g = 9.81 / 120;
    const expected = [
      0.84 * d * d,
      ((3 + g) * d * 0.52 - g) * d,
      -3 * 0.67 * d * d,
      0.91 * d * d,
    ];
    const measured = [4, 5, 12, 14].map((k) => on.sample[k]);
    requireSpark(
      off.invalid === 2 && off.sample[5] < 0 && off.sample[12] > 0,
      "disabled collision",
    );
    requireSpark(
      !on.invalid && expected.every((v, i) => Math.abs(v - measured[i]) < 1e-5),
      "floor and platen restitution",
    );
    const hit = [events[0]];
    const burst = async () => {
      sim.reset();
      sim.step(hit, 1, true);
      return sim.inspect();
    };
    const initial = await burst(),
      repeat = await burst();
    requireSpark(
      initial.hash === repeat.hash &&
        repeat.moving === 100000 &&
        repeat.live === 100000 &&
        !repeat.invalid,
      "deterministic saturation",
    );
    sim.step([], 2);
    const moved = await sim.inspect();
    requireSpark(
      moved.hash !== repeat.hash &&
        moved.aged === 100000 &&
        moved.live === 100000 &&
        !moved.invalid,
      "live updates",
    );
    sim.close();
    const small = await engine(device, 64);
    small.step(hit, 1);
    const born = await small.inspect();
    for (let i = 2; i <= 100; i++) small.step([], i);
    const expired = await small.inspect();
    small.step(hit, 101);
    const recycled = await small.inspect();
    requireSpark(
      born.live === 64 &&
        expired.live === 0 &&
        recycled.live === 64 &&
        born.hash !== recycled.hash &&
        !recycled.invalid,
      "pool recycle",
    );
    small.close();
    return {
      adapter: details,
      expected,
      measured,
      disabledInvalid: off.invalid,
      initial,
      repeat,
      moved,
      recycled: recycled.live,
      expired: expired.live,
      events: events.length,
    };
  } finally {
    device.destroy();
  }
}
import { resolveTimestamps } from "./benchmark.js";
export async function benchmarkImpactSparks(
  record,
  { capacity = 100000, canvas } = {},
) {
  if (![0, 1000, 10000, 100000].includes(capacity))
    throw RangeError("Expected spark benchmark tier");
  const events = sourceEvents(record);
  const { device, details } = await connectGPU(true);
  const physical =
    details.isFallbackAdapter === false &&
    !/software|swiftshader|llvmpipe/i.test(Object.values(details).join(" "));
  const timestampQuery = physical && device.features.has("timestamp-query");
  try {
    const sim = capacity
      ? await engine(
          device,
          capacity,
          canvas,
          details.isFallbackAdapter === true,
        )
      : null;
    const query = () =>
      timestampQuery
        ? device.createQuerySet({ type: "timestamp", count: 480 })
        : null;
    const compute = query(),
      render = canvas && capacity ? query() : null;
    const marks = (querySet, i) =>
      querySet && i >= 0
        ? {
            timestampWrites: {
              querySet,
              beginningOfPassWriteIndex: i * 2,
              endOfPassWriteIndex: i * 2 + 1,
            },
          }
        : {};
    const samples = [],
      draw = [];
    // Stress only. A single admitted strike seeds the pool, long enough to
    // keep every slot alive for ten warmups plus the four measured seconds.
    for (let i = -10; i < 240; i++) {
      const start = performance.now();
      if (sim)
        sim.step(
          i === -10 ? [events[0]] : [],
          i + 11,
          true,
          false,
          marks(compute, i),
          true,
          marks(render, i),
        );
      else {
        const enc = device.createCommandEncoder();
        enc.beginComputePass(marks(compute, i)).end();
        device.queue.submit([enc.finish()]);
      }
      await device.queue.onSubmittedWorkDone();
      if (i >= 0) {
        samples.push({ wallMs: performance.now() - start });
        draw.push({});
      }
    }
    if (compute) await resolveTimestamps(device, compute, samples);
    if (render) await resolveTimestamps(device, render, draw);
    const final = sim ? await sim.inspect() : null;
    if (sim)
      requireSpark(
        final.live === capacity && final.aged === capacity && !final.invalid,
        "stress occupancy",
      );
    const summary = (a) => {
      if (a.some((x) => !Number.isFinite(x))) return null;
      const v = [...a].sort((a, b) => a - b);
      return { median: (v[119] + v[120]) / 2, p95: v[227], max: v[239] };
    };
    const groups = Math.ceil(capacity / 128);
    return {
      adapter: details,
      physical,
      timestampQuery,
      capacity,
      rendered: !!canvas && !!capacity,
      groups,
      lanes: groups * 128,
      dispatches: +!!capacity,
      ticksPerFrame: 2,
      frames: 240,
      warmup: 10,
      final,
      wall: physical ? summary(samples.map((s) => s.wallMs)) : null,
      gpu: compute ? summary(samples.map((s) => s.gpuMs)) : null,
      renderGpu: render ? summary(draw.map((s) => s.gpuMs)) : null,
      samples: physical
        ? samples.map((s, i) => ({ ...s, drawMs: draw[i].gpuMs }))
        : [],
    };
  } finally {
    device.destroy();
  }
}
