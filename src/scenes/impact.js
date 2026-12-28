import {
  auditGeometry,
  auditProxyControl,
  matchStrike,
} from "./strike-check.js";
import { attachRack } from "./rack.js";
import { verifyClippedReport, verifyStrikeReport } from "./fragment-oracle.js";
import { gridShader, gridReadback } from "./cabin-grid.js";
import { observeFragments, subdivisionControl } from "./fragment-audit.js";
import { firstCabinDelta, recordCabin } from "./cabin-replay.js";
// Opt-in C5 structural impact fixture. Positions are displacements from a
// translating rest frame. Every nonzero local motion stays refined.
import { makeScene, BARRIER } from "./crash.js";
import { requestSceneDevice } from "./crash-gpu.js";
import { runBenchmark } from "./benchmark.js";

import {
  cabinSetup,
  flightShader,
  freeFrames,
  fractureCode,
  rollingShader,
  auditCabin,
} from "./cabin.js";
const stride = 32,
  subdivisions = 16,
  speed = 10;
export function impactMesh(articulated = false, coupled) {
  const s = makeScene(speed);
  const occupant = new Set(articulated ? [...s.torsoIds, s.nodes.head] : []);
  if (articulated) {
    const tie = (a, b, k) => s.bonds.push({ a, b, k, kind: 0, limit: 0 });
    // Six reciprocal braces. Use the nearest support of the specified material.
    for (const name of [
      "pelvis",
      "hipL",
      "hipR",
      "chest",
      "shoulderL",
      "shoulderR",
    ]) {
      const id = s.nodes[name],
        point = s.particles[id].p;
      const material = /hip|pelvis/.test(name) ? "seat" : "seatback";
      const distance = (b) => Math.hypot(...b.p.map((x, j) => x - point[j]));
      const anchor = s.particles
        .filter((b) => b.material === material)
        .sort((a, b) => distance(a) - distance(b))[0];
      tie(id, s.particles.indexOf(anchor), 1);
    }
    for (const link of s.bonds)
      if (occupant.has(link.a) && occupant.has(link.b)) link.k = 5;
    for (const side of ["shoulderL", "shoulderR"])
      tie(s.nodes.head, s.nodes[side], 2);
    tie(s.nodes.head, s.nodes.pelvis, 3);
    for (const link of s.bonds)
      if (occupant.has(link.a) || occupant.has(link.b)) link.kind = 4;
  }
  const model = coupled && cabinSetup(s, occupant, coupled);
  const cells = [],
    tiles = [],
    groups = new Map(),
    ids = new Map();
  for (const [id, b] of s.particles.entries()) {
    if (
      !model?.extras.has(id) &&
      !occupant.has(id) &&
      (!b.shape || (b.group !== 1 && b.group !== 3))
    )
      continue;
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
    const edge = edges++;
    for (const [i, j] of [
      [ids.get(a), ids.get(b)],
      [ids.get(b), ids.get(a)],
    ]) {
      links[i].push({
        other: j,
        k,
        kind,
        limit,
        edge,
        sign: i === ids.get(a) ? 1 : -1,
      });
      const adjacent = tiles[cells[i].tile].neighbors;
      if (cells[i].tile !== cells[j].tile && !adjacent.includes(cells[j].tile))
        adjacent.push(cells[j].tile);
    }
  }
  const incidence = new Int32Array(cells.length * 18);
  const nodes = new Float32Array(cells.length * 4),
    bonds = new Float32Array(edges * 8);
  cells.forEach((b, i) => {
    if (links[i].length > 18) throw Error("Impact degree overflow");
    nodes.set([b.p[0] + b.r, b.m, links[i].length, b.group], i * 4);
    links[i].forEach(({ other, k, kind, limit, edge, sign }, j) => {
      incidence[i * 18 + j] = sign * (edge + 1);
      if (sign < 0) return;
      const delta = b.p.map((x, y) => cells[other].p[y] - x);
      bonds.set([...delta, i, kind, k, limit, other], edge * 8);
    });
  });
  return {
    cells,
    tiles,
    links,
    edges,
    incidence,
    nodes,
    bonds,
    wall: BARRIER.lo[0],
    rig: articulated
      ? {
          cabin: model?.resolve(ids),
          rest: Math.acos(s.angles.find((a) => a.name === "neck").restCos),
          torso: s.torsoIds.map((i) => ids.get(i)),
          head: ids.get(s.nodes.head),
          chest: ids.get(s.nodes.chest),
          pelvis: ids.get(s.nodes.pelvis),
        }
      : undefined,
  };
}

import {
  rigidSetup,
  rigidShader,
  floorShader,
  auditRigid,
  auditFloor,
  checkTorque,
} from "./rigid-impact.js";
const shader = (rigid, legacy, articulated) => /* wgsl */ `
struct State {
 d:vec4f, v:vec4f, stats:vec4f,
 // Audit witnesses only. These are never used to calculate forces.
 history:array<f32,18>, padding:vec2f,
}
struct Link {axis:vec4f, data:vec4f}
struct Response {forceHistory:vec4f, audit:vec4f}
struct Params {
 cells:u32,edges:u32,loaded:u32,full:u32,
 wall:f32,speed:f32,dt:f32,front:f32,
 copies:u32,span:u32,pad:vec2u,
}
@group(0) @binding(0) var<storage,read_write> state:array<State>;
@group(0) @binding(1) var<storage,read_write> response:array<Response>;
@group(0) @binding(2) var<storage,read> nodes:array<vec4f>;
@group(0) @binding(3) var<storage,read> bonds:array<Link>;
@group(0) @binding(4) var<storage,read> incident:array<i32>;
@group(0) @binding(5) var<uniform> u:Params;
@group(0) @binding(6) var<storage,read_write> pose:array<vec4f>;
@group(0) @binding(7) var<storage,read_write> jobs:array<u32>;
@group(0) @binding(8) var<storage,read_write> commands:array<u32>;${articulated?.cabin?.sparse ? "@group(0) @binding(12) var<storage,read_write> awake:array<atomic<u32>>;" : ""}

${articulated?.cabin ? fractureCode(articulated.cabin) : ""}var<workgroup> activeCount:atomic<u32>;
// This fixture has independent shells and one static plane. Common
// translation is exact until first contact. Sweep the entire next frame
// and wake the whole connected shell before evaluating any of its bonds.
${
  articulated?.cabin?.grid
    ? `@compute @workgroup_size(1) fn classify(@builtin(workgroup_id) group:vec3u){
 replica=group.y;
 let end=pose[0].x+f32(u.span);
 pose[0]=vec4f(end,u.speed*(end*u.dt),0.,end);
}

`
    : `@compute @workgroup_size(16) fn classify(@builtin(local_invocation_index) i:u32){
 if(i<u.copies){
  let prev=pose[i];let end=prev.x+f32(u.span);let shift=u.speed*(end*u.dt);
  let wake=${articulated?.cabin ? "true || " : ""}u.full!=0u || prev.w>0.0 || (i<u.loaded && u.front+shift>=u.wall-.00001);
  let count=prev.w+select(0.0,f32(u.span),wake);
  pose[i]=vec4f(end,shift,end-count,count);
  if(wake){let slot=atomicAdd(&activeCount,1u);jobs[slot]=i;}
 }
 workgroupBarrier();
 if(i==0u){
  let n=atomicLoad(&activeCount);
  commands[0]=(u.edges+63u)/64u;commands[1]=n;commands[2]=1u;
  commands[3]=(u.cells+63u)/64u;commands[4]=n;commands[5]=1u;${rigid ? "commands[6]=1u;commands[7]=n;commands[8]=1u;" : ""}
 }
}

