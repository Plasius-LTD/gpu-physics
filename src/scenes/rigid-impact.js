import { rackAdvance, rackShader } from "./rack.js";
import { interiorBall } from "./fragment-contact.js";
import { partitions } from "./cabin-partitions.js";
import { releaseShader, contactShader, gatherShader } from "./cabin.js";
// Two solid spheres on a rough floor. Only the first lies in the shell sweep.
export function rigidSetup(mesh, miss) {
  if (mesh.cells.length > 256) throw Error("Rigid exchange capacity exceeded");
  mesh.miss = miss;
  const bodies = (mesh.balls = new Float32Array(64));
  for (const [i, x, r, z, m] of [
    [0, -1.5, 0.42, 1.19, 35],
    [1, -0.8, 0.32, 2.08, 12],
  ]) {
    bodies.set(
      [x, r, miss ? z + 10 : z, r, 0, 0, 0, m, 0, 0, 0, 0, 0, 0, 0, 1],
      32 * i,
    );
  }
  // Before the platen, the undeformed shell translates only along x.
  mesh.lead = 0;
  for (const i of [0, 32]) {
    if (
      mesh.cells.some(
        ({ p, r }) =>
          Math.hypot(p[1] - bodies[i + 1], p[2] - bodies[i + 2]) <=
          r + bodies[i + 3] + 1e-5,
      )
    )
      mesh.lead = Math.max(mesh.lead, mesh.wall - (bodies[i] - bodies[i + 3]));
  }
  const nodes = new Float32Array(mesh.nodes.length * 2);
  nodes.set(mesh.nodes);
  mesh.cells.forEach((b, i) =>
    nodes.set([...b.p, b.r], mesh.nodes.length + i * 4),
  );
  mesh.nodes = nodes;
}

// The neck uses the gradient of the interior angle at the chest.
// Recompute from the same frozen pose in all three incident lanes.
function neckShader({ head, chest, pelvis, rest, cabin }) {
  return `
fn neckImpulse(i:u32)->vec3f{
 const h=${head}u;const c=${chest}u;const p=${pelvis}u;
 if(i!=h&&i!=c&&i!=p){return vec3f(0);}
 // Uniform translation is exactly at rest in the carrier frame. Avoid
 // injecting a torque from the f32 atan2 and f64 rest angle difference.
 if(all(state[h].d.xyz==state[c].d.xyz)&&all(state[p].d.xyz==state[c].d.xyz)&&
    all(state[h].v.xyz==state[c].v.xyz)&&all(state[p].v.xyz==state[c].v.xyz)){return vec3f(0);}
 let centre=nodes[u.cells+c].xyz+state[c].d.xyz;
 let a=nodes[u.cells+h].xyz+state[h].d.xyz-centre;
 let b=nodes[u.cells+p].xyz+state[p].d.xyz-centre;
 let normal=cross(a,b);
 let n=normal/max(length(normal),1e-8);
 let gh=cross(a,n)/max(dot(a,a),1e-8);
 let gp=cross(n,b)/max(dot(b,b),1e-8);
 let gc= -(gh+gp);
 let rate=dot(gh,state[h].v.xyz)+dot(gp,state[p].v.xyz)+dot(gc,state[c].v.xyz);
 let angle=atan2(length(normal),dot(a,b));
 let gradient=select(select(gc,gp,i==p),gh,i==h);
 return gradient*((${cabin ? "1300." : "480."}*(angle-${rest})+${cabin ? "11." : "8."}*rate)*u.dt);
}
`;
}
export const rigidShader = (legacy, rig) => /* wgsl */ `
struct Ball {
 p:vec4f,v:vec4f,spin:vec4f,q:vec4f,
 externalJ:vec4f,events:vec4f,angularJ:vec4f,travel:vec4f,
}
@group(0) @binding(9) var<storage,read_write> balls:array<Ball>;
${rig?.cabin?.fused ? "var<workgroup> kick:array<vec4f,242>;" : "@group(0) @binding(10) var<storage,read_write> kick:array<vec4f>;"}
var<workgroup> primary:array<vec4f,256>;
var<workgroup> secondary:array<vec4f,256>;
var<workgroup> depths:array<vec2f,256>;

${
  legacy
    ? `// Central normal`
    : `@group(0) @binding(11) var<storage,read_write> ledger:array<vec2f>;
var<workgroup> touched:atomic<u32>;
var<workgroup> reduce:u32;
// Central normal`
} impulse on b. Fourth component is the sampled overlap.
fn collide(p:vec4f,v:vec4f,b:Ball)->vec4f{
 let delta=b.p.xyz-p.xyz;let extent=b.p.w+p.w;
 if(dot(delta,delta)>=extent*extent){return vec4f(0);}
 let dist=length(delta);let n=delta/max(dist,1e-7);
 let depth=extent-dist;
 let rate=dot(b.v.xyz-v.xyz,n);
 let impulse=max(0.0,.15*depth/u.dt-rate)/(1.0/v.w+1.0/b.v.w);
 return vec4f(impulse*n,depth);
}

