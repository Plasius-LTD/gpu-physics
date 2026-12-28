import {
  octantContact,
  clippedPairs,
  clippedContact,
  supportedImpulse,
  siblingImpulse,
} from "./fragment-contact.js";
// Opt-in extension of the supported seat benchmark. Never alter its source scene.
export function cabinSetup(s, occupant, { split }) {
  const target = s.subdivision[5],
    b = s.particles[target.parent];
  for (const id of Object.values(s.nodes)) occupant.add(id);

  for (const e of s.bonds)
    if (e.kind === 4 && (!occupant.has(e.a) || !occupant.has(e.b))) e.k = 0.6;
  for (const [i, id] of target.children.entries()) {
    const c = s.particles[id];
    c.p = b.p.map((v, j) => v + ((i >> j) & 1 ? 1 : -1) * c.r);
  }
  // Elastic diagonal stays give the limbs resistance to bending.
  for (const {
    ids: [a, , c],
  } of s.angles) {
    if (
      !s.bonds.some((e) => (e.a === a && e.b === c) || (e.a === c && e.b === a))
    )
      s.bonds.push({ a, b: c, k: 0.45, kind: 4, limit: 0 });
  }
  const extras = new Set([...s.wheels, ...target.children]);
  return {
    extras,
    resolve(ids) {
      const map = (i) => ids.get(i);
      return {
        split,
        parent: map(target.parent),
        front: b.p[0] + b.r,
        first: map(target.children[0]),
        wheels: s.wheels.map(map),
        start: map(s.nodes.pelvis),
        capsules: s.dummyLinks.map(([a, b, r]) => [map(a), map(b), r]),
        planes: s.cabin,
        angles: s.angles.map((x) => ({ ...x, ids: x.ids.map(map) })),
      };
    },
  };
}

export function fractureCode({ parent, first, front, split, grid }) {
  return `
const parentId=${parent}u;
const firstChild=${first}u;
fn breaking()->bool{
 let v=state[parentId].v.x+u.speed;
 let x=${front}+state[parentId].d.x+u.speed*((pose[0].z+state[parentId].v.w)*u.dt);
 return ${split}${grid ? " && (u.pad.x & (1u<<replica))!=0u" : ""} && v>=5.0 && x+u.dt*v>=u.wall;
}
fn live(i:u32)->bool{
 return (i!=parentId&&i<firstChild)||select(state[i].d.w==0.,state[i].d.w>0.,i>=firstChild);
}
`;
}

export const releaseShader = ({ sparse, masked }) => `
 if(i==0u && state[parentId].d.w==0. && breaking()){
   let d=state[parentId].d.xyz;let v=state[parentId].v;
   state[parentId].d.w= -(pose[0].z+v.w+1.);
   for(var j=firstChild;j<u.cells;j++){
    state[j].d=vec4f(d,1.);state[j].v=v;
    let slot=100u+3u*(j-firstChild);
    ledger[slot]=state[j].d.xy;
    ledger[slot+1u]=vec2f(state[j].d.z,state[j].v.x);
    ledger[slot+2u]=state[j].v.yz;
   }
 }
 storageBarrier();
${
  sparse || masked
    ? ` if(u.full==0u && i<111u){markBins(i/3u,i%3u);}
`
    : ` if(i==0u){
   var lo=vec3f(1e20);var hi= -lo;
   for(var j=person;j<person+15u;j++){
    let c=centre(j);let r=vec3f(radius(j)+.0001);
    lo=min(lo,c-r);hi=max(hi,c+r);
   }
   nearMin=lo;nearMax=hi;
 }
`
} workgroupBarrier();
`;