`
}// Only this kernel mutates bond history. One lane per canonical bond.
// No endpoint can update until all forces in this dispatch are frozen.
@compute @workgroup_size(64) fn evaluate(@builtin(global_invocation_id) gid:vec3u${articulated?.cabin?.partitioned ? ",@builtin(workgroup_id) group:vec3u" : ""}){${articulated?.cabin?.grid ? "replica=gid.y;" : ""}${
  articulated?.cabin?.partitioned
    ? `
 let groups=(u.edges+63u)/64u;
 if(group.x>=groups){prepareContact(gid.x-groups*64u);return;}`
    : ""
}
 let j=gid.x;if(j>=u.edges){return;}
 let copy=${articulated?.cabin?.grid ? "0u" : "jobs[gid.y]"};let base=copy*u.cells;let key=copy*u.edges+j;
 let link=bonds[j];let a=base+u32(link.axis.w);let b=base+u32(link.data.w);
 var h=response[key].forceHistory.w;
 var audit=response[key].audit;
 audit.y+=1.0;
 var force=vec3f(0);
${articulated?.cabin ? " if((a==parentId||b==parentId)&&breaking()){h= -1.;}" : ""} if(h>=0.0){
  let delta=state[b].d.xyz-state[a].d.xyz;
  let dv=state[b].v.xyz-state[a].v.xyz;
  if(h!=0.0 || any(delta!=vec3f(0)) || any(dv!=vec3f(0))){
   let edge=link.axis.xyz+delta;
   let len=length(edge);let axis=edge/max(len,.000001);
   let rest=length(link.axis.xyz);let kind=u32(link.data.x);
   var natural=select(rest,h,h>0.0&&kind==2u);
   let rate=dot(dv,axis);let strain=(len-natural)/natural;
   audit.x=max(audit.x,abs(strain));
   if(kind==2u && strain < -link.data.z){
    natural=max(.42*rest,mix(natural,len,.65));h=natural;
   }
   if(kind==1u||kind==3u){
    let load=abs(strain)+.25*abs(rate)*u.dt/rest;
    let ratio=load/max(.001,link.data.z);
    h+=max(0.0,ratio-1.0)*.18/16.0;
    if(ratio>=2.0||h>=1.0){h= -1.0;}
   }
   if(h>=0.0){
    let stiffness=select(select(90000.0,45000.0,kind==2u),9000.0,kind==1u)*link.data.y;
    force=axis*(stiffness*(len-natural)+${articulated?.cabin ? "select(45.0,110.0,kind==4u)" : articulated ? "select(45.0,240.0,kind==4u)" : "45.0"}*rate);
   }
  }
 }
${
  articulated?.cabin?.sparse
    ? ` // A previously untouched vertex needs no gather until a first nonzero
 // response or history. Always read contact impulses, even if still quiet.
 if(audit.w==0. && (h!=0. || any(force!=vec3f(0)) || audit.x!=0.)){
  atomicStore(&awake[a],1u);atomicStore(&awake[b],1u);audit.w=audit.y;
 }
`
    : ""
} response[key]=Response(vec4f(force,h),audit);
}

// Each lane owns exactly one cell. Opposite signed indices select the
// same stored vector. Stable adjacency order avoids float atomics.
${articulated?.cabin?.fused ? "fn advance(gid:vec3u){" : "@compute @workgroup_size(64) fn advance(@builtin(global_invocation_id) gid:vec3u){"}
 let i=gid.x;if(i>=u.cells){return;}
 let copy=${articulated?.cabin?.fused ? "0u" : "jobs[gid.y]"};let id=copy*u.cells+i;let cell=nodes[i];
 let count=state[id].v.w+1.0;
 let shift=u.speed*((pose[copy].z+count)*u.dt);
 var stats=state[id].stats;
 var force=vec3f(0);
${articulated?.cabin?.sparse ? " if(u.full!=0u || atomicLoad(&awake[id])!=0u){" : ""} for(var j=0u;j<u32(cell.z);j++){
  let index=incident[i*18u+j];
  let r=response[copy*u.edges+u32(abs(index))-1u];
  force+=select(-r.forceHistory.xyz,r.forceHistory.xyz,index>0);
  state[id].history[j]=r.forceHistory.w;
  stats.z=max(stats.z,r.audit.x);
 }
${articulated?.cabin?.sparse ? " }" : ""}${articulated?.cabin ? " if(!live(i)){state[id].v.w=count;return;}" : ""} var vel=state[id].v.xyz+force*(u.dt/cell.y);
${rigid ? " vel-=kick[i].xyz/cell.y;" : ""}${articulated?.cabin ? " vel.y-=9.81*u.dt;" : ""} var offset=state[id].d.xyz+vel*u.dt;
${articulated?.cabin ? rollingShader(articulated.cabin) : rigid ? floorShader : ""} let overlap=cell.x+shift+offset.x-u.wall;
 if(copy<u.loaded&&overlap>0.0){
  stats.x+=cell.y*max(0.0,vel.x+u.speed);
  stats.y+=1.0;stats.w=max(stats.w,overlap);
  vel.x=min(vel.x,-u.speed);
  offset.x-=overlap;
 }
 state[id].stats=stats;
 state[id].d=vec4f(offset,${articulated?.cabin ? "state[id].d.w" : "0"});
 state[id].v=vec4f(vel,count);
}
${rigid ? rigidShader(legacy, articulated) : ""}${articulated?.cabin?.sparse ? flightShader(articulated.cabin) : ""}`;