${
  rig?.cabin?.strike
    ? `fn fragmentBall(i:u32,p:vec4f,v:vec4f,b:Ball)->vec4f{
 if(i<firstChild){return collide(p,v,b);}
 let bits=i-firstChild;
 let signAxis=select(vec3f(-1.),vec3f(1.),(vec3u(bits)&vec3u(1u,2u,4u))!=vec3u(0u));
 let fromCentre=b.p.xyz-p.xyz+signAxis*p.w;
 let local=max(signAxis*fromCentre,vec3f(0));
 let projection=local*min(1.,(2.*p.w)/max(length(local),1e-8));
 let delta=fromCentre-signAxis*projection;
 if(dot(delta,delta)>=b.p.w*b.p.w){return vec4f(0);}
 let dist=length(delta);${
   rig.cabin.clipped
     ? `var n=delta/max(dist,1e-7);
 var depth=b.p.w-dist;${interiorBall}`
     : `let n=delta/max(dist,1e-7);
 let depth=b.p.w-dist;`
 }
 let rate=dot(b.v.xyz-v.xyz,n);
 let impulse=max(0.0,.15*depth/u.dt-rate)/(1.0/v.w+1.0/b.v.w);
 return vec4f(impulse*n,depth);
}

`
    : ""
}fn roll(old:Ball,total:vec4f,pair:vec4f,${
  legacy
    ? `depth:f32)->Ball{`
    : `depth:f32,slot:u32)->Ball{
 ledger[slot]=vec2f(0);`
}
 var b=old;
 // At exact rest the floor reaction cancels weight. No time-dependent wake.
 if(old.p.y==old.p.w && all(old.v.xyz==vec3f(0)) && all(old.spin.xyz==vec3f(0)) && total.w==0. && pair.w==0. && depth==0.){return old;}
 let m=b.v.w;let r=b.p.w;let inertia=.4*m*r*r;
 var v=b.v.xyz+(total.xyz+pair.xyz)/m;
 var w=b.spin.xyz;
 var outside=vec3f(0,-9.81*m*u.dt,0);
 v+=outside/m;
 var p=b.p.xyz+v*u.dt;
 if(p.x+r>u.wall){
  outside.x-=m*max(0.0,v.x);v.x=min(v.x,0.0);p.x=u.wall-r;
 }
 if(p.y<=r){
  let normal=max(-m*v.y,0.0);
  p.y=r;v.y=max(v.y,0.0);
  let lever=vec3f(0,-r,0);
  let slip=v+cross(w,lever);
  let tangent= -vec3f(slip.x,0,slip.z)*min(m/3.5,.38*normal/max(length(slip),1e-8));
  let torqueJ=cross(lever,tangent);
  ${
    legacy
      ? `v+=tangent/m;w+=torqueJ/inertia;`
      : `v+=tangent/m;
  // Retain fine impulses separately. High terms are exact binary grid
  // multiples throughout the fixture. Log raw ground forces independently.
  ledger[slot]=tangent.xz;
  let delta=torqueJ.xz+b.travel.zw;
  let high=round(delta*4096.)/4096.;
  let fine=delta-high;
  b.travel=vec4f(b.travel.xy,fine);`
  }
  outside+=tangent+vec3f(0,normal,0);
  ${
    legacy
      ? `b.angularJ+=vec4f(torqueJ,length(tangent));`
      : `b.angularJ+=vec4f(high.x,0.,high.y,length(tangent));
  w=(b.angularJ.xyz+vec3f(fine.x,0.,fine.y))/inertia;`
  }
  if(length(tangent)>0.0){b.externalJ.w+=1.0;}
 }
 let q=b.q;
 b.q=normalize(q+.5*u.dt*vec4f(w*q.w+cross(w,q.xyz),-dot(w,q.xyz)));
 b.p=vec4f(p,r);b.v=vec4f(v,m);b.spin=vec4f(w,max(b.spin.w,length(v)));
 b.externalJ+=vec4f(outside,0);
 b.events+=vec4f(total.w,select(0.,1.,dot(pair.xyz,pair.xyz)>0.),0,0);
 b.events.z=max(b.events.z,max(depth,pair.w));b.events.w=max(b.events.w,length(w));
 b.travel.x+=length(w)*u.dt;
 b.travel.y=max(b.travel.y,length(b.q.xyz));
 return b;
}