export function contactShader({
  start,
  first,
  capsules,
  unconstrained,
  sparse,
  masked,
  octants,
  supported,
  siblings,
  clipped,
  partitioned,
}) {
  const target = partitioned ? "transfer." : "";
  const index = (i) => (partitioned ? "sourceOf(" + i + ")" : i);
  return `
${clipped ? clippedPairs : ""}const person=${start}u;
const links=array<vec3f,14>(${capsules.map(([a, b, r]) => "vec3f(" + a + ".," + b + ".," + r + ")").join(",")});
${
  sparse || masked
    ? `// Three axes, two bitsets per bin. Wrapped bins add only false positives.
var<workgroup> bins:array<atomic<u32>,384>;
fn cellBin(x:f32)->i32{return i32(floor(x*8.));}
fn markBins(shape:u32,axis:u32){
 let child=shape>=29u;
 if(child&&state[parentId].d.w==0.){return;}
 var a=person+shape;var b=a;var r=0.;
 if(child){a=firstChild+shape-29u;b=a;r=radius(a);}
 else if(shape>=15u){let link=links[shape-15u];a=u32(link.x);b=u32(link.y);r=link.z;}
 else{r=radius(a);}
 let p=centre(a)[axis];let q=centre(b)[axis];
 let margin=r+select(.2091,.4001,child);
 let lo=cellBin(min(p,q)-margin);let hi=min(lo+63,cellBin(max(p,q)+margin));
 let base=axis*64u+select(0u,192u,child);
 let bit=1u<<select(shape,shape-29u,child);
 for(var j=lo;j<=hi;j++){atomicOr(&bins[base+(u32(j)&63u)],bit);}
}
fn mask(p:vec3f,base:u32)->u32{
 let v=vec3u(vec3i(floor(p*8.)))&vec3u(63u);
 return atomicLoad(&bins[base+v.x])&atomicLoad(&bins[base+64u+v.y])&atomicLoad(&bins[base+128u+v.z]);
}
`
    : `var<workgroup> nearMin:vec3f;
var<workgroup> nearMax:vec3f;
`
}${
    partitioned
      ? ""
      : `var<workgroup> reaction:array<atomic<i32>,69>;
var<workgroup> counts:array<atomic<u32>,7>;
`
  }fn centre(i:u32)->vec3f{return nodes[u.cells+i].xyz+state[${index("i")}].d.xyz;}
fn radius(i:u32)->f32{return nodes[u.cells+i].w;}
fn send(i:u32,j:vec3f){
 let base=3u*select(i-person,15u+i-firstChild,i>=firstChild);
 let q=vec3i(round(j*1048576.));
 for(var k=0u;k<3u;k++){atomicAdd(&${target}reaction[base+k],q[k]);}
}
fn receive(i:u32)->vec3f{
 let j=3u*select(i-person,15u+i-firstChild,i>=firstChild);
 return vec3f(f32(atomicLoad(&${target}reaction[j])),f32(atomicLoad(&${target}reaction[j+1u])),f32(atomicLoad(&${target}reaction[j+2u])))/1048576.;
}
// Each voxel lane owns its contact with a segment. Barycentric endpoint
// weights preserve the line of action. Integer sums are scheduling independent.
fn pointContact(i:u32,a:u32,b:u32,r:f32,kind:u32)->vec3f{
 let x=centre(i);let p=centre(a);let q=centre(b);
 let extent=r+radius(i);
 if(u.full==0u && (any(x<min(p,q)-vec3f(extent+.00001))||any(x>max(p,q)+vec3f(extent+.00001)))){return vec3f(0);}
 let line=q-p;let t=clamp(dot(x-p,line)/max(1e-8,dot(line,line)),0.,1.);
 if(kind==1u&&(t<=0.||t>=1.)){return vec3f(0);}
${
  octants
    ? clipped
      ? clippedContact
      : octantContact
    : ` let delta=p+t*line-x;
 if(dot(delta,delta)>=extent*extent){return vec3f(0);}
 let dist=length(delta);let n=delta/max(dist,1e-7);
 let depth=extent-dist;
`
} atomicMax(&${target}counts[3u+kind],bitcast<u32>(depth));
 let v=mix(state[${index("a")}].v.xyz,state[${index("b")}].v.xyz,t)-state[${index("i")}].v.xyz;
 let inv=1./nodes[i].y+(1.-t)*(1.-t)/nodes[a].y+t*t/nodes[b].y;
${
  supported
    ? supportedImpulse + (siblings ? siblingImpulse : "")
    : unconstrained && !sparse
      ? ` let j=.7*max(0.,select(.18,.35,kind==2u)*depth/u.dt-dot(v,n))/inv;
`
      : ` var j=.7*max(0.,select(.18,.35,kind==2u)*depth/u.dt-dot(v,n))/inv;
 if(${!unconstrained}&&kind==2u&&i<firstChild){
  // A child against the platen cannot absorb another forward impulse.
  // Eliminate only the constrained directions of its inverse mass.
  let shift=u.speed*((pose[0].z+state[i].v.w)*u.dt);
  let wall=n.x>0. && p.x+shift+r>=u.wall-.00002;
  let ground=n.y<0. && p.y<=r+.00002;
  let free=vec3f(select(n.x,0.,wall),select(n.y,0.,ground),n.z);
  let effective=1./nodes[i].y+dot(free,free)/nodes[a].y;
  if(wall||ground){j=.7*max(0.,min(3.,.25*depth/u.dt)-dot(v,n))/max(effective,.35*inv);}
 }
`
} if(j<=0.){return vec3f(0);}
 atomicAdd(&${target}counts[kind],1u);
 let f=n*j;
 send(a,f*(1.-t));if(a!=b){send(b,f*t);}
 return f;
}
fn localContacts(i:u32)->vec3f{
 var sum=vec3f(0);
${
  sparse || masked
    ? ` let p=centre(i);
 if(i<191u||i>=firstChild){
  var m=select(mask(p,0u),0x1fffffffu,u.full!=0u);
  if(m!=0u){atomicAdd(&${target}counts[6],1u);}
  while(m!=0u){
   let j=firstTrailingBit(m);m=m&(m-1u);
   if(j<15u){sum+=pointContact(i,person+j,person+j,radius(person+j),0u);}
   else{let l=links[j-15u];sum+=pointContact(i,u32(l.x),u32(l.y),l.z,1u);}
  }
 }
 if(${partitioned ? "(state[parentId].d.w<0. || breaking())" : "state[parentId].d.w<0."} && (i<person||i>=person+15u)){
  var m=select(mask(p,192u),255u,u.full!=0u);
  while(m!=0u){let j=firstChild+firstTrailingBit(m);m=m&(m-1u);
   if(j>i){sum+=pointContact(i,j,j,radius(j),2u);}
  }
 }
`
    : ` // Every capsule radius is bounded by each endpoint radius.
 let p=centre(i);let extent=vec3f(radius(i));
 if((i<191u || i>=firstChild)&&(u.full!=0u||(all(p+extent>=${partitioned ? "low[0]" : "nearMin"})&&all(p-extent<=${partitioned ? "high[0]" : "nearMax"})))){
  atomicAdd(&${target}counts[6],1u);
  for(var j=person;j<person+15u;j++){sum+=pointContact(i,j,j,radius(j),0u);}
  for(var j=0u;j<14u;j++){let l=links[j];sum+=pointContact(i,u32(l.x),u32(l.y),l.z,1u);}
 }
 if(${partitioned ? "(state[parentId].d.w<0. || breaking())" : "state[parentId].d.w<0."} && (i<person||i>=person+15u)){
  for(var j=max(firstChild,i+1u);j<u.cells;j++){sum+=pointContact(i,j,j,radius(j),2u);}
 }
`
} return sum;
}
`;
}

