// Opt-in C5 structural impact fixture. Positions are displacements from a
// translating rest frame. Every nonzero local motion stays refined.
import { makeScene, BARRIER } from "./crash.js";
import { requestSceneDevice } from "./crash-gpu.js";
import { runBenchmark } from "./benchmark.js";

const stride = 32,
  subdivisions = 16,
  speed = 10;
export function impactMesh() {
  const s = makeScene(speed);
  const cells = [],
    tiles = [],
    groups = new Map(),
    ids = new Map();
  for (const [id, b] of s.particles.entries()) {
    if (!b.shape || (b.group !== 1 && b.group !== 3)) continue;
    // Spatial 0.8 m tiles. Keep a detachable panel in its own group.
    const key =
      b.group === 3
        ? "p" + b.panel
        : b.p.map((x) => Math.floor(x / 0.8)).join(",");
    if (!groups.has(key)) {
      groups.set(key, tiles.length);
      tiles.push({ ids: [], neighbors: [], front: -Infinity });
    }
    const tile = groups.get(key);
    tiles[tile].ids.push(cells.length);
    tiles[tile].front = Math.max(tiles[tile].front, b.p[0] + b.r);
    ids.set(id, cells.length);
    cells.push({ ...b, id, tile });
  }
  const links = cells.map(() => []);
  let edges = 0;
  for (const { a, b, k, kind, limit } of s.bonds) {
    if (!ids.has(a) || !ids.has(b)) continue;
    edges++;
    for (const [i, j] of [
      [ids.get(a), ids.get(b)],
      [ids.get(b), ids.get(a)],
    ]) {
      links[i].push({ other: j, k, kind, limit });
      const adjacent = tiles[cells[i].tile].neighbors;
      if (cells[i].tile !== cells[j].tile && !adjacent.includes(cells[j].tile))
        adjacent.push(cells[j].tile);
    }
  }
  const grid = new Float32Array(tiles.length * 64);
  tiles.forEach((t, i) => {
    if (t.ids.length > 16 || t.neighbors.length > 44)
      throw Error("Impact tile overflow");
    grid.set(
      [t.ids.length, t.neighbors.length, t.front, t.ids[0], ...t.ids],
      i * 64,
    );
    grid.set(
      t.neighbors.map((j) => tiles[j].ids[0]),
      i * 64 + 20,
    );
  });
  const nodes = new Float32Array(cells.length * 4),
    bonds = new Float32Array(cells.length * 18 * 8);
  cells.forEach((b, i) => {
    if (links[i].length > 18) throw Error("Impact degree overflow");
    nodes.set([b.p[0] + b.r, b.m, links[i].length, b.group], i * 4);
    links[i].forEach(({ other, k, kind, limit }, j) => {
      const delta = b.p.map((x, y) => cells[other].p[y] - x);
      bonds.set([...delta, other, kind, k, limit, 0], (i * 18 + j) * 8);
    });
  });
  return {
    cells,
    tiles,
    links,
    edges,
    grid,
    nodes,
    bonds,
    wall: BARRIER.lo[0],
  };
}