${rig?.cabin?.rack ? rackShader(rig.cabin.rack) : ""}${rig ? neckShader(rig) : ""}${rig?.cabin ? contactShader(rig.cabin) : ""}${
  rig?.cabin?.partitioned
    ? partitions(rig.cabin.grid)
    : `// One frozen read per endpoint, then reduce only the impulses on each sphere.
// A single 256-lane group owns the complete independent shell.
@compute @workgroup_size(256) fn exchange(@builtin(local_invocation_index) i:u32${rig?.cabin?.grid ? ",@builtin(workgroup_id) group:vec3u" : ""}){${rig?.cabin?.grid ? "replica=group.y;" : ""}
${rig?.cabin ? releaseShader(rig.cabin) : ""} let a=balls[0];let b=balls[1];
 var ca=vec4f(0);var cb=vec4f(0);
${rig?.cabin ? " if(i<u.cells){kick[i]=vec4f(0);}" : ""} if(i<u.cells${rig?.cabin ? "&&live(i)" : ""}){
  let shift=u.speed*((pose[0].z+state[i].v.w)*u.dt);
  let rest=nodes[u.cells+i];
  let p=rest+vec4f(state[i].d.xyz+vec3f(shift,0,0),0);
  let v=vec4f(state[i].v.xyz+vec3f(u.speed,0,0),nodes[i].y);
  ${
    legacy
      ? `ca=collide(p,v,a);cb=collide(p,v,b);`
      : `if(u.full!=0u || all(abs(p.xyz-a.p.xyz)<=vec3f(p.w+a.p.w+1e-5))){ca=${rig?.cabin?.strike ? "fragmentBall(i," : "collide("}p,v,a);}
  if(u.full!=0u || all(abs(p.xyz-b.p.xyz)<=vec3f(p.w+b.p.w+1e-5))){cb=${rig?.cabin?.strike ? "fragmentBall(i," : "collide("}p,v,b);}
  if(ca.w>0. || cb.w>0.){atomicStore(&touched,1u);}`
  }
  depths[i]=vec2f(ca.w,cb.w);
  ca.w=select(0.,1.,dot(ca.xyz,ca.xyz)>0.);
  cb.w=select(0.,1.,dot(cb.xyz,cb.xyz)>0.);
  kick[i]=ca+cb;${rig?.cabin?.rack ? "kick[i]+=rackContact(i,p,v);" : ""}${rig?.cabin ? "kick[i]+=vec4f(localContacts(i),0.);" : ""}${rig ? "kick[i]+=vec4f(neckImpulse(i),0);" : ""}
 }
${rig?.cabin ? gatherShader + (rig.cabin.clipped ? "if(i==0u){ledger[99].y=bitcast<f32>(0x30000000u|atomicLoad(&pairBits));}" : "") : ""} primary[i]=ca;secondary[i]=cb;
 storageBarrier();
${
  legacy
    ? ` for(var stride=128u;`
    : ` workgroupBarrier();
 if(i==0u){reduce=atomicLoad(&touched);}
 let needed=workgroupUniformLoad(&reduce)!=0u || u.full!=0u;
 if(needed){
 for(var stride=128u;`
}stride>0u;stride>>=1u){
  workgroupBarrier();
  if(i<stride){
   primary[i]+=primary[i+stride];secondary[i]+=secondary[i+stride];
   depths[i]=max(depths[i],depths[i+stride]);
  }
 }
${
  rig?.cabin?.rack
    ? " }" + rackAdvance(rig.cabin.fused)
    : `${
        legacy
          ? ` if(i==0u){
  let pair=`
          : ` }
${rig?.cabin?.dual ? " workgroupBarrier();\n if(i<2u){" : " if(i==0u){"}
  let slot=u32(state[0].v.w)%32u;
${
  rig?.cabin?.clock
    ? `  // The grid uses pose.z=0 throughout. All contact readers finished
  // before the storage barrier. Publish the completed frame in lane zero.
  if(i==0u && slot==31u){
   let end=state[0].v.w+1.;
   pose[0]=vec4f(end,u.speed*(end*u.dt),0.,end);
  }
`
    : ""
}  ${rig?.cabin?.dual ? "if(i==0u){" : ""}ledger[64u+slot]=vec2f(select(0.,1.,needed),1.);${rig?.cabin?.dual ? "}" : ""}
  let pair=`
      }collide(a.p,a.v,b);
${
  rig?.cabin?.dual
    ? `  var old=a;var total=primary[0];var impulse=vec4f(-pair.xyz,pair.w);
  if(i==1u){old=b;total=secondary[0];impulse=pair;}
  balls[i]=roll(old,total,impulse,depths[0][i],slot+32u*i);`
    : `  balls[0]=roll(a,primary[0],vec4f(-pair.xyz,pair.w),${legacy ? `depths[0].x);` : `depths[0].x,slot);`}
  balls[1]=roll(b,secondary[0],pair,${legacy ? `depths[0].y);` : `depths[0].y,slot+32u);`}`
}
 }${
   rig?.cabin?.fused
     ? `
 // All contacts read a frozen shell. Every kick and ball update must
 // be visible before any lane can move its own cell.
 storageBarrier();
 workgroupBarrier();
 advance(vec3u(i,0u,0u));`
     : ""
 }
}`
}
`
}`;
export const floorShader = /* wgsl */ `
 let rest=nodes[u.cells+i];
 if(rest.y+offset.y<rest.w){
  offset.y=rest.w-rest.y;
  state[id].padding.x+=cell.y*max(0.,-vel.y);
  vel.y=max(0.,vel.y);
 }
 state[id].padding.y+=kick[i].w;