export const gatherShader = `
 workgroupBarrier();
 if((i>=person&&i<person+15u)||(i>=firstChild&&i<u.cells)){
  kick[i]-=vec4f(receive(i),0.);
 }
 if(i==0u){ledger[99]+=vec2f(f32(atomicLoad(&counts[6])),0.);}
 if(i<3u){
  let prev=ledger[96u+i];
  ledger[96u+i]=vec2f(prev.x+f32(atomicLoad(&counts[i])),max(prev.y,bitcast<f32>(atomicLoad(&counts[i+3u]))));
 }
`;

export function rollingShader({ wheels }) {
  return `
 let rest=nodes[u.cells+i];
 if(rest.y+offset.y<rest.w){
  offset.y=rest.w-rest.y;
  let normal=cell.y*max(0.,-vel.y);
  state[id].padding.x+=normal;
  vel.y=max(0.,vel.y);
  if(i>=${wheels[0]}u && i<=${wheels[3]}u){
   let tangent=vec2f(state[id].history[6],state[id].history[7]);
   let slip=vel.xz+2.5*tangent/cell.y;
   let j= -slip*min(cell.y/3.5,.55*normal/max(length(slip),1e-8));
   vel+=vec3f(j.x,0.,j.y)/cell.y;
   state[id].history[6]+=j.x;state[id].history[7]+=j.y;
   state[id].history[8]+=1.;
  }
 }
 // Wheel nodes have exactly four structural links. Slots 6–13 store
 // friction impulse, support count, unit orientation and angular travel.
 if(i>=${wheels[0]}u && i<=${wheels[3]}u){
  let omega=vec3f(-2.5*state[i].history[7]/cell.y,0.,2.5*state[i].history[6]/cell.y-u.speed)/rest.w;
  var q=vec4f(state[i].history[9],state[i].history[10],state[i].history[11],state[i].history[12]);
  if(count==1.){q.w=1.;}
  q=normalize(q+.5*u.dt*vec4f(omega*q.w+cross(omega,q.xyz),-dot(omega,q.xyz)));
  for(var k=0u;k<4u;k++){state[i].history[9u+k]=q[k];}
  state[i].history[13]+=length(omega)*u.dt;
 }
 state[id].padding.y+=kick[i].w;
`;
}