const shader = /* wgsl */ `
struct State {
 d:vec4f, v:vec4f, stats:vec4f,
 history:array<f32,18>, padding:vec2f,
}
struct Link {axis:vec4f, data:vec4f}
struct Params {cells:u32,tiles:u32,loaded:u32,full:u32,wall:f32,speed:f32,dt:f32,pad:f32}
@group(0) @binding(0) var<storage,read> src:array<State>;
@group(0) @binding(1) var<storage,read_write> dst:array<State>;
@group(0) @binding(2) var<storage,read> nodes:array<vec4f>;
@group(0) @binding(3) var<storage,read> bonds:array<Link>;
@group(0) @binding(4) var<storage,read> grid:array<f32>;
@group(0) @binding(5) var<uniform> u:Params;

// One independent group per tile. A neighbor's previous substep can
// affect this one through one link. Never contract a disturbed component.
@compute @workgroup_size(16) fn advance(@builtin(workgroup_id) g:vec3u,@builtin(local_invocation_index) lane:u32) {
 let copy=g.x/u.tiles;let base=copy*u.cells;let row=(g.x%u.tiles)*64u;
 if(lane>=u32(grid[row])){return;}
 let i=u32(grid[row+4u+lane]);let id=base+i;let leader=base+u32(grid[row+3u]);
 let step=src[leader].d.w+1.0;
 let shift=u.speed*(step*u.dt);
 let loaded=copy<u.loaded;
 var wake=u.full!=0u || src[leader].v.w>0.0 ||
          (loaded && grid[row+2u]+shift>=u.wall-.00001);
 if(!wake){
  for(var j=0u;j<u32(grid[row+1u]);j++){
   let other=base+u32(grid[row+20u+j]);
   if(src[other].v.w>0.0){wake=true;break;}
  }
 }
 if(!wake){
  // Both buffers start at rest. This branch is unreachable after activation.
  if(lane==0u){dst[id].d.w=step;}
  return;
 }
 let cell=nodes[i];let d=src[id].d.xyz;let v=src[id].v.xyz;
 var stats=src[id].stats;
 var force=vec3f(0);
 for(var j=0u;j<u32(cell.z);j++){
  let link=bonds[i*18u+j];let other=base+u32(link.axis.w);
  let kind=u32(link.data.x);
  var history=src[id].history[j];
  if(history<0.0){dst[id].history[j]=history;continue;}
  // Reciprocal directed records see the same frozen geometry. Only the
  // owning endpoint writes history, including on cross-tile links.
  let edge=link.axis.xyz+(src[other].d.xyz-d);
  let len=length(edge);let axis=edge/max(len,.000001);
  let rest=length(link.axis.xyz);
  var natural=select(rest,history,history>0.0&&kind==2u);
  let rate=dot(src[other].v.xyz-v,axis);
  let strain=(len-natural)/natural;
  stats.z=max(stats.z,abs(strain));
  if(kind==2u && strain < -link.data.z){
   natural=max(.42*rest,mix(natural,len,.65));
   history=natural;
  }
  if(kind==1u||kind==3u){
   let load=abs(strain)+.25*abs(rate)*u.dt/rest;
   let ratio=load/max(.001,link.data.z);
   history+=max(0.0,ratio-1.0)*.18/16.0;
   if(ratio>=2.0||history>=1.0){history= -1.0;}
  }
  dst[id].history[j]=history;
  if(history>=0.0){
   let stiffness=select(select(90000.0,45000.0,kind==2u),9000.0,kind==1u)*link.data.y;
   force+=axis*(stiffness*(len-natural)+45.0*rate);
  }
 }
 var vel=v+force*(u.dt/cell.y);
 var offset=d+vel*u.dt;
 // Infinite frictionless frontal platen through C5's barrier face.
 let overlap=cell.x+shift+offset.x-u.wall;
 if(loaded&&overlap>0.0){
  stats.x+=cell.y*max(0.0,vel.x+u.speed);
  stats.y+=1.0;stats.w=max(stats.w,overlap);
  vel.x=min(vel.x,-u.speed);
  offset.x-=overlap;
 }
 dst[id].stats=stats;
 dst[id].d=vec4f(offset,select(0.0,step,lane==0u));
 dst[id].v=vec4f(vel,select(0.0,src[leader].v.w+1.0,lane==0u));
}
`;