`;

export function auditRigid(
  data,
  momentum,
  witness,
  miss,
  ticks,
  ledger,
  strike = false,
  extra = 0,
) {
  let energy = 0;
  const fields = {};
  let pairs = 0,
    active = 0,
    peak = 0;
  for (let index = 0; index < 2 + extra; index++) {
    const name = index === 0 ? "primary" : "secondary";
    const b = data.subarray(index * 32, index * 32 + 32);
    const r = b[3],
      m = b[7],
      inertia = 0.4 * m * r * r;
    if (
      !(m > 0 && r > 0) ||
      b[1] < r - 1e-5 ||
      b[0] + r > 3.50001 ||
      b[22] > 0.025
    )
      throw Error("Rigid overlap");
    if (Math.abs(Math.hypot(...b.slice(12, 16)) - 1) > 1e-5)
      throw Error("Invalid orientation");
    let worst = 0;
    if (ledger) {
      // Reconstruct r cross J independently in double precision, over the
      // mapped replay only. The resident final bytes must match that replay.
      const start =
        64 + 32 * extra + (index < 2 ? index * 64 : 248 + 64 * (index - 2));
      for (let j = start; j < start + 64; j += 2) {
        ledger.sum[index * 3] -= r * data[j + 1];
        ledger.sum[index * 3 + 2] += r * data[j];
      }
    }
    for (let k = 0; k < 3; k++) {
      const residual = checkTorque(
        b,
        name,
        ticks,
        k,
        ledger?.sum[index * 3 + k] ?? null,
      );
      worst = Math.max(worst, residual);
      momentum[k] += m * b[4 + k] - b[16 + k];
      energy += 0.5 * (m * b[4 + k] ** 2 + inertia * b[8 + k] ** 2);
    }
    if (index < 2) fields[name + "TorqueError"] = worst;
    energy += 9.81 * m * (b[1] - r);
    witness -= b[20];
    pairs += b[21];
    peak = Math.max(peak, b[22]);
    if (b[11] > 0) active++;
    if (index >= 2) continue;
    if (miss && (b[11] || b[20] || b[21] || b[23]))
      throw Error("Unexpected transfer");
    if (
      !miss &&
      ticks === 480 &&
      !(
        b[11] > 0.1 &&
        b[19] > 0 &&
        b[21] > 0 &&
        b[23] > 0.1 &&
        b[28] > 0.1 &&
        b[29] > 0.01 &&
        (index && !strike ? b[20] === 0 : b[20] > 0)
      )
    )
      throw Error("Missing transfer " + JSON.stringify([...b]));
    for (const [i, field] of [
      [0, "X"],
      [1, "Y"],
      [2, "Z"],
      [11, "SpeedPeak"],
      [19, "FloorImpulses"],
      [20, "ShellHits"],
      [21, "PairHits"],
      [22, "Depth"],
      [23, "SpinPeak"],
      [28, "AngleTravel"],
    ])
      fields[name + field] = b[i];
  }
  if (extra)
    Object.assign(fields, {
      rigidPairs: pairs / 2,
      awakened: active,
      rigidDepth: peak,
    });
  if (witness !== 0 || (extra ? pairs % 2 !== 0 : data[21] !== data[53]))
    throw Error("Nonreciprocal rigid transfer");
  return { energy, fields };
}

// A single floor contact. Reconstruct the angular impulse from linear
// velocity alone, independently of stored torque and the friction journal.
export function auditFloor(b, initial, tangent) {
  const m = b[7],
    r = b[3],
    vx = b[4],
    omega = b[10];
  const impulse = m * (vx - initial),
    cap = (0.38 * m * 9.81) / 1920;
  const uncapped = (m * Math.abs(initial)) / 3.5 <= cap;
  const expected =
    -Math.sign(initial) * Math.min(cap, (m * Math.abs(initial)) / 3.5);
  const slip = vx + r * omega;
  const residual = 0.4 * m * r * r * omega - r * impulse;
  const result = {
    initial,
    vx,
    omega,
    uncapped,
    impulse,
    tangent,
    cap,
    slip,
    residual,
  };
  if (
    !b.every(Number.isFinite) ||
    !Number.isFinite(tangent) ||
    m !== 35 ||
    r !== Math.fround(0.42) ||
    Math.abs(impulse - expected) > 5e-6 ||
    Math.abs(tangent - impulse) > 5e-6 ||
    Math.abs(residual) > 5e-6 ||
    b[8] !== 0 ||
    b[9] !== 0 ||
    b[6] !== 0 ||
    b[5] !== 0 ||
    (uncapped
      ? Math.abs(vx - (5 * initial) / 7) > 1e-7 ||
        Math.abs(omega + (5 * initial) / (7 * r)) > 1e-7
      : !(slip * initial > 0 && Math.abs(slip) < Math.abs(initial)))
  )
    throw Error("Invalid floor impulse " + JSON.stringify(result));
  return result;
}

export function checkTorque(b, name, ticks, k, independent) {
  const inertia = 0.4 * b[7] * b[3] * b[3];
  const omega = b[8 + k],
    actual = inertia * omega;
  const stored = b[24 + k] + (k === 0 ? b[30] : k === 2 ? b[31] : 0);

  const residual = Math.max(
    Math.abs(actual - stored),
    independent === null
      ? 0
      : Math.max(
          Math.abs(actual - independent),
          Math.abs(stored - independent),
        ),
  );
  if (residual > 1e-3)
    throw Error(
      "Ground torque imbalance " +
        JSON.stringify({
          body: name,
          ticks,
          substep: ticks * 16,
          axis: k,
          inertia,
          omega,
          actual,
          stored,
          independent,
          residual,
          frictionEvents: b[19],
          absoluteTangent: b[27],
        }),
    );
  return residual;
}
