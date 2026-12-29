export const STEP = 1 / 120,
  RADIUS = 0.235,
  ARENA = { x: 3.2, z: 2.6, h: 2.85 },
  FLOOR = 10.5;
const WGSL = /* wgsl */ `
struct Body { pos:vec4f, vel:vec4f, hits:vec4u }
struct Params { n:u32, openTop:u32, kick:u32, seed:u32, dt:f32, gravity:f32, bounce:f32, pad:f32 }
@group(0) @binding(0) var<storage,read> src:array<Body>;
@group(0) @binding(1) var<storage,read_write> dst:array<Body>;
@group(0) @binding(2) var<uniform> u:Params;
fn rand(x:u32)->f32 {var z=x*747796405u+2891336453u; z=((z >> ((z >> 28u)+4u))^z)*277803737u; return f32((z>>22u)^z)/4294967296.0;}
fn response(b:ptr<function,Body>,n:vec3f,depth:f32,isFloor:bool){
  if(depth>0.0){(*b).pos=vec4f((*b).pos.xyz+n*(depth+0.000001),(*b).pos.w);}
  let speed=dot((*b).vel.xyz,n);
  if(speed<0.0){
    var restitution=u.bounce;if(isFloor && speed > -0.23){restitution=0.0;}
    (*b).vel=vec4f((*b).vel.xyz-n*(1.0+restitution)*speed,1.0);
    if(speed < -0.1){if(isFloor){(*b).hits.z+=1u;}else{(*b).hits.y+=1u;}}
  }
}
fn box(b:ptr<function,Body>,lo:vec3f,hi:vec3f){
  let p=(*b).pos.xyz; let r=(*b).pos.w;
  if(any(p+vec3f(r)<lo)||any(p-vec3f(r)>hi)){return;}
  let diff=p-clamp(p,lo,hi);let d2=dot(diff,diff);
  if(d2>r*r){return;}
  if(d2>1e-12){let d=sqrt(d2);response(b,diff/d,r-d,false);return;}
  var axis=vec3f(-1,0,0);var depth=p.x-lo.x;
  if(hi.x-p.x<depth){axis=vec3f(1,0,0);depth=hi.x-p.x;}
  if(p.y-lo.y<depth){axis=vec3f(0,-1,0);depth=p.y-lo.y;}
  if(hi.y-p.y<depth){axis=vec3f(0,1,0);depth=hi.y-p.y;}
  if(p.z-lo.z<depth){axis=vec3f(0,0,-1);depth=p.z-lo.z;}
  if(hi.z-p.z<depth){axis=vec3f(0,0,1);depth=hi.z-p.z;}
  response(b,axis,depth+r,false);
}
fn bounds(b:ptr<function,Body>){
  let r=(*b).pos.w;
  if((*b).pos.y <= r){response(b,vec3f(0,1,0),r-(*b).pos.y,true);}
  if(u.openTop==0u){
    if((*b).pos.x+r>=3.2){response(b,vec3f(-1,0,0),(*b).pos.x+r-3.2,false);}
    if((*b).pos.x-r<=-3.2){response(b,vec3f(1,0,0),-3.2-(*b).pos.x+r,false);}
    if((*b).pos.z+r>=2.6){response(b,vec3f(0,0,-1),(*b).pos.z+r-2.6,false);}
    if((*b).pos.z-r<=-2.6){response(b,vec3f(0,0,1),-2.6-(*b).pos.z+r,false);}
    if((*b).pos.y+r>=2.85){response(b,vec3f(0,-1,0),(*b).pos.y+r-2.85,false);}
  } else {
    box(b,vec3f(-3.42,0,-2.82),vec3f(-3.2,2.85,2.82));
    box(b,vec3f(3.2,0,-2.82),vec3f(3.42,2.85,2.82));
    box(b,vec3f(-3.2,0,-2.82),vec3f(3.2,2.85,-2.6));
    box(b,vec3f(-3.2,0,2.6),vec3f(3.2,2.85,2.82));
    if((*b).pos.x+r>=10.5){response(b,vec3f(-1,0,0),(*b).pos.x+r-10.5,false);}
    if((*b).pos.x-r<=-10.5){response(b,vec3f(1,0,0),-10.5-(*b).pos.x+r,false);}
    if((*b).pos.z+r>=10.5){response(b,vec3f(0,0,-1),(*b).pos.z+r-10.5,false);}
    if((*b).pos.z-r<=-10.5){response(b,vec3f(0,0,1),-10.5-(*b).pos.z+r,false);}
  }
}
@compute @workgroup_size(64) fn integrate(@builtin(global_invocation_id) idx:vec3u){
  let i=idx.x;if(i>=u.n){return;}var b=src[i];
  var v=b.vel.xyz;
  if(u.kick!=0u){let s=i*3u+u.seed;v+=vec3f((rand(s)-.5)*4,2+rand(s+1u)*5,(rand(s+2u)-.5)*4);}
  v.y-=u.gravity*u.dt;
  b.pos=vec4f(b.pos.xyz+v*u.dt,b.pos.w);
  b.vel=vec4f(v,max(0.0,b.vel.w-u.dt*4.6));
  bounds(&b);dst[i]=b;
}
@compute @workgroup_size(64) fn collide(@builtin(global_invocation_id) idx:vec3u){
  let i=idx.x;if(i>=u.n){return;}var b=src[i];
  var dp=vec3f(0);var dv=vec3f(0);var pairCount=0u;
  for(var j=0u;j<u.n;j++){
    if(j==i){continue;}let other=src[j];
    let diff=b.pos.xyz-other.pos.xyz;let rr=b.pos.w+other.pos.w;
    if(any(abs(diff)>vec3f(rr))){continue;}
    let d2=dot(diff,diff);if(d2>rr*rr){continue;}
    let d=sqrt(max(0.0,d2));var n=vec3f(1,0,0);
    if(d>0.000001){n=diff/d;}else if(i<j){n=-n;}
    let depth=rr-d;if(depth>0.0){dp+=n*(depth*.5+0.000001);}
    let speed=dot(b.vel.xyz-other.vel.xyz,n);
    if(speed<0.0){
      dv-=n*(1.0+u.bounce)*speed*.5;
      if(speed < -0.1 && i<j){pairCount+=1u;}
      b.vel.w=1.0;
    }
  }
  b.pos=vec4f(b.pos.xyz+dp,b.pos.w);
  b.vel=vec4f(b.vel.xyz+dv,b.vel.w);
  b.hits.x+=pairCount;bounds(&b);dst[i]=b;
}
@compute @workgroup_size(64) fn finalize(@builtin(global_invocation_id) idx:vec3u){
  let i=idx.x;if(i>=u.n){return;}var b=src[i];
  bounds(&b);
  if(abs(b.pos.x)>3.42+b.pos.w || abs(b.pos.z)>2.82+b.pos.w){ b.hits.w=1u; }
  dst[i]=b;
}
`;
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
export function seededBalls(seed = 47019) {
  const random = rng(seed);
  return Array.from({ length: 200 }, (_, i) => {
    const p = [
      ((i % 10) - 4.5) * 0.6,
      0.3 + Math.floor(i / 50) * 0.64,
      ((Math.floor(i / 10) % 5) - 2) * 0.91,
    ];
    const v = [
      (random() - 0.5) * 6.5,
      0.4 + random() * 5,
      (random() - 0.5) * 5.6,
    ];
    if (i % 11 === 0) v[1] += 4;
    return { id: i, p, v, r: RADIUS, flash: 0, escaped: false };
  });
}
export const makeBall = (id, p, v, r = RADIUS) => ({
  id,
  p,
  v,
  r,
  flash: 0,
  escaped: false,
});
export function audit(balls) {
  let maxOverlap = 0,
    minY = Infinity,
    maxSpeed = 0,
    outside = 0,
    finite = true;
  for (let i = 0; i < balls.length; i++) {
    const a = balls[i];
    finite &&= [...a.p, ...a.v].every(Number.isFinite);
    minY = Math.min(minY, a.p[1] - a.r);
    maxSpeed = Math.max(maxSpeed, Math.hypot(...a.v));
    if (Math.abs(a.p[0]) > 3.42 + a.r || Math.abs(a.p[2]) > 2.82 + a.r)
      outside++;
    for (let j = i + 1; j < balls.length; j++) {
      const b = balls[j],
        rr = a.r + b.r,
        dx = a.p[0] - b.p[0],
        dy = a.p[1] - b.p[1],
        dz = a.p[2] - b.p[2];
      if (Math.abs(dx) > rr || Math.abs(dy) > rr || Math.abs(dz) > rr) continue;
      maxOverlap = Math.max(maxOverlap, rr - Math.hypot(dx, dy, dz));
    }
  }
  return { finite, maxOverlap, minY, maxSpeed, outside };
}
export async function connectGPU(timestamps = false) {
  if (!globalThis.navigator?.gpu)
    throw Error(
      "WebGPU unavailable. Try a current Chrome or Edge on a WebGPU-capable device.",
    );
  const adapter = await navigator.gpu.requestAdapter({
    powerPreference: "high-performance",
  });
  if (!adapter) throw Error("No WebGPU adapter returned.");
  const info = adapter.info;
  const details = {
    vendor: info?.vendor ?? "",
    architecture: info?.architecture ?? "",
    device: info?.device ?? "",
    description: info?.description ?? "",
    isFallbackAdapter:
      info?.isFallbackAdapter ?? adapter.isFallbackAdapter ?? null,
  };
  const device = await adapter.requestDevice(
    timestamps && adapter.features?.has("timestamp-query")
      ? { requiredFeatures: ["timestamp-query"] }
      : undefined,
  );
  try {
    const shader = device.createShaderModule({ code: WGSL });
    const diagnostics = await shader.getCompilationInfo();
    const errors = diagnostics.messages.filter((m) => m.type === "error");
    if (errors.length) throw Error(errors.map((m) => m.message).join(" / "));
    const layout = device.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: GPUShaderStage.COMPUTE,
          buffer: { type: "read-only-storage" },
        },
        {
          binding: 1,
          visibility: GPUShaderStage.COMPUTE,
          buffer: { type: "storage" },
        },
        {
          binding: 2,
          visibility: GPUShaderStage.COMPUTE,
          buffer: { type: "uniform" },
        },
      ],
    });
    const pipelineLayout = device.createPipelineLayout({
      bindGroupLayouts: [layout],
    });
    const pipelines = {};
    for (const entryPoint of ["integrate", "collide", "finalize"])
      pipelines[entryPoint] = await device.createComputePipelineAsync({
        layout: pipelineLayout,
        compute: { module: shader, entryPoint },
      });
    return { device, details, pipelines, layout };
  } catch (error) {
    device.destroy();
    throw error;
  }
}
export class ChamberGPU {
  constructor(connection, balls) {
    this.conn = connection;
    this.count = balls.length;
    this.bytes = balls.length * 48;
    this.ticks = 0;
    this.dispatches = 0;
    this.collisionDispatches = 0;
    this.current = 0;
    const d = connection.device;
    if (!balls.length || balls.length > 200)
      throw Error("Expected 1–200 bodies.");
    this.buffers = [0, 1].map(() =>
      d.createBuffer({
        size: this.bytes,
        usage:
          GPUBufferUsage.STORAGE |
          GPUBufferUsage.COPY_SRC |
          GPUBufferUsage.COPY_DST,
      }),
    );
    this.param = d.createBuffer({
      size: 32,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.staging = d.createBuffer({
      size: this.bytes,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    this.groups = [0, 1].map((i) =>
      d.createBindGroup({
        layout: connection.layout,
        entries: [
          { binding: 0, resource: { buffer: this.buffers[i] } },
          { binding: 1, resource: { buffer: this.buffers[1 - i] } },
          { binding: 2, resource: { buffer: this.param } },
        ],
      }),
    );
    const data = new Float32Array(this.count * 12);
    balls.forEach((b, i) => {
      data.set([...b.p, b.r, ...b.v, b.flash ?? 0], i * 12);
    });
    d.queue.writeBuffer(this.buffers[0], 0, data);
  }
  async run(ticks, options) {
    return (await this.capture(1, ticks, options))[0];
  }
  copyFrame(encoder, offset) {
    encoder.copyBufferToBuffer(this.buffers[this.current], 0, this.staging, offset, this.bytes);
  }
  async capture(
    count,
    ticks,
    {
      open = true,
      gravity = 9.81,
      restitution = 0.94,
      kick = false,
      seed = 1,
      skipCollision = false,
    } = {},
    probe,
  ) {
    if (!Number.isInteger(ticks) || ticks < 1 || ticks > 1200)
      throw Error("Invalid tick count");
    if (kick && ticks !== 1) throw Error("Kick is one integration only");
    if (this.busy) throw Error("Concurrent GPU batch");
    this.busy = true;
    const d = this.conn.device,
      params = new ArrayBuffer(32),
      u = new Uint32Array(params),
      f = new Float32Array(params);
    u.set([this.count, open ? 1 : 0, kick ? 1 : 0, seed >>> 0]);
    f.set([STEP, gravity, restitution, 0], 4);
    d.pushErrorScope("validation");
    let popped = false;
    try {
      d.queue.writeBuffer(this.param, 0, params);
      const frameBytes = this.bytes;
      const size = count * frameBytes;
      if (this.staging.size < size) {
        const replacement = d.createBuffer({ size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
        this.staging.destroy();
        this.staging = replacement;
      }
      const encoder = d.createCommandEncoder();
      const frames = [];
      for (let i = 0; i < count; i++) {
        const pass = encoder.beginComputePass(probe?.pass);
        const dispatch = (name) => {
          pass.setPipeline(this.conn.pipelines[name]);
          pass.setBindGroup(0, this.groups[this.current]);
          pass.dispatchWorkgroups(Math.ceil(this.count / 64));
          this.current = 1 - this.current;
          this.dispatches++;
          if (name === "collide") this.collisionDispatches++;
        };
        for (let t = 0; t < ticks; t++) {
          dispatch("integrate");
          if (!skipCollision) for (let j = 0; j < 4; j++) dispatch("collide");
          dispatch("finalize");
        }
        pass.end();
        const offset = i * frameBytes;
        if (!probe?.resident) this.copyFrame(encoder, offset);
        this.ticks += ticks;
        frames.push({ ticks: this.ticks, dispatches: this.dispatches, collisionDispatches: this.collisionDispatches });
      }
      d.queue.submit([encoder.finish()]);
      if (probe) {
        await probe.submitted();
        if (probe.resident) {
          if (!probe.final) {
            popped = true;
            const error = await d.popErrorScope();
            if (error) throw Error(error.message);
            return [];
          }
          // Snapshot once outside the resident timing window.
          const snapshot = d.createCommandEncoder();
          this.copyFrame(snapshot, 0);
          d.queue.submit([snapshot.finish()]);
        }
      }
      await this.staging.mapAsync(GPUMapMode.READ, 0, size);
      if (probe) probe.mapped = performance.now();
      let copy;
      try {
        copy = this.staging.getMappedRange(0, size).slice(0);
      } finally {
        this.staging.unmap();
      }
      popped = true;
      const error = await d.popErrorScope();
      if (error) throw Error(error.message);
      if (probe?.final) probe.bytes = new Uint8Array(copy);
      return frames.map((stats, index) => {
        const offset = index * frameBytes;
        const fp = new Float32Array(copy, offset, frameBytes / 4),
          up = new Uint32Array(copy, offset, frameBytes / 4);
        let pairHits = 0,
          wallHits = 0,
          floorHits = 0,
          escapes = 0;
        const balls = Array.from({ length: this.count }, (_, i) => {
          const j = i * 12;
          pairHits += up[j + 8];
          wallHits += up[j + 9];
          floorHits += up[j + 10];
          escapes += up[j + 11];
          return {
            id: i,
            p: [fp[j], fp[j + 1], fp[j + 2]],
            r: fp[j + 3],
            v: [fp[j + 4], fp[j + 5], fp[j + 6]],
            flash: fp[j + 7],
            escaped: !!up[j + 11],
          };
        });
        return {
          balls,
          open,
          ...stats,
          pairHits,
          wallHits,
          floorHits,
          escapes,
        };
      });
    } finally {
      this.busy = false;
      if (!popped) await d.popErrorScope();
    }
  }
  destroy() {
    this.buffers.forEach((b) => b.destroy());
    this.param.destroy();
    this.staging.destroy();
  }
}
export async function runProof(
  conn,
  { full = true, onProgress = () => {} } = {},
) {
  const tests = [];
  const tol = 0.00005;
  const assert = (cond, m) => {
    if (!cond) throw Error(m);
  };
  const close = (a, b) => Math.abs(a - b) < tol;
  const contact = async (restitution, skipCollision = false) => {
    const s = new ChamberGPU(conn, [
      makeBall(0, [-0.49, 1, 0], [1, 0.25, 0], 0.5),
      makeBall(1, [0.49, 1, 0], [-1, -0.5, 0], 0.5),
    ]);
    try {
      return await s.run(1, {
        gravity: 0,
        restitution,
        open: false,
        skipCollision,
      });
    } finally {
      s.destroy();
    }
  };
  for (const e of [1, 0.5]) {
    const r = await contact(e);
    const v = r.balls.map((b) => b.v),
      energy =
        0.5 * v.reduce((sum, b) => sum + b.reduce((s, q) => s + q * q, 0), 0);
    // Tangential motion slightly tilts the normal during integration. Independently derive the actual impulse normal after that drift.
    const delta = [-0.98 + 2 * STEP, 0.75 * STEP, 0];
    const length = Math.hypot(...delta);
    const n = delta.map((x) => x / length);
    const speed = 2 * n[0] + 0.75 * n[1],
      dv = n.map((x) => -(1 + e) * speed * 0.5 * x);
    const expected = [
      [1 + dv[0], 0.25 + dv[1], 0],
      [-1 - dv[0], -0.5 - dv[1], 0],
    ];
    assert(
      v.every((b, i) => b.every((x, j) => close(x, expected[i][j]))),
      "Sphere velocity mismatch " + JSON.stringify({ v, expected }),
    );
    assert(
      r.pairHits === 1 && r.collisionDispatches === 4,
      "Sphere dispatch/count mismatch",
    );
    const expectedEnergy =
      0.5 * expected.flat().reduce((sum, x) => sum + x * x, 0);
    assert(close(energy, expectedEnergy), "Energy mismatch");
    tests.push({
      case: "Two-sphere restitution " + e,
      pass: true,
      readback: v,
      expected,
      energy,
      expectedEnergy,
      pairHits: r.pairHits,
      dispatches: r.dispatches,
    });
  }
  const negative = await contact(1, true);
  assert(
    negative.pairHits === 0 &&
      negative.balls[0].v[0] > 0 &&
      negative.collisionDispatches === 0,
    "Skipped-dispatch control did not fail expected collision outcome",
  );
  tests.push({
    case: "Negative control — collision dispatch deliberately omitted",
    pass: true,
    expectedCollisionFailed: true,
    velocity: negative.balls[0].v,
    collisionDispatches: negative.collisionDispatches,
  });
  for (const open of [false, true]) {
    const s = new ChamberGPU(conn, [makeBall(0, [2.3, 2.2, 0], [2.4, 6, 0])]);
    try {
      const start = await s.run(12, { open, gravity: 0, restitution: 1 });
      assert(
        open ? start.balls[0].v[1] > 5.99 : start.balls[0].v[1] < -5.99,
        "Roof velocity incorrect",
      );
      const end = await s.run(88, { open, gravity: 0, restitution: 1 });
      assert(end.escapes === (open ? 1 : 0), "Roof escape mismatch");
      tests.push({
        case: open ? "Open roof escape" : "Closed roof reflection",
        pass: true,
        verticalVelocity: start.balls[0].v[1],
        escapes: end.escapes,
        wallHits: end.wallHits,
      });
    } finally {
      s.destroy();
    }
  }
  // Same closed chamber and initial velocities. Only contact passes differ.
  const controls = [];
  for (const skipCollision of [false, true]) {
    const s = new ChamberGPU(conn, seededBalls());
    try {
      const r = await s.run(120, { open: false, skipCollision });
      const { finite, maxOverlap } = audit(r.balls);
      assert(finite && r.floorHits > 0, "Chamber did not advance");
      controls.push({
        skipCollision,
        maxOverlap,
        pairHits: r.pairHits,
        collisionDispatches: r.collisionDispatches,
      });
    } finally {
      s.destroy();
    }
  }
  const [enabled, disabled] = controls;
  assert(
    enabled.pairHits > 0 &&
      enabled.collisionDispatches === 480 &&
      enabled.maxOverlap < 0.1 &&
      disabled.pairHits === 0 &&
      disabled.collisionDispatches === 0 &&
      disabled.maxOverlap > 0.1,
    "200-ball contact isolation failed " + JSON.stringify(controls),
  );
  tests.push({
    case: "200-ball closed chamber with and without pair resolution",
    pass: true,
    ticks: 120,
    enabled,
    disabled,
  });
  if (full)
    for (const open of [false, true]) {
      const s = new ChamberGPU(conn, seededBalls());
      let out,
        maxOverlap = 0,
        minY = Infinity,
        maxSpeed = 0;
      try {
        for (let i = 0; i < 1200; i += 120) {
          out = await s.run(120, { open });
          const a = audit(out.balls);
          assert(a.finite, "Non-finite GPU body");
          maxOverlap = Math.max(maxOverlap, a.maxOverlap);
          minY = Math.min(minY, a.minY);
          maxSpeed = Math.max(maxSpeed, a.maxSpeed);
          onProgress(
            (open ? "Open" : "Closed") + " " + (i + 120) + "/1200 ticks",
          );
        }
        assert(
          out.pairHits > 100 && out.wallHits > 100 && out.floorHits > 100,
          "Insufficient collisions",
        );
        assert(
          open ? out.escapes > 0 : out.escapes === 0,
          "Escape expectation failed",
        );
        assert(
          minY > -0.00002 && maxOverlap < 0.1 && maxSpeed < 60,
          "Sampled physical bounds failed " +
            JSON.stringify({ maxOverlap, minY, maxSpeed }),
        );
        tests.push({
          case: (open ? "Open" : "Closed") + " 200-ball, 10 simulated seconds",
          pass: true,
          ticks: out.ticks,
          pairHits: out.pairHits,
          wallHits: out.wallHits,
          floorHits: out.floorHits,
          escapes: out.escapes,
          dispatches: out.dispatches,
          collisionDispatches: out.collisionDispatches,
          maxSampledOverlap: maxOverlap,
          minSampledFloorClearance: minY,
          maxSampledSpeed: maxSpeed,
          final: audit(out.balls),
        });
      } finally {
        s.destroy();
      }
    }
  return { adapter: conn.details, tolerance: tol, tests, pass: true };
}