export function auditCabin(data, mesh, ticks, mass) {
  const {
    cells,
    rig: {
      cabin: { first, parent, start, planes: C, split, wheels, angles },
    },
  } = mesh;
  const point = (i) => cells[i].p.map((v, k) => v + data[32 * i + k]);
  const sub = (a, b) => a.map((v, k) => v - b[k]);
  const unit = (a) => a.map((v) => v / Math.hypot(...a));
  const dot = (a, b) => a.reduce((s, v, k) => s + v * b[k], 0);
  const cross = (a, b) =>
    a.map(
      (_, i) =>
        a[(i + 1) % 3] * b[(i + 2) % 3] - a[(i + 2) % 3] * b[(i + 1) % 3],
    );
  const axis = ([a, b]) => unit(sub(point(b), point(a)));
  const X = axis(C.axisX),
    Y = unit(cross(axis(C.axisZ), X)),
    Z = cross(X, Y);
  let escape = 0,
    angleError = 0,
    wheelTouches = 0,
    childWallHits = 0,
    wheelTravel = 0,
    wheelRadians = 0;
  for (const [i, n, d] of [
    [C.front, X, 1],
    [C.rear, X, -1],
    [C.roof, Y, 1],
    [C.floor, Y, -1],
    [C.right, Z, 1],
    [C.left, Z, -1],
  ]) {
    for (let j = start; j < start + 15; j++)
      escape = Math.max(
        escape,
        d * dot(sub(point(j), point(i)), n) + cells[j].r - cells[i].r,
      );
  }
  for (const {
    ids: [a, b, c],
    min,
    max,
  } of angles) {
    const deg =
      (Math.acos(
        Math.min(
          1,
          Math.max(
            -1,
            dot(unit(sub(point(a), point(b))), unit(sub(point(c), point(b)))),
          ),
        ),
      ) *
        180) /
      Math.PI;
    angleError = Math.max(angleError, min - deg, deg - max);
  }
  const release = -data[parent * 32 + 3];
  const massError = Math.abs(
    mass - cells.slice(0, first).reduce((s, b) => s + b.m, 0),
  );
  if (
    massError > 1e-6 ||
    release < 0 ||
    !Number.isInteger(release) ||
    release > ticks * 16 ||
    (!split && release)
  )
    throw Error("Invalid material ownership");
  for (let i = first; i < cells.length; i++) {
    if (data[i * 32 + 3] !== Number(release > 0))
      throw Error("Invalid octet activation");
    childWallHits += data[i * 32 + 9];
  }
  for (const i of wheels) {
    const q = data.subarray(32 * i + 21, 32 * i + 25);
    if (Math.abs(Math.hypot(...q) - 1) > 1e-5)
      throw Error("Invalid wheel orientation");
    wheelRadians += data[32 * i + 25];
    wheelTouches += data[32 * i + 20];
    wheelTravel += Math.hypot(data[32 * i + 18], data[32 * i + 19]);
  }
  const [hitNode, nodeDepth, caps, capDepth, hitsChild, kidDepth] = data.slice(
    -56,
    -50,
  );
  const finalCandidates = data.at(-50);
  let birthError = 0;
  if (release) {
    if (data[parent * 32 + 4] + 10 < 5) throw Error("Unloaded material split");
    for (let i = 0; i < 8; i++) {
      const born = data.subarray(
        data.length - 48 + i * 6,
        data.length - 42 + i * 6,
      );
      for (let k = 0; k < 6; k++)
        birthError = Math.max(
          birthError,
          Math.abs(born[k] - data[parent * 32 + k + (k >= 3 ? 1 : 0)]),
        );
    }
    if (birthError !== 0) throw Error("Child birth changed pose or velocity");
  }
  const result = {
    nodeHits: hitNode,
    nodeDepth,
    capsuleHits: caps,
    capsuleDepth: capDepth,
    childHits: hitsChild,
    childDepth: kidDepth,
    wheelTouches,
    wheelNetImpulse: wheelTravel,
    wheelRadians,
    childWallHits,
    cabinEscape: escape,
    angleViolation: angleError,
    massError,
    releaseSubstep: release,
    children: release ? 8 : 0,
    candidateVisits: finalCandidates,
    birthError,
  };
  if (
    !Object.values(result).every(Number.isFinite) ||
    escape > 0 ||
    angleError >= 8 ||
    Math.max(capDepth, nodeDepth, kidDepth) >= 0.04
  )
    throw Error(
      "Coupled contact limit " + JSON.stringify({ ticks, ...result }),
    );
  if (
    ticks === 480 &&
    (!(caps && hitNode && wheelTouches && wheelRadians) ||
      (split && !(release && childWallHits && hitsChild)))
  )
    throw Error("Missing coupled response " + JSON.stringify(result));
  return result;
}

