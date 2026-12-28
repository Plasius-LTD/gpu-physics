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
  mesh.lead = mesh.wall - (bodies[0] - bodies[3]);
  const nodes = new Float32Array(mesh.nodes.length * 2);
  nodes.set(mesh.nodes);
  mesh.cells.forEach((b, i) =>
    nodes.set([...b.p, b.r], mesh.nodes.length + i * 4),
  );
  mesh.nodes = nodes;
}

export const rigidShader = /* wgsl */ `
struct Ball {
 p:vec4f,v:vec4f,spin:vec4f,q:vec4f,
 externalJ:vec4f,events:vec4f,angularJ:vec4f,travel:vec4f,
}
@group(0) @binding(9) var<storage,read_write> balls:array<Ball>;
@group(0) @binding(10) var<storage,read_write> kick:array<vec4f>;
var<workgroup> primary:array<vec4f,256>;
var<workgroup> secondary:array<vec4f,256>;
var<workgroup> depths:array<vec2f,256>;

// Central normal impulse on b. Fourth component is the sampled overlap.
fn collide(p:vec4f,v:vec4f,b:Ball)->vec4f{
 let delta=b.p.xyz-p.xyz;let extent=b.p.w+p.w;
 if(dot(delta,delta)>=extent*extent){return vec4f(0);}
 let dist=length(delta);let n=delta/max(dist,1e-7);
 let depth=extent-dist;
 let rate=dot(b.v.xyz-v.xyz,n);
 let impulse=max(0.0,.15*depth/u.dt-rate)/(1.0/v.w+1.0/b.v.w);
 return vec4f(impulse*n,depth);
}

fn roll(old:Ball,total:vec4f,pair:vec4f,depth:f32)->Ball{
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
  v+=tangent/m;w+=torqueJ/inertia;
  outside+=tangent+vec3f(0,normal,0);
  b.angularJ+=vec4f(torqueJ,length(tangent));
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

// One frozen read per endpoint, then reduce only the impulses on each sphere.
// A single 256-lane group owns the complete independent shell.
@compute @workgroup_size(256) fn exchange(@builtin(local_invocation_index) i:u32){
 let a=balls[0];let b=balls[1];
 var ca=vec4f(0);var cb=vec4f(0);
 if(i<u.cells){
  let shift=u.speed*((pose[0].z+state[i].v.w)*u.dt);
  let rest=nodes[u.cells+i];
  let p=rest+vec4f(state[i].d.xyz+vec3f(shift,0,0),0);
  let v=vec4f(state[i].v.xyz+vec3f(u.speed,0,0),nodes[i].y);
  ca=collide(p,v,a);cb=collide(p,v,b);
  depths[i]=vec2f(ca.w,cb.w);
  ca.w=select(0.,1.,dot(ca.xyz,ca.xyz)>0.);
  cb.w=select(0.,1.,dot(cb.xyz,cb.xyz)>0.);
  kick[i]=ca+cb;
 }
 primary[i]=ca;secondary[i]=cb;
 storageBarrier();
 for(var stride=128u;stride>0u;stride>>=1u){
  workgroupBarrier();
  if(i<stride){
   primary[i]+=primary[i+stride];secondary[i]+=secondary[i+stride];
   depths[i]=max(depths[i],depths[i+stride]);
  }
 }
 if(i==0u){
  let pair=collide(a.p,a.v,b);
  balls[0]=roll(a,primary[0],vec4f(-pair.xyz,pair.w),depths[0].x);
  balls[1]=roll(b,secondary[0],pair,depths[0].y);
 }
}
`;
export const floorShader = /* wgsl */ `
 let rest=nodes[u.cells+i];
 if(rest.y+offset.y<rest.w){
  offset.y=rest.w-rest.y;
  state[id].padding.x+=cell.y*max(0.,-vel.y);
  vel.y=max(0.,vel.y);
 }
 state[id].padding.y+=kick[i].w;
`;

export function auditRigid(data, momentum, witness, miss, ticks) {
  let energy = 0;
  const fields = {};
  for (const [index, name] of ["primary", "secondary"].entries()) {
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
    for (let k = 0; k < 3; k++) {
      if (Math.abs(inertia * b[8 + k] - b[24 + k]) > 1e-3)
        throw Error("Ground torque imbalance");
      momentum[k] += m * b[4 + k] - b[16 + k];
      energy += 0.5 * (m * b[4 + k] ** 2 + inertia * b[8 + k] ** 2);
    }
    energy += 9.81 * m * (b[1] - r);
    witness -= b[20];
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
        (index ? b[20] === 0 : b[20] > 0)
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
  if (witness !== 0 || data[21] !== data[53])
    throw Error("Nonreciprocal rigid transfer");
  return { energy, fields };
}