export function impactWords(mesh, copies) {
  return (
    copies * (mesh.cells.length * stride + mesh.edges * 8 + 4) +
    (mesh.balls?.length ?? 0) +
    (mesh.journal
      ? mesh.rig?.cabin
        ? 248 + (mesh.rack ? 66 * mesh.rack.count + 4 : 0)
        : 192
      : 0)
  );
}
export function auditImpact(
  data,
  mesh,
  ticks,
  copies,
  loaded,
  reference,
  ledger,
) {
  const { cells, tiles, links, wall } = mesh;
  if (data.length !== impactWords(mesh, copies) || !data.every(Number.isFinite))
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
  const responseBase = copies * cells.length * stride,
    poseBase = responseBase + copies * mesh.edges * 8;
  const flying = Math.min(ticks / 2, mesh.flight ?? 0);
  let activeSteps = 0,
    witness = 0,
    fields = {};
  for (let c = 0; c < copies; c++) {
    const base = c * cells.length * stride;
    let mass = 0,
      energy = 0,
      wallImpulse = 0,
      hits = 0;
    const momentum = [0, 0, 0];
    const pose = poseBase + c * 4;
    const n = data[pose + 3];
    if (data[pose] !== steps || Math.abs(data[pose + 1] - translation) > 1e-5)
      throw Error("Impact clock did not advance");
    const front = Math.max(...tiles.map((t) => t.front));
    const span = subdivisions * 2;
    let expected = 0;
    if (reference || mesh.rig?.cabin) expected = steps;
    else if (c < loaded) {
      const first = Math.ceil(
        ((wall - front - (mesh.lead ?? 0) - 0.00001) * 120) / (speed * 2),
      );
      expected = Math.max(0, steps - (first - 1) * span);
    }
    if (n !== expected || data[pose + 2] !== steps - n)
      throw Error("Invalid component wake count");
    const refined = n - flying * 32;
    activeSteps += refined;
    solves += tiles.length * refined;
    projections += 2 * mesh.edges * refined;
    for (let i = 0; i < cells.length; i++) {
      const a = base + i * stride,
        b = cells[i];
      if (data[a + 7] !== n) throw Error("Missing cell wake");
      const cabin = mesh.rig?.cabin;
      if (mesh.sparse && !reference) {
        let earliest = refined + 1;
        for (const link of links[i]) {
          const first = data[responseBase + link.edge * 8 + 7];
          if (first) earliest = Math.min(first, earliest);
        }
        projections -= (earliest - 1) * links[i].length;
      }
      const active =
        !cabin ||
        !(
          (i === cabin.parent && data[a + 3] < 0) ||
          (i >= cabin.first && data[a + 3] === 0)
        );
      if (active) mass += b.m;
      if (cabin && active) {
        momentum[1] += (b.m * 9.81 * ticks) / 120;
        energy += b.m * 9.81 * data[a + 1];
      }
      if (cabin?.wheels.includes(i)) {
        const jx = data[a + 18],
          jz = data[a + 19];
        momentum[0] -= jx;
        momentum[2] -= jz;
        energy +=
          0.2 *
          b.m *
          ((speed - (2.5 * jx) / b.m) ** 2 +
            ((2.5 * jz) / b.m) ** 2 -
            speed ** 2);
      }
      if (mesh.balls) {
        momentum[1] -= data[a + 30];
        witness += data[a + 31];
        if (b.p[1] + data[a + 1] < b.r - 1e-5) throw Error("Floor penetration");
      }
      wallImpulse += data[a + 8];
      hits += data[a + 9];
      peakStrain = Math.max(peakStrain, data[a + 10]);
      if (b.p[0] < -8) remoteStrain = Math.max(remoteStrain, data[a + 10]);
      peakCorrection = Math.max(peakCorrection, data[a + 11]);
      for (let k = 0; k < 3; k++) {
        const v = data[a + 4 + k] + (k === 0 ? speed : 0);
        if (!active) continue;
        momentum[k] += b.m * v;
        energy += 0.5 * b.m * v * v;
        if (c >= loaded && (data[a + k] !== 0 || data[a + 4 + k] !== 0))
          throw Error("Free-flight drift");
      }
      if (
        active &&
        c < loaded &&
        b.p[0] + b.r + translation + data[a] > wall + 1e-5
      )
        throw Error("Wall penetration");
      for (let j = 0; j < links[i].length; j++) {
        const edge = links[i][j],
          other = edge.other;
        if (i > other) continue;
        const q = base + other * stride,
          h = data[a + 12 + j];
        const key = responseBase + (c * mesh.edges + edge.edge) * 8;
        if (data[key + 5] !== refined) throw Error("Missing bond evaluation");
        if (
          h !== data[key + 3] ||
          h !== data[q + 12 + links[other].findIndex((e) => e.other === i)]
        )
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
    if (mesh.balls) {
      const result = auditRigid(
        data.subarray(poseBase + 4),
        momentum,
        witness,
        mesh.miss,
        ticks,
        ledger,
        mesh.rig?.cabin?.strike,
        mesh.rack?.count,
      );
      energy += result.energy;
      fields = result.fields;
      if (mesh.rack) {
        fields.activeCells =
          mesh.rig.cabin.first +
          (data[mesh.rig.cabin.parent * 32 + 3] < 0 ? 7 : 0);
        fields.activeBonds = mesh.edges - mountFailures - materialFailures;
        fields.movingSpheres = 0;
        for (let j = 0; j < mesh.balls.length; j += 32) {
          const at = poseBase + 4 + j;
          if (Math.hypot(data[at + 4], data[at + 5], data[at + 6]) > 0.001)
            fields.movingSpheres++;
        }
      }
      if (mesh.journal) {
        const counters = data.subarray(poseBase + 4 + 128 + mesh.balls.length);
        let reductions = 0,
          exchanges = 0;
        for (let j = 0; j < 64; j += 2) {
          reductions += counters[j];
          exchanges += counters[j + 1];
        }
        if (
          exchanges !== Math.min(refined, 32) ||
          reductions > exchanges ||
          (reference && reductions !== exchanges)
        )
          throw Error("Invalid exchange counters");
        fields.frameReductions = reductions;
        fields.frameExchanges = exchanges;
      }
    }
    if (
      (!mesh.balls || mesh.miss) &&
      (c < loaded &&
        translation + Math.max(...tiles.map((t) => t.front)) > wall + 0.001) !==
        hits > 0
    )
      throw Error("Unexpected impact onset");
    if (mesh.rig) {
      const { head, chest, pelvis, torso } = mesh.rig;
      const relative = (i, j) =>
        cells[i].p.map(
          (x, k) =>
            x - cells[j].p[k] + data[i * stride + k] - data[j * stride + k],
        );
      const a = relative(head, chest),
        b = relative(pelvis, chest);
      fields.neckDegrees =
        (Math.acos(
          Math.max(
            -1,
            Math.min(
              1,
              a.reduce((v, x, k) => v + x * b[k], 0) /
                (Math.hypot(...a) * Math.hypot(...b)),
            ),
          ),
        ) *
          180) /
        Math.PI;
      energy +=
        (mesh.rig.cabin ? 650 : 240) *
        ((fields.neckDegrees * Math.PI) / 180 - mesh.rig.rest) ** 2;
      fields.headVelocityX = data[head * stride + 4] + speed;
      if (
        !mesh.rig.cabin &&
        !fields.primaryShellHits &&
        !hits &&
        (fields.headVelocityX !== speed || fields.torsoStrain > 1e-10)
      )
        throw Error("Unforced seat motion");
      fields.torsoStrain = 0;
      for (const i of torso)
        for (const j of torso)
          if (i < j) {
            const rest = Math.hypot(
              ...cells[i].p.map((x, k) => x - cells[j].p[k]),
            );
            fields.torsoStrain = Math.max(
              fields.torsoStrain,
              Math.abs(Math.hypot(...relative(i, j)) / rest - 1),
            );
          }
      if (
        !Number.isFinite(fields.neckDegrees) ||
        fields.neckDegrees < 150 ||
        fields.neckDegrees > 178 ||
        fields.torsoStrain >= 0.04 ||
        (ticks === 480 && fields.headVelocityX >= speed)
      )
        throw Error("Rig response " + JSON.stringify(fields));
    }
    if (mesh.rig?.cabin)
      Object.assign(
        fields,
        auditCabin(
          mesh.rack
            ? data.subarray(0, data.length - 66 * mesh.rack.count - 4)
            : data,
          mesh,
          ticks,
          mass,
        ),
      );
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
    ...fields,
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
    bondEvaluations: activeSteps * mesh.edges,
    dispatches:
      (ticks / 2) *
        ((mesh.clock ? 0 : 1) +
          (reference || loaded ? (mesh.balls && !mesh.fused ? 96 : 64) : 0)) -
      96 * flying,
    workgroups:
      (mesh.clock ? 0 : ticks / 2) +
      activeSteps *
        (Math.ceil(mesh.edges / 64) +
          (mesh.partitioned
            ? 8
            : mesh.fused
              ? 0
              : Math.ceil(cells.length / 64)) +
          (mesh.balls ? 1 : 0)),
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
    const { STORAGE, COPY_SRC, COPY_DST, UNIFORM, MAP_READ, INDIRECT } =
      GPUBufferUsage;
    const size = impactWords(mesh, copies) * 4;
    const replicas = mesh.replicas ?? 1;
    const rows = mesh.grid ? replicas : 1;
    const originalN = mesh.balls && !mesh.journal;
    const sphereBytes = mesh.balls?.byteLength ?? 256,
      maskBytes = mesh.rack ? (mesh.rack.count + 2) * 8 : 0,
      snapshotExtra =
        sphereBytes + maskBytes + (mesh.rig?.cabin?.clipped ? 16 : 8),
      snapshotSize = mesh.fragments
        ? mesh.cells.length * 128 + snapshotExtra
        : 0;
    const staging = buffer(
      size * replicas + snapshotSize * 32 + (originalN ? 32 * 256 : 0),
      COPY_DST | MAP_READ,
    );
    const params = new Uint32Array([
      mesh.cells.length,
      mesh.edges,
      loaded,
      +reference,
      0,
      0,
      0,
      0,
      copies,
      subdivisions * 2,
      mesh.mixed ? 0x55555555 : 0xffffffff,
      0,
    ]);
    new Float32Array(params.buffer).set(
      [
        mesh.wall,
        speed,
        1 / (subdivisions * 120),
        Math.max(...mesh.tiles.map((t) => t.front)) + (mesh.lead ?? 0),
      ],
      4,
    );
    const shared = [mesh.nodes, mesh.bonds, mesh.incidence, params].map(
      (values) =>
        buffer(
          values.byteLength,
          (values === params ? UNIFORM : STORAGE) | COPY_DST,
          values,
        ),
    );
    // Replica runs share immutable geometry and uniforms. All writable
    // state, including contact journals and indirect commands, is disjoint.
    function createIsland() {
      const state = buffer(
        rows * copies * mesh.cells.length * stride * 4,
        STORAGE | COPY_SRC,
      );
      const response = buffer(
        rows * copies * mesh.edges * 32,
        STORAGE | COPY_SRC,
      );
      const pose = buffer(rows * copies * 16, STORAGE | COPY_SRC);
      const jobs = mesh.grid ? null : buffer(copies * 4, STORAGE);
      const commands = mesh.grid
        ? null
        : buffer(mesh.balls ? 36 : 24, STORAGE | INDIRECT);
      const resources = [state, response, ...shared, pose, jobs, commands];
      const read = [state, response, pose];
      if (mesh.balls) {
        const balls = buffer(
          rows * mesh.balls.byteLength,
          STORAGE | COPY_SRC | COPY_DST,
          rows === 1
            ? mesh.balls
            : Float32Array.from(
                { length: rows * mesh.balls.length },
                (_, i) => mesh.balls[i % mesh.balls.length],
              ),
        );
        resources.push(
          balls,
          buffer(
            mesh.partitioned ? rows * 16384 : mesh.cells.length * 16,
            STORAGE,
          ),
        );
        read.push(balls);
        if (mesh.journal) {
          const journal = buffer(
            rows *
              (mesh.rig?.cabin
                ? 248 + (mesh.rack ? 66 * mesh.rack.count + 4 : 0)
                : 192) *
              4,
            STORAGE | COPY_SRC,
          );
          resources.push(journal);
          if (mesh.sparse)
            resources.push(buffer(mesh.cells.length * 4, STORAGE));
          read.push(journal);
        }
      }
      const groups = [
        mesh.grid ? [5, 6] : [5, 6, 7, 8],
        [
          0,
          1,
          3,
          5,
          ...(mesh.grid ? [] : [7]),
          ...(mesh.partitioned
            ? [2, 6, 9, 10]
            : mesh.sparse
              ? [6, 12]
              : mesh.rig?.cabin
                ? [6]
                : []),
        ],
        mesh.fused
          ? null
          : [
              0,
              1,
              2,
              4,
              5,
              6,
              7,
              ...(mesh.balls ? [10] : []),
              ...(mesh.sparse ? [12] : []),
            ],
        ...(mesh.balls
          ? [
              mesh.fused
                ? [0, 1, 2, 4, 5, 6, 9, 11, ...(mesh.partitioned ? [10] : [])]
                : [0, 2, 5, 6, 9, 10, ...(mesh.journal ? [11] : [])],
            ]
          : []),
        ...(mesh.sparse ? [[0, 2, 5, 6]] : []),
      ].map(
        (slots, i) =>
          slots &&
          device.createBindGroup({
            layout: pipe[i].getBindGroupLayout(0),
            entries: slots.map((binding) => ({
              binding,
              resource: { buffer: resources[binding] },
            })),
          }),
      );
      return { read, groups, commands };
    }
    const islands = Array.from(
      { length: mesh.grid ? 1 : replicas },
      createIsland,
    );
    const { read, groups, commands } = islands[0];
    function copy(enc) {
      let offset = 0;
      for (const island of islands)
        for (const b of island.read) {
          enc.copyBufferToBuffer(b, 0, staging, offset, b.size);
          offset += b.size;
        }
    }
    let ticks = 0;
    const series = [];
    const ledger = { sum: new Float64Array(6 + 3 * (mesh.rack?.count ?? 0)) };
    return {
      destroy,
      async capture(count, stride, settings, probe) {
        if (count !== 1 || stride !== 2)
          throw Error("Expected a two-tick frame");
        const encoder = device.createCommandEncoder();
        let pass = mesh.clock
          ? null
          : encoder.beginComputePass(
              probe.stage?.(
                ticks / 2 < (mesh.flight ?? 0) ? "flight" : "classify",
                rows,
              ) ?? probe.pass,
            );
        function stage(name, count) {
          if (probe.stage) {
            pass?.end();
            pass = encoder.beginComputePass(probe.stage(name, count * rows));
          } else if (!pass) {
            pass = encoder.beginComputePass(probe.pass);
          }
        }
        if (ticks / 2 < (mesh.flight ?? 0)) {
          pass.setPipeline(pipe[4]);
          pass.setBindGroup(0, groups[4]);
          pass.dispatchWorkgroups(1);
        } else {
          if (!mesh.clock) {
            pass.setPipeline(pipe[0]);
            for (const island of islands) {
              pass.setBindGroup(0, island.groups[0]);
              pass.dispatchWorkgroups(1, rows);
            }
          }
          // When the fixture has no platen at all only the carrier can
          // advance. Otherwise GPU-written counts compact the active shells.
          if (reference || loaded) {
            for (let i = 0; i < stride * subdivisions; i++) {
              stage(
                mesh.partitioned ? "evaluateContacts" : "evaluate",
                Math.ceil(mesh.edges / 64) + (mesh.partitioned ? 4 : 0),
              );
              pass.setPipeline(pipe[1]);
              for (const island of islands) {
                pass.setBindGroup(0, island.groups[1]);
                if (mesh.grid || mesh.partitioned)
                  pass.dispatchWorkgroups(
                    Math.ceil(mesh.edges / 64) + (mesh.partitioned ? 4 : 0),
                    rows,
                  );
                else pass.dispatchWorkgroupsIndirect(island.commands, 0);
              }
              if (mesh.balls) {
                stage(
                  mesh.partitioned
                    ? "resolveAdvance"
                    : mesh.fused
                      ? "exchangeAdvance"
                      : "exchange",
                  mesh.partitioned ? 5 : 1,
                );
                pass.setPipeline(pipe[3]);
                for (const island of islands) {
                  pass.setBindGroup(0, island.groups[3]);
                  if (mesh.grid || mesh.partitioned)
                    pass.dispatchWorkgroups(mesh.partitioned ? 5 : 1, rows);
                  else pass.dispatchWorkgroupsIndirect(island.commands, 24);
                }
              }
              if (mesh.fragments) {
                // Split diagnostic passes only. The unmodified P exchange
                // has already materialized the split but has not advanced.
                pass.end();
                const offset = size + snapshotSize * i;
                encoder.copyBufferToBuffer(
                  read[0],
                  0,
                  staging,
                  offset,
                  snapshotSize - snapshotExtra,
                );
                encoder.copyBufferToBuffer(
                  read[4],
                  98 * 8,
                  staging,
                  offset + snapshotSize - snapshotExtra,
                  snapshotExtra - sphereBytes - maskBytes,
                );
                if (maskBytes)
                  encoder.copyBufferToBuffer(
                    read[4],
                    read[4].size - maskBytes,
                    staging,
                    offset + snapshotSize - maskBytes - sphereBytes,
                    maskBytes,
                  );
                encoder.copyBufferToBuffer(
                  read[3],
                  0,
                  staging,
                  offset + snapshotSize - sphereBytes,
                  sphereBytes,
                );
                pass = encoder.beginComputePass();
              }
              if (mesh.fused) continue;
              stage("advance", Math.ceil(mesh.cells.length / 64));
              pass.setPipeline(pipe[2]);
              pass.setBindGroup(0, groups[2]);
              pass.dispatchWorkgroupsIndirect(commands, 12);
              // Diagnostic only. Retain every N substep without changing its WGSL.
              if (originalN) {
                pass.end();
                encoder.copyBufferToBuffer(
                  read[3],
                  0,
                  staging,
                  size + i * 256,
                  256,
                );
                pass = encoder.beginComputePass();
              }
            }
          }
        }
        pass.end();
        if (!probe.resident) copy(encoder);
        device.queue.submit([encoder.finish()]);
        ticks += stride;
        await probe.submitted();
        if (probe.resident) {
          if (!probe.final) return [];
          const end = device.createCommandEncoder();
          copy(end);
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
        if (mesh.grid && replicas > 1) {
          const [even, odd] = gridReadback(
            bytes,
            read,
            replicas,
            size,
            ticks,
            mesh.mixed,
          );
          if (odd) mesh.mixed(odd, mesh, ticks);
          bytes = even;
        } else if (replicas > 1) {
          const first = bytes.subarray(0, size);
          for (let j = 1; j < replicas; j++) {
            const copy = bytes.subarray(j * size, (j + 1) * size);
            if (!first.every((v, k) => copy[k] === v))
              throw Error("Replica " + j + " diverged at tick " + ticks);
          }
          bytes = bytes.slice(0, size);
        }
        if (originalN) {
          const snapshots = new Float32Array(bytes.buffer, size);
          bytes = bytes.slice(0, size);
          if (
            new Float32Array(bytes.buffer)[bytes.byteLength / 4 - 68] ===
            ticks * 16
          ) {
            for (let i = 0; i < 32; i++) {
              const bodies = snapshots.subarray(i * 64, i * 64 + 64);
              const substep = (ticks - 2) * 16 + i + 1;
              if (!bodies.every(Number.isFinite))
                throw Error("Nonfinite N state at substep " + substep);
              // Only balance is checked within a frame. Full audit follows.
              for (let j = 0; j < 2; j++) {
                const ball = bodies.subarray(j * 32, j * 32 + 32);
                for (let axis = 0; axis < 3; axis++)
                  checkTorque(
                    ball,
                    j ? "secondary" : "primary",
                    substep / 16,
                    axis,
                    null,
                  );
              }
            }
          }
        }
        let snapshots;
        if (mesh.fragments) {
          snapshots = new Float32Array(bytes.buffer, size);
          bytes = bytes.slice(0, size);
        }
        if (probe.final) probe.bytes = bytes;
        probe.observe?.(bytes, mesh);
        const row = auditImpact(
          new Float32Array(bytes.buffer),
          mesh,
          ticks,
          copies,
          loaded,
          reference,
          mesh.journal && !probe.resident ? ledger : undefined,
        );
        if (snapshots)
          observeFragments(
            mesh,
            snapshots,
            new Float32Array(bytes.buffer),
            row,
          );
        if (!probe.resident) {
          series.push(row);
          if (probe.final && ticks === 480) trace.push(...series);
        }
        probe.record?.(new Float32Array(bytes.buffer), row);
        if (probe.final) Object.assign(work, row);
        return [row];
      },
    };
  } catch (error) {
    destroy();
    throw error;
  }
}

export async function benchmarkC5Impact(options) {
  return runImpact(options);
}
export async function benchmarkC5RigidImpact({
  miss = false,
  articulated = false,
  reference = false,
  onProgress,
} = {}) {
  if (typeof articulated !== "boolean" || typeof miss !== "boolean")
    throw new RangeError("Invalid rigid workload");
  return runImpact({ reference, onProgress }, miss, false, articulated);
}
// Use the original N shader and map every displayed frame to locate
// the first failing sample, even if the resident final balance fails.
export async function diagnoseC5GroundTorque({ reference = false } = {}) {
  return runImpact({ reference }, false, true);
}
const laws = ["octants", "support", "combined", "siblings"];
const gridModes = [
  ...laws.map((l) => "grid-" + l),
  "grid",
  "grid-fused",
  "grid-clock",
  "grid-dual",
  "grid-mask",
  "grid-fast",
];
const gridSizes = [1, 2, 4, 8, 16, 32, 64];
function cabinOptions(split, mode) {
  if (
    typeof split !== "boolean" ||
    ![
      "baseline",
      "wall",
      "prune",
      "flight",
      "q",
      "q-ground",
      "fused",
      "partitioned",
      ...laws,
      ...gridModes,
      "fused-wall",
    ].includes(mode)
  )
    throw new RangeError("Invalid cabin experiment");
  return { split, mode };
}
export async function benchmarkC5Cabin({
  mode = "baseline",
  replicas = 1,
  split = true,
  reference = false,
  onProgress,
} = {}) {
  if (typeof split !== "boolean") throw new RangeError("Invalid subdivision");
  if (
    !(gridModes.includes(mode) ? gridSizes : [1, 2, 4, 8]).includes(replicas) ||
    (replicas > 1 &&
      !["fused", "partitioned", "fused-wall", ...gridModes].includes(mode))
  )
    throw new RangeError("Invalid cabin scale");
  return runImpact({ reference, onProgress }, false, false, true, {
    ...cabinOptions(split, mode),
    replicas,
  });
}
async function runImpact(
  { copies = 1, loadedFraction = 1, reference = false, onProgress } = {},
  miss,
  legacyDiagnostic = false,
  articulated = false,
  coupled,
  recording,
  strikeSchedule,
) {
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
    mesh = impactMesh(articulated, coupled),
    work = {},
    trace = [];
  if (miss !== undefined) {
    rigidSetup(mesh, miss);
    mesh.journal = !legacyDiagnostic;
    if (coupled) {
      mesh.rig.cabin.unconstrained = ![
        "wall",
        "q",
        "q-ground",
        "fused-wall",
      ].includes(coupled.mode);
      mesh.grid = mesh.rig.cabin.grid = gridModes.includes(coupled.mode);
      const law = coupled.mode.replace(/^grid-/, "");
      mesh.rig.cabin.octants = ["octants", "combined"].includes(law);
      mesh.rig.cabin.siblings = law === "siblings";
      mesh.rig.cabin.supported = ["support", "combined", "siblings"].includes(
        law,
      );
      mesh.mixed = recording?.mixed;
      mesh.clock = mesh.rig.cabin.clock = ["grid-clock", "grid-fast"].includes(
        coupled.mode,
      );
      mesh.rig.cabin.dual = ["grid-dual", "grid-fast"].includes(coupled.mode);
      mesh.rig.cabin.masked = ["grid-mask", "grid-fast"].includes(coupled.mode);
      mesh.partitioned = mesh.rig.cabin.partitioned =
        coupled.mode === "partitioned" || coupled.mode === "grid";
      if (mesh.partitioned && mesh.cells.length !== 242)
        throw Error("Unexpected contact partition size");
      mesh.fused = mesh.rig.cabin.fused =
        mesh.partitioned ||
        mesh.grid ||
        coupled.mode === "fused" ||
        coupled.mode === "fused-wall";
      mesh.rig.cabin.strike =
        recording?.strike === true || strikeSchedule !== undefined;
      if (mesh.rig.cabin.strike)
        mesh.rig.cabin.siblings = ["supported", "clipped"].includes(
          recording?.response ?? strikeSchedule,
        );
      mesh.rig.cabin.clipped =
        (recording?.response ?? strikeSchedule) === "clipped";
      mesh.fragments = recording?.fragments;
      if (mesh.fragments) {
        const ids = [34, 283];
        const probe = ids.map((id) => mesh.cells.findIndex((b) => b.id === id));
        if (probe.some((i) => i < 0)) throw Error("Missing pinned pair");
        mesh.fragments.transfer = {
          tested: 0,
          steps: 0,
          hits: 0,
          maxError: 0,
          records: [],
        };
        mesh.fragments.siblings = {
          both: 0,
          octantOnly: 0,
          sphereOnly: 0,
          examples: {},
          ids: [284, 285],
          peak: 0,
          touches: 0,
          platen: 0,
          witness: null,
          releaseWindow: [],
        };
        mesh.fragments.probe = probe;
        mesh.fragments.pinned = {
          ids,
          touches: 0,
          corner: 0,
          peak: 0,
          witness: null,
        };
      }
      mesh.replicas = coupled.replicas ?? 1;
      mesh.rig.cabin.mode = coupled.mode;
      mesh.sparse = mesh.rig.cabin.sparse = [
        "q",
        "flight",
        "prune",
        "q-ground",
      ].includes(coupled.mode);
      mesh.balls[32] = 0;
      mesh.balls[34] = 2.75;
      if (coupled.layout) {
        attachRack(mesh, coupled.layout, coupled.omit);
        if (mesh.fragments)
          Object.assign(mesh.fragments.world, {
            spheres: mesh.balls.length / 32,
            bonds: mesh.edges,
            capsules: mesh.rig.cabin.capsules.length,
            slots: mesh.cells.length,
            passengerNodes: 15,
            wheels: mesh.rig.cabin.wheels.length,
          });
      }
      mesh.flight =
        !reference && ["q", "flight"].includes(coupled.mode)
          ? freeFrames(mesh)
          : 0;
    }
    if (legacyDiagnostic)
      mesh.lead = mesh.wall - (mesh.balls[0] - mesh.balls[3]);
  }
  const conn = await requestSceneDevice(true);
  try {
    const device = conn.device,
      code = shader(mesh.balls, legacyDiagnostic, mesh.rig),
      module = device.createShaderModule({
        code: mesh.grid ? gridShader(code, mesh) : code,
      });
    const errors = (await module.getCompilationInfo()).messages.filter(
      (m) => m.type === "error",
    );
    if (errors.length) throw Error(errors.map((e) => e.message).join(" | "));
    const pipe = await Promise.all(
      [
        "classify",
        "evaluate",
        mesh.fused ? null : "advance",
        ...(mesh.balls ? ["exchange"] : []),
        ...(mesh.sparse ? ["flight"] : []),
      ].map(
        (entryPoint) =>
          entryPoint &&
          device.createComputePipelineAsync({
            layout: "auto",
            compute: { module, entryPoint },
          }),
      ),
    );
    if (recording) {
      const run = engine(device, pipe, mesh, 1, 1, reference, work, trace);
      try {
        return await recordCabin(
          conn,
          mesh,
          run,
          reference,
          recording.profile,
          (b) => physicalHash(b, mesh, 1),
          recording.observe,
        );
      } finally {
        run.destroy();
      }
    }
    if (legacyDiagnostic) {
      const diagnostic = engine(
        device,
        pipe,
        mesh,
        1,
        1,
        reference,
        work,
        trace,
      );
      try {
        for (let frame = 1; frame <= 240; frame++) {
          await diagnostic.capture(
            1,
            2,
            {},
            {
              resident: false,
              final: frame === 240,
              pass: {},
              submitted: () => device.queue.onSubmittedWorkDone(),
            },
          );
        }
        return { trace, reference };
      } finally {
        diagnostic.destroy();
      }
    }
    let bytes;
    const result = await runBenchmark(
      "impact",
      conn,
      {
        startPositions: [0],
        recordFinal: (b) => {
          bytes = b.slice();
        },
        validate: (s) => ({
          positions: [s.translation],
          hits:
            s.contacts +
            (s.primaryShellHits ?? 0) +
            (s.secondaryShellHits ?? 0) +
            (s.primaryPairHits ?? 0),
        }),
        create: () =>
          engine(device, pipe, mesh, copies, loaded, reference, work, trace),
      },
      onProgress,
    );
    const stateSha256 = await physicalHash(bytes, mesh, copies);
    return {
      ...result,
      ...(mesh.balls ? { miss, articulated } : {}),
      ...coupled,
      ...(coupled
        ? {
            batch: {
              instances: mesh.replicas,
              slots:
                (mesh.cells.length + mesh.balls.length / 32) * mesh.replicas,
              bonds: mesh.edges * mesh.replicas,
              capsules: mesh.rig.cabin.capsules.length * mesh.replicas,
              dispatches: work.dispatches * (mesh.grid ? 1 : mesh.replicas),
              workgroups: work.workgroups * mesh.replicas,
              replicaMatch: true,
            },
          }
        : {}),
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

// Reuse the production roll function without shell, pair or wall contact.
export async function verifyRollingFloor() {
  const { device } = await requestSceneDevice(false);
  const buffers = [];
  try {
    const module = device.createShaderModule({
      code:
        shader(true, false) +
        `
 @compute @workgroup_size(4) fn floorOnly(@builtin(local_invocation_index) i:u32){
   balls[i]=roll(balls[i],vec4f(0),vec4f(0),0.,i);
 }`,
    });
    const pipeline = await device.createComputePipelineAsync({
      layout: "auto",
      compute: { module, entryPoint: "floorOnly" },
    });
    const { STORAGE, COPY_SRC, COPY_DST, UNIFORM, MAP_READ } = GPUBufferUsage;
    const create = (size, usage, data) => {
      const b = device.createBuffer({ size, usage });
      buffers.push(b);
      if (data) device.queue.writeBuffer(b, 0, data);
      return b;
    };
    const speeds = [0.002, -0.002, 1, -1];
    const data = new Float32Array(128);
    speeds.forEach((v, i) =>
      data.set([0, 0.42, 0, 0.42, v, 0, 0, 35, 0, 0, 0, 0, 0, 0, 0, 1], i * 32),
    );
    const params = new Float32Array(12);
    params[4] = 3.5;
    params[6] = 1 / 1920;
    const bindings = [
      create(48, UNIFORM | COPY_DST, params),
      create(512, STORAGE | COPY_DST | COPY_SRC, data),
      create(32, STORAGE | COPY_SRC),
    ];
    const read = create(544, MAP_READ | COPY_DST);
    const group = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [5, 9, 11].map((binding, i) => ({
        binding,
        resource: { buffer: bindings[i] },
      })),
    });
    const enc = device.createCommandEncoder(),
      pass = enc.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group);
    pass.dispatchWorkgroups(1);
    pass.end();
    enc.copyBufferToBuffer(bindings[1], 0, read, 0, 512);
    enc.copyBufferToBuffer(bindings[2], 0, read, 512, 32);
    device.queue.submit([enc.finish()]);
    await read.mapAsync(GPUMapMode.READ);
    try {
      const out = new Float32Array(read.getMappedRange());
      return speeds.map((v, i) =>
        auditFloor(out.subarray(i * 32, i * 32 + 32), v, out[128 + i * 2]),
      );
    } finally {
      read.unmap();
    }
  } finally {
    for (const b of buffers) b.destroy();
    device.destroy();
  }
}

function normalizeState(bytes, mesh, copies) {
  // The only differences allowed are work counters and the activation
  // offset. Keep every canonical force, strain, history and both witnesses.
  const values = new Float32Array(bytes.buffer);
  const r = copies * mesh.cells.length * stride,
    p = r + copies * mesh.edges * 8;
  for (let i = 7; i < r; i += stride) values[i] = 0;
  for (let i = r + 5; i < p; i += 8) values[i] = 0;
  for (let i = p; i < p + 4 * copies; i += 4) {
    values[i + 2] = 0;
    values[i + 3] = 0;
  }
  if (mesh.journal) {
    const start = p + 4 * copies + mesh.balls.length + 128;
    values.fill(0, start, start + 64);
  }
  if (mesh.rig?.cabin) for (let i = r + 7; i < p; i += 8) values[i] = 0;
  if (mesh.rig?.cabin)
    values[values.length - 50 - (mesh.rack ? 66 * mesh.rack.count + 4 : 0)] = 0;
  return values;
}
async function physicalHash(bytes, mesh, copies) {
  normalizeState(bytes, mesh, copies);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const stateSha256 = Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  return stateSha256;
}
// Same grid schedule and WGSL as the benchmark. Only sampled frames
// split the passes for timestamps. Discard the geometry before export.
export async function profileC5Grid({
  mode = "grid-fused",
  replicas = 1,
  split = true,
  reference = false,
} = {}) {
  if (!gridModes.includes(mode) || !gridSizes.includes(replicas))
    throw new RangeError("Invalid grid profile");
  const r = await runImpact(
    { reference },
    false,
    false,
    true,
    { ...cabinOptions(split, mode), replicas },
    { profile: true },
  );
  return {
    mode,
    replicas,
    split,
    reference,
    adapter: r.adapter,
    software: r.software,
    stateSha256: r.stateSha256,
    stages: r.stages,
    trace: r.frames.slice(1).map((f) => f.row),
  };
}
export function captureC5Cabin({
  split = true,
  reference = false,
  profile = false,
  unconstrained = true,
  mode = unconstrained ? "baseline" : "wall",
} = {}) {
  if (
    typeof split !== "boolean" ||
    typeof profile !== "boolean" ||
    typeof unconstrained !== "boolean"
  )
    throw new RangeError("Invalid recording");
  return runImpact(
    { reference },
    false,
    false,
    true,
    cabinOptions(split, mode),
    { profile },
  );
}

// Isolate a single change. Keep failed audits visible and never return
// a failed run as a capture or eligible timing measurement.
export async function diagnoseC5Cabin({
  split = true,
  left = "baseline",
  right = left,
  leftReference = false,
  rightReference = true,
} = {}) {
  const saved = [],
    runs = [];
  let first = null;
  for (const [side, mode, reference] of [
    [0, left, leftReference],
    [1, right, rightReference],
  ]) {
    const cfg = cabinOptions(split, mode);
    const report = {
      mode,
      reference,
      observed: 0,
      firstDirect: null,
      passed: false,
    };
    let previous;
    const observe = (bytes, mesh) => {
      const frame = ++report.observed,
        n = mesh.cells.length,
        e = mesh.edges;
      const state = normalizeState(bytes.slice(), mesh, 1);
      const hits = state[32 * n + 8 * e + 4 + 32 + 20];
      if (hits > 0 && !report.firstDirect) {
        // Padding.y counts sphere impulses on each cell. Only attribute
        // the cell unambiguously when no primary hit in this interval
        // could have contributed to that counter.
        const main = 32 * n + 8 * e + 4 + 20;
        const primary = state[main] - (previous?.[main] ?? 0);
        const candidates = [];
        for (let i = 0; i < n; i++) {
          const k = 32 * i + 31,
            count = state[k] - (previous?.[k] ?? 0);
          if (count > 0)
            candidates.push({
              id: mesh.cells[i].id,
              material: mesh.cells[i].material,
              count,
            });
        }
        report.firstDirect = {
          frame,
          tick: frame * 2,
          hits,
          primary,
          candidates,
        };
      }
      previous = state;
      if (!side) saved.push(state);
      else if (!first && saved[frame - 1]) {
        const delta = firstCabinDelta(saved[frame - 1], state, n, e);
        if (delta) first = { frame, tick: frame * 2, ...delta };
      }
    };
    try {
      const result = await runImpact({ reference }, false, false, true, cfg, {
        observe,
        profile: false,
      });
      Object.assign(report, {
        passed: true,
        stateSha256: result.stateSha256,
        final: result.frames.at(-1).row,
        adapter: result.adapter,
      });
    } catch (err) {
      report.error = String(err);
    }
    runs.push(report);
  }
  const compared = Math.min(...runs.map((r) => r.observed));
  return {
    split,
    runs,
    first,
    compared,
    exact:
      !first &&
      compared === 240 &&
      runs.every((r) => r.passed) &&
      runs[0].stateSha256 === runs[1].stateSha256,
  };
}

// Deliberately separate from resident timing. Never change the solver
// to collect a witness or make an aborted audit into a successful result.
export async function diagnoseC5Fragments({
  mode = "baseline",
  reference = false,
} = {}) {
  if (!["baseline", "wall", ...laws].includes(mode))
    throw new RangeError("Invalid fragment schedule");
  return fragmentRun(mode, reference, false);
}

// Fixed positive fixture only. No change to the ordinary indirect
// transfer fixture or any existing benchmark's acceptance rules.
async function auditedStrike(
  { reference = false, response = "original" } = {},
  capture = false,
) {
  if (
    typeof reference !== "boolean" ||
    !["original", "supported", "clipped"].includes(response)
  )
    throw new RangeError("Invalid debris reference or response");
  const report = await fragmentRun(
    "combined",
    reference,
    true,
    response,
    capture,
  );
  return verifyStrikeReport({ ...report, mode: "debris-strike", response });
}
export function verifyC5DebrisStrike(options) {
  return auditedStrike(options);
}
export async function captureC5DebrisStrike(options) {
  const { recording, ...proof } = await auditedStrike(options, true);
  const { trace, ...audit } = proof;
  return { ...recording, mode: "debris-strike", audit };
}
export async function benchmarkC5DebrisStrike({
  reference = false,
  response = "original",
  onProgress,
} = {}) {
  if (onProgress !== undefined && typeof onProgress !== "function")
    throw new TypeError("Invalid progress callback");
  // Verify every impulse in an independent, untimed run. Never use the
  // snapshot encoder, extra submissions or analysis in the timed pass.
  const proof = await auditedStrike({ reference, response });
  return timeStrike(proof, onProgress);
}

async function clippedProof({ reference = false } = {}, capture = false) {
  if (typeof reference !== "boolean")
    throw new RangeError("Invalid clipped reference");
  const report = await fragmentRun(
    "combined",
    reference,
    true,
    "clipped",
    capture,
    true,
  );
  return verifyClippedReport({
    ...report,
    mode: "clipped-strike",
    response: "clipped",
  });
}
export function verifyC5ClippedStrike(options) {
  return clippedProof(options);
}
export async function captureC5ClippedStrike(options) {
  const { recording, trace, ...audit } = await clippedProof(options, true);
  return { ...recording, mode: audit.mode, audit };
}
export async function benchmarkC5ClippedStrike({
  reference = false,
  onProgress,
} = {}) {
  if (onProgress !== undefined && typeof onProgress !== "function")
    throw new TypeError("Invalid progress callback");
  return timeStrike(await clippedProof({ reference }), onProgress);
}
async function timeStrike(proof, onProgress, layout) {
  const { reference, response } = proof;
  const run = await runImpact(
    { reference, onProgress },
    false,
    false,
    true,
    {
      split: true,
      mode: "grid-combined",
      replicas: 1,
      ...(layout ? { layout } : {}),
    },
    undefined,
    response,
  );
  matchStrike(proof, run);
  const { trace, ...audit } = proof;
  return { ...run, mode: proof.mode, audit };
}
async function fragmentRun(
  mode,
  reference,
  strike,
  response,
  captureFrames = false,
  predict = false,
  world,
) {
  const fragments = { peak: 0, records: [], birth: null };
  if (world)
    fragments.world = {
      layout: world.layout,
      pairs: [],
      maxError: 0,
      steps: 0,
    };
  if (predict) fragments.forecast = { checks: 0, sphereOnly: 0, first: null };
  const capture = await runImpact(
    { reference },
    false,
    false,
    true,
    { ...cabinOptions(true, mode), ...world },
    { profile: false, fragments, strike, response },
  ).catch((error) => {
    // Preserve the rejection and only expose completed diagnostic
    // observations. No digest, acceptance or timing on a failed run.
    if (fragments.birth && error instanceof Error)
      Object.assign(error, {
        fragmentEvidence: {
          mode: strike ? "debris-strike" : mode,
          accepted: false,
          ...fragments,
        },
      });
    throw error;
  });
  if (!fragments.birth || !fragments.records.length)
    throw Error("Missing subdivision evidence");
  return {
    ...fragments,
    ...(captureFrames ? { recording: capture } : {}),
    mode,
    reference,
    control: subdivisionControl(),
    adapter: capture.adapter,
    software: capture.software,
    stateSha256: capture.stateSha256,
    trace: capture.frames.slice(1).map((f) => f.row),
  };
}

// Give neighbouring rows deliberately different topology. Compare like
// rows at every readback and independently audit both parity witnesses.
export async function diagnoseC5Grid({
  mode = "grid",
  replicas = 2,
  reference = false,
} = {}) {
  if (
    !gridModes.includes(mode) ||
    !gridSizes.includes(replicas) ||
    replicas === 1
  )
    throw new RangeError("Invalid isolation grid");
  const intact = [],
    ledger = { sum: new Float64Array(6) };
  let final, layout;
  const mixed = (bytes, mesh, ticks) => {
    layout ??= {
      ...mesh,
      rig: { ...mesh.rig, cabin: { ...mesh.rig.cabin, split: false } },
    };
    const row = auditImpact(
      new Float32Array(bytes.buffer),
      layout,
      ticks,
      1,
      1,
      reference,
      ledger,
    );
    if (
      row.children ||
      row.childHits ||
      row.childWallHits ||
      row.releaseSubstep
    )
      throw Error("Cross-row split at tick " + ticks);
    intact.push(row);
    final = bytes;
  };
  const even = await runImpact(
    { reference },
    false,
    false,
    true,
    { split: true, mode, replicas },
    { profile: false, mixed },
  );
  const split = even.frames.slice(1).map((f) => f.row);
  const digest = await physicalHash(final, layout, 1);
  if (
    split.length !== 240 ||
    intact.length !== 240 ||
    split.at(-1).children !== 8 ||
    digest === even.stateSha256
  )
    throw Error("Missing independent topology");
  return {
    mode,
    replicas,
    reference,
    adapter: even.adapter,
    software: even.software,
    split: { stateSha256: even.stateSha256, trace: split },
    intact: { stateSha256: digest, trace: intact },
  };
}

// Invoke the actual narrow phase on controlled inputs outside all timings.
export async function verifyC5ClippedContacts() {
  const mesh = impactMesh(true, cabinOptions(true, "combined"));
  Object.assign(mesh.rig.cabin, {
    strike: true,
    clipped: true,
    octants: true,
    supported: true,
    siblings: true,
  });
  const { device } = await requestSceneDevice(false);
  const buffers = [];
  try {
    const code =
      shader(true, false, mesh.rig) +
      `
 @compute @workgroup_size(64) fn geometry(@builtin(global_invocation_id) id:vec3u){
 let k=id.x;
 if(k<3u){
  var b:Ball;
  b.p=vec4f(array<f32,3>(.001,-.001,-.011)[k],.02,.03,.01);
  b.v.w=1.;
  let f=fragmentBall(firstChild+7u,vec4f(.0575),vec4f(0,0,0,2),b);
  kick[k]=f;
  kick[3u+k]=vec4f(-f.xyz/2.,0);
 }
 let p=nodes[k];
 let hit=clippedPair(vec3f(0),p.xyz,.5,u32(p.w)/8u,u32(p.w)%8u);
 kick[k+6u]=hit;
 if(k==0u){
  var probe:Ball;
  probe.p=vec4f(.77,.77,.77,.1);
  probe.v.w=1.;
  let c=vec4f(.5);
  let vel=vec4f(0,0,0,2);
  let end=arrayLength(&nodes)+6u;
  kick[end]=collide(c,vel,probe);
  kick[end+1u]=fragmentBall(firstChild+7u,c,vel,probe);
 }
 }`;
    const module = device.createShaderModule({ code });
    const pipe = await device.createComputePipelineAsync({
      layout: "auto",
      compute: { module, entryPoint: "geometry" },
    });
    const { STORAGE, COPY_SRC, COPY_DST, UNIFORM, MAP_READ } = GPUBufferUsage;
    const alloc = (size, usage, data) => {
      const b = device.createBuffer({ size, usage });
      buffers.push(b);
      if (data) device.queue.writeBuffer(b, 0, data);
      return b;
    };
    const input = new Float32Array(28 * 64 * 4);
    let index = 0;
    for (let i = 0; i < 8; i++)
      for (let j = i + 1; j < 8; j++)
        for (let v = 0; v < 64; v++)
          input.set(
            [0, 1, 2]
              .map((k) => (((v >> (k * 2)) & 3) - 1.5) * 0.54)
              .concat(i * 8 + j),
            index++ * 4,
          );
    const params = new Float32Array(12);
    params[6] = 1 / 1920;
    const size = input.byteLength + 128;
    const out = alloc(size, STORAGE | COPY_SRC),
      read = alloc(size, MAP_READ | COPY_DST);
    const bindings = [
      alloc(input.byteLength, STORAGE | COPY_DST, input),
      alloc(48, UNIFORM | COPY_DST, params),
      out,
    ];
    const group = device.createBindGroup({
      layout: pipe.getBindGroupLayout(0),
      entries: [2, 5, 10].map((binding, i) => ({
        binding,
        resource: { buffer: bindings[i] },
      })),
    });
    const enc = device.createCommandEncoder(),
      pass = enc.beginComputePass();
    pass.setPipeline(pipe);
    pass.setBindGroup(0, group);
    pass.dispatchWorkgroups(28);
    pass.end();
    enc.copyBufferToBuffer(out, 0, read, 0, size);
    device.queue.submit([enc.finish()]);
    await read.mapAsync(GPUMapMode.READ);
    try {
      const data = new Float32Array(read.getMappedRange());
      return {
        ...auditGeometry(input, data.subarray(0, -8)),
        proxy: auditProxyControl(data.slice(-8)),
      };
    } finally {
      read.unmap();
    }
  } finally {
    for (const b of buffers) b.destroy();
    device.destroy();
  }
}

async function worldProof(
  { layout = "rack", reference = false } = {},
  capture = false,
  omit = false,
) {
  if (typeof reference !== "boolean" || !["rack", "dense"].includes(layout))
    throw new RangeError("Invalid shared scene");
  const report = await fragmentRun(
    "combined",
    reference,
    true,
    "clipped",
    capture,
    true,
    { layout, omit },
  );
  const { world } = report;
  const first = world.pairs.find(
    (p) => p.a >= 1000 && p.a <= 1001 && p.b >= 1002,
  );
  const relay = world.pairs.find(
    (p) =>
      p.a >= 1002 &&
      p.step > first?.step &&
      (p.a === first.b || p.b === first.b),
  );
  if (
    !first ||
    !relay ||
    world.steps !== 7680 ||
    !world.pairs.some(
      (p) => p.a === 1000 && p.b === 1001 && p.step < first.step,
    )
  )
    throw Error("Missing shared transfer " + JSON.stringify(world));
  world.firstFrame = Math.ceil(first.step / 32);
  world.firstRackFrame = Math.ceil(
    world.pairs.find((p) => p.b >= 1002).step / 32,
  );
  world.fragmentPairs = world.pairs.filter(
    (p) => p.a >= 282 && p.a <= 289,
  ).length;
  world.relayFrame = Math.ceil(relay.step / 32);
  world.rigidPairCount = world.pairs.filter((p) => p.a >= 1000).length;
  world.rackPairCount = world.pairs.filter((p) => p.a >= 1002).length;
  const count = world.pairs.reduce(
    (sum, p) => sum + (p.a >= 1000 ? p.hits : 0),
    0,
  );
  if (count !== report.trace.at(-1).rigidPairs)
    throw Error("Lost pair impulses");
  world.relay = [first.a, first.b, relay.a === first.b ? relay.b : relay.a];
  return verifyClippedReport({
    ...report,
    mode: "shared-world",
    response: "clipped",
  });
}
export async function captureC5SharedWorld(options) {
  const { recording, trace, ...audit } = await worldProof(options, true);
  return { ...recording, mode: audit.mode, audit };
}
export async function benchmarkC5SharedWorld({
  layout = "rack",
  reference = false,
  onProgress,
} = {}) {
  if (onProgress !== undefined && typeof onProgress !== "function")
    throw new TypeError("Invalid progress callback");
  const proof = await worldProof({ layout, reference });
  return timeStrike(proof, onProgress, layout);
}
export async function verifyC5MissingContact() {
  try {
    await worldProof({}, false, true);
  } catch (e) {
    if (e.missingPair?.expected > 0 && e.missingPair.observed === 0)
      return e.missingPair;
    throw e;
  }
  throw Error("Missing contact escaped the shared-world oracle");
}