// Only the known common-velocity launch is eligible. After first support
// the entire coupled shell is a conservative fallback for stress transfer.
export function freeFrames(mesh) {
  const gap = Math.min(...mesh.cells.map((b) => b.p[1] - b.r));
  const distance =
    Math.min(
      mesh.wall,
      mesh.balls[0] - mesh.balls[3],
      mesh.balls[32] - mesh.balls[35],
    ) - Math.max(...mesh.tiles.map((t) => t.front));
  let frames = 0;
  while (frames < 240) {
    const steps = (frames + 1) * 32;
    if (
      (9.81 * steps * (steps + 1)) / (2 * 1920 ** 2) >= gap - 0.0001 ||
      (10 * steps) / 1920 >= distance - 0.0001
    )
      break;
    frames++;
  }
  return frames;
}

export function flightShader(cabin) {
  return `
var<workgroup> carrier:vec3f;
@compute @workgroup_size(256) fn flight(@builtin(local_invocation_index) i:u32){
 if(i==0u){
   let end=pose[0].x+32.;pose[0]=vec4f(end,u.speed*(end*u.dt),0,end);
   var y=state[0].d.y;var v=state[0].v.y;
   for(var j=0u;j<32u;j++){v-=9.81*u.dt;y+=v*u.dt;}
   carrier=vec3f(y,v,end);
 }
 workgroupBarrier();
 if(i<u.cells){
  let end=carrier.z; if(i<firstChild){state[i].d.y=carrier.x;state[i].v.y=carrier.y;}
  state[i].v.w=end;
  if(i>=${cabin.wheels[0]}u && i<=${cabin.wheels[3]}u){
   let omega=vec3f(0.,0.,-u.speed/nodes[u.cells+i].w);
   var q=vec4f(state[i].history[9],state[i].history[10],state[i].history[11],state[i].history[12]);
   if(end==32.){q.w=1.;}
   for(var j=0u;j<32u;j++){
    q=normalize(q+.5*u.dt*vec4f(omega*q.w+cross(omega,q.xyz),-dot(omega,q.xyz)));
    state[i].history[13]+=length(omega)*u.dt;
   }
   for(var k=0u;k<4u;k++){state[i].history[9u+k]=q[k];}
  }
 }
}
`;
}