export function auditImpact(data, mesh, ticks, copies, loaded, reference) {
  const { cells, tiles, links, wall } = mesh;
  if (
    data.length !== copies * cells.length * stride ||
    !data.every(Number.isFinite)
  )
    throw Error("Invalid impact state");
  const steps = ticks * subdivisions,
    translation = (speed * ticks) / 120;
  let solves = 0,
    contacts = 0,
    impulse = 0,
    plastic = 0,
    mountFailures = 0,
    materialFailures = 0,
    peakStrain = 0,
    remoteStrain = 0,
    peakCorrection = 0,
    momentumError = 0,
    energyRatio = 0,
    projections = 0;
  for (let c = 0; c < copies; c++) {
    const base = c * cells.length * stride;
    let mass = 0,
      energy = 0,
      wallImpulse = 0,
      hits = 0;
    const momentum = [0, 0, 0];
    for (const tile of tiles) {
      const start = base + stride * tile.ids[0];
      if (data[start + 3] !== steps)
        throw Error("Impact clock did not advance");
      const n = data[start + 7];
      if (
        !Number.isInteger(n) ||
        n < 0 ||
        n > steps ||
        (reference && n !== steps) ||
        (!reference && c >= loaded && n)
      )
        throw Error("Invalid tile wake count");
      solves += n;
      for (const i of tile.ids) projections += links[i].length * n;
    }
    for (let i = 0; i < cells.length; i++) {
      const a = base + i * stride,
        b = cells[i];
      mass += b.m;
      wallImpulse += data[a + 8];
      hits += data[a + 9];
      peakStrain = Math.max(peakStrain, data[a + 10]);
      if (b.p[0] < -8) remoteStrain = Math.max(remoteStrain, data[a + 10]);
      peakCorrection = Math.max(peakCorrection, data[a + 11]);
      for (let k = 0; k < 3; k++) {
        const v = data[a + 4 + k] + (k === 0 ? speed : 0);
        momentum[k] += b.m * v;
        energy += 0.5 * b.m * v * v;
        if (c >= loaded && (data[a + k] !== 0 || data[a + 4 + k] !== 0))
          throw Error("Free-flight drift");
      }
      if (c < loaded && b.p[0] + b.r + translation + data[a] > wall + 1e-5)
        throw Error("Wall penetration");
      for (let j = 0; j < links[i].length; j++) {
        const edge = links[i][j],
          other = edge.other;
        if (i > other) continue;
        const q = base + other * stride,
          h = data[a + 12 + j];
        if (h !== data[q + 12 + links[other].findIndex((e) => e.other === i)])
          throw Error("Asymmetric bond history");
        if (h < 0) {
          if (edge.kind === 1) mountFailures++;
          else materialFailures++;
          continue;
        }
        if (h > 0 && edge.kind === 2) plastic++;
        const delta = b.p.map((p, k) => cells[other].p[k] - p);
        const len = Math.hypot(
          ...delta.map((d, k) => d + data[q + k] - data[a + k]),
        );
        const rest = h > 0 && edge.kind === 2 ? h : Math.hypot(...delta);
        energy +=
          0.5 *
          (edge.kind === 1 ? 9000 : edge.kind === 2 ? 45000 : 90000) *
          edge.k *
          (len - rest) ** 2;
      }
    }
    if (
      (c < loaded &&
        translation + Math.max(...tiles.map((t) => t.front)) > wall + 0.001) !==
      hits > 0
    )
      throw Error("Unexpected impact onset");
    impulse += wallImpulse;
    contacts += hits;
    momentumError = Math.max(
      momentumError,
      Math.hypot(
        momentum[0] + wallImpulse - mass * speed,
        momentum[1],
        momentum[2],
      ) /
        (mass * speed),
    );
    energyRatio = Math.max(energyRatio, energy / (0.5 * mass * speed * speed));
  }
  if (momentumError > 0.001 || energyRatio > 1.025)
    throw Error(
      "Impact balance outside limits " +
        JSON.stringify({ momentumError, energyRatio }),
    );
  if (
    loaded &&
    ticks === 480 &&
    !(impulse > 0 && remoteStrain > 0 && plastic > 0 && mountFailures > 0)
  )
    throw Error(
      "Missing structural load transfer " +
        JSON.stringify({
          impulse,
          plastic,
          mountFailures,
          materialFailures,
          remoteStrain,
          peakStrain,
          energyRatio,
          momentumError,
        }),
    );
  return {
    ticks,
    translation,
    contacts,
    impulse,
    plastic,
    mountFailures,
    materialFailures,
    peakStrain,
    remoteStrain,
    peakCorrection,
    momentumError,
    energyRatio,
    solves,
    projections,
    dispatches: steps,
    workgroups: steps * copies * tiles.length,
  };
}

function engine(device, pipe, mesh, copies, loaded, reference, work, trace) {
  const owned = [];
  const buffer = (size, usage, data) => {
    const b = device.createBuffer({ size, usage });
    owned.push(b);
    if (data) device.queue.writeBuffer(b, 0, data);
    return b;
  };
  const destroy = () => owned.forEach((b) => b.destroy());
  try {
    const { STORAGE, COPY_SRC, COPY_DST, UNIFORM, MAP_READ } = GPUBufferUsage;
    const size = copies * mesh.cells.length * stride * 4;
    const state = [0, 1].map(() => buffer(size, STORAGE | COPY_SRC));
    const staging = buffer(size, COPY_DST | MAP_READ);
    const params = new Uint32Array([
      mesh.cells.length,
      mesh.tiles.length,
      loaded,
      +reference,
      0,
      0,
      0,
      0,
    ]);
    new Float32Array(params.buffer).set(
      [mesh.wall, speed, 1 / (subdivisions * 120)],
      4,
    );
    const shared = [mesh.nodes, mesh.bonds, mesh.grid, params].map((values) =>
      buffer(
        values.byteLength,
        (values === params ? UNIFORM : STORAGE) | COPY_DST,
        values,
      ),
    );
    const groups = state.map((b, i) =>
      device.createBindGroup({
        layout: pipe.getBindGroupLayout(0),
        entries: [b, state[1 - i], ...shared].map((buffer, binding) => ({
          binding,
          resource: { buffer },
        })),
      }),
    );
    let ticks = 0;
    const series = [];
    return {
      destroy,
      async capture(count, stride, settings, probe) {
        if (count !== 1 || stride !== 2)
          throw Error("Expected a two-tick frame");
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginComputePass(probe.pass);
        pass.setPipeline(pipe);
        for (let i = 0; i < stride * subdivisions; i++) {
          pass.setBindGroup(0, groups[i % 2]);
          pass.dispatchWorkgroups(mesh.tiles.length * copies);
        }
        pass.end();
        if (!probe.resident)
          encoder.copyBufferToBuffer(state[0], 0, staging, 0, size);
        device.queue.submit([encoder.finish()]);
        ticks += stride;
        await probe.submitted();
        if (probe.resident) {
          if (!probe.final) return [];
          const end = device.createCommandEncoder();
          end.copyBufferToBuffer(state[0], 0, staging, 0, size);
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
        const row = auditImpact(
          new Float32Array(bytes.buffer),
          mesh,
          ticks,
          copies,
          loaded,
          reference,
        );
        if (!probe.resident) {
          series.push(row);
          if (probe.final && ticks === 480) trace.push(...series);
        }
        if (probe.final) Object.assign(work, row);
        return [row];
      },
    };
  } catch (error) {
    destroy();
    throw error;
  }
}

export async function benchmarkC5Impact({
  copies = 1,
  loadedFraction = 1,
  reference = false,
  onProgress,
} = {}) {
  if (
    !Number.isInteger(copies) ||
    copies < 1 ||
    copies > 16 ||
    !Number.isFinite(loadedFraction) ||
    loadedFraction < 0 ||
    loadedFraction > 1 ||
    typeof reference !== "boolean"
  )
    throw new RangeError("Invalid impact workload");
  if (onProgress !== undefined && typeof onProgress !== "function")
    throw new TypeError("Invalid progress callback");
  const loaded = Math.round(copies * loadedFraction),
    mesh = impactMesh(),
    work = {},
    trace = [];
  const conn = await requestSceneDevice(true);
  try {
    const device = conn.device,
      module = device.createShaderModule({ code: shader });
    const errors = (await module.getCompilationInfo()).messages.filter(
      (m) => m.type === "error",
    );
    if (errors.length) throw Error(errors.map((e) => e.message).join(" | "));
    const pipe = await device.createComputePipelineAsync({
      layout: "auto",
      compute: { module, entryPoint: "advance" },
    });
    let bytes;
    const result = await runBenchmark(
      "impact",
      conn,
      {
        startPositions: [0],
        recordFinal: (b) => {
          bytes = b.slice();
        },
        validate: (s) => ({ positions: [s.translation], hits: s.contacts }),
        create: () =>
          engine(device, pipe, mesh, copies, loaded, reference, work, trace),
      },
      onProgress,
    );
    // Exclude only scheduling counters. Include every directed edge history.
    const values = new Float32Array(bytes.buffer);
    for (let i = 7; i < values.length; i += stride) values[i] = 0;
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const stateSha256 = Array.from(new Uint8Array(digest), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
    return {
      ...result,
      trace,
      copies,
      loaded,
      tiles: copies * mesh.tiles.length,
      cells: copies * mesh.cells.length,
      bonds: copies * mesh.edges,
      work,
      stateSha256,
      reference,
    };
  } finally {
    conn.device.destroy();
  }
}
