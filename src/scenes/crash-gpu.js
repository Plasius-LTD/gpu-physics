import { DT } from "./crash.js";
// K preserves the hardware isolation controls verbatim. The stress and
// queued-correction helpers remain inactive pending physical comparison.
// See tests/browser/isolation/README.md and docs/design/scenes.md.
const WGSL = /* wgsl */ `
struct Body { p:vec4f, v:vec4f, old:vec4f, tags:vec4u, hits:vec4u, measure:vec4f }
struct Edge { ids:vec4u, data:vec4f }
struct Params { n:u32, edges:u32, barrier:u32, stride:u32,dt:f32,gravity:f32,friction:f32,pad2:f32,layers:u32,capsules:u32,endpointBase:u32,endpointStride:u32 }
@group(0) @binding(0) var<storage,read> src:array<Body>;
@group(0) @binding(1) var<storage,read_write> dst:array<Body>;
@group(0) @binding(2) var<storage,read> edges:array<Edge>;
@group(0) @binding(3) var<storage,read_write> edgeState:array<vec4f>;
@group(0) @binding(4) var<storage,read_write> linked:array<u32>;
@group(0) @binding(5) var<uniform> u:Params;
@group(0) @binding(6) var<storage,read> adjacent:array<u32>;
@group(0) @binding(7) var<storage,read> restPose:array<vec4f>;
@group(0) @binding(8) var<storage,read_write> fitData:array<vec4f>;
const LO=vec3f(3.5,0,-2.65);const HI=vec3f(4.15,2.5,2.65);
fn wallNormal(p:vec3f)->vec3f{
 let d=p-clamp(p,LO,HI);if(dot(d,d)>1e-12){return normalize(d);}
 var n=vec3f(-1,0,0);var m=p.x-LO.x;
 if(HI.x-p.x<m){m=HI.x-p.x;n=vec3f(1,0,0);}
 if(p.y-LO.y<m){m=p.y-LO.y;n=vec3f(0,-1,0);}
 if(HI.y-p.y<m){m=HI.y-p.y;n=vec3f(0,1,0);}
 if(p.z-LO.z<m){m=p.z-LO.z;n=vec3f(0,0,-1);}
 if(HI.z-p.z<m){n=vec3f(0,0,1);}
 return n;
}
fn signNZ(v:f32)->f32{return select(-1.0,1.0,v>=0.0);}
fn cubeBox(p:vec3f,r:f32,lo:vec3f,hi:vec3f)->vec4f{
 let d=p-(lo+hi)*.5;let overlap=(hi-lo)*.5+vec3f(r)-abs(d);
 if(any(overlap<=vec3f(0.0))){return vec4f(0);}
 if(overlap.x<=overlap.y&&overlap.x<=overlap.z){return vec4f(signNZ(d.x),0,0,overlap.x);}
 if(overlap.y<=overlap.z){return vec4f(0,signNZ(d.y),0,overlap.y);}
 return vec4f(0,0,signNZ(d.z),overlap.z);
}
fn sphereVoxel(s:Body,c:Body)->vec4f{
 let lo=c.p.xyz-vec3f(c.p.w);let hi=c.p.xyz+vec3f(c.p.w);let p=s.p.xyz;let r=s.p.w;
 if(any(p+vec3f(r)<lo)||any(p-vec3f(r)>hi)){return vec4f(0);}
 // Floor is the rendered moving cube, not a separate invisible plane.
 // Preserve the top-side contact if a dummy approached it from above.
 if(s.tags.x==2u&&c.tags.w!=0u&&p.x>=lo.x&&p.x<=hi.x&&p.z>=lo.z&&p.z<=hi.z&&s.old.y>=c.old.y+c.p.w-.045&&p.y-r<hi.y){
  return vec4f(0,1,0,hi.y+r-p.y);
 }
 let diff=p-clamp(p,lo,hi);let dist=length(diff);
 if(dist>=r){return vec4f(0);}
 if(dist>0.000001){return vec4f(diff/dist,r-dist);}
 var n=vec3f(-1,0,0);var m=p.x-lo.x;
 if(hi.x-p.x<m){m=hi.x-p.x;n=vec3f(1,0,0);}
 if(p.y-lo.y<m){m=p.y-lo.y;n=vec3f(0,-1,0);}
 if(hi.y-p.y<m){m=hi.y-p.y;n=vec3f(0,1,0);}
 if(p.z-lo.z<m){m=p.z-lo.z;n=vec3f(0,0,-1);}
 if(hi.z-p.z<m){m=hi.z-p.z;n=vec3f(0,0,1);}
 return vec4f(n,m+r);
}
fn shapeContact(a:Body,b:Body,i:u32,j:u32)->vec4f{
 if(a.tags.z!=0u&&b.tags.z!=0u){return cubeBox(a.p.xyz,a.p.w,b.p.xyz-vec3f(b.p.w),b.p.xyz+vec3f(b.p.w));}
 if(a.tags.z==0u&&b.tags.z!=0u){return sphereVoxel(a,b);}
 if(a.tags.z!=0u&&b.tags.z==0u){let c=sphereVoxel(b,a);return vec4f(-c.xyz,c.w);}
 let diff=a.p.xyz-b.p.xyz;let rr=a.p.w+b.p.w;
 if(any(abs(diff)>vec3f(rr))){return vec4f(0);}
 let dist=length(diff);if(dist>=rr){return vec4f(0);}
 var n=vec3f(1,0,0);if(dist>.000001){n=diff/dist;}else if(i<j){n=-n;}
 return vec4f(n,rr-dist);
}
fn bounds(b:ptr<function,Body>){
 let r=(*b).p.w;var p=(*b).p.xyz;
 if(p.y<r){
  if(((*b).tags.y&1u)==0u && (*b).v.y<-.15){(*b).hits.y+=1u;}
  (*b).tags.y|=1u;p.y=r+0.000001;
 }
 if(u.barrier!=0u && all(p+vec3f(r)>=LO)&&all(p-vec3f(r)<=HI)){
  if((*b).tags.z!=0u){
   let c=cubeBox(p,r,LO,HI);if(c.w>0.0){if(((*b).tags.y&2u)==0u&&dot((*b).v.xyz,c.xyz)<-.12){(*b).hits.x+=1u;}(*b).tags.y|=2u;p+=c.xyz*(c.w+.000001);}
  }else{
   let d=p-clamp(p,LO,HI);let dist=length(d);
   if(dist<r){
    let n=wallNormal(p);if(((*b).tags.y&2u)==0u && dot((*b).v.xyz,n)<-.12){(*b).hits.x+=1u;}
    (*b).tags.y|=2u;
    if(dist>0.000001){p+=n*(r-dist+0.000001);}
    else{let face=select(LO,HI,n>vec3f(0));let depth=dot(face-p,n);p+=n*(depth+r+0.000001);}
   }
  }
 }
 p.x=clamp(p.x,-16.0+r,13.0-r);p.z=clamp(p.z,-6.0+r,6.0-r);
 (*b).p=vec4f(p,r);
}
fn predict(i:u32,vel:vec3f,delta:vec3f){
 var b=src[i];b.old=vec4f(b.p.xyz,b.old.w);b.tags.y=0u;
 b.v=vec4f(vel,b.v.w);b.p=vec4f(b.p.xyz+delta,b.p.w);bounds(&b);dst[i]=b;
}
@compute @workgroup_size(64) fn integrate(@builtin(global_invocation_id) gid:vec3u){
 let i=gid.x;if(i>=u.n){return;}
 let b=src[i];
 if(b.tags.x==0u){dst[i]=b;return;}
 var vel=b.v.xyz;vel.y-=u.gravity*u.dt;
 // Contiguous three-cell panels with common velocity have one exact
 // predictor transform. Contacts, bounds, stress and fracture remain
 // local. Any differential motion or missing cell expands immediately.
 let key=adjacent[arrayLength(&adjacent)-u.n+i];
 if(key>0u){
  let a=key-1u;let c=src[a];let d=src[a+1u];let e=src[a+2u];
  if(c.tags.x==3u&&d.tags.x==3u&&e.tags.x==3u&&
     all(c.v.xyz==d.v.xyz)&&all(c.v.xyz==e.v.xyz)){
   if(i==a){
    let delta=vel*u.dt;
    for(var j=a;j<a+3u;j++){predict(j,vel,delta);}
   }
   return;
  }
 }
 predict(i,vel,vel*u.dt);
}
@compute @workgroup_size(64) fn damage(@builtin(global_invocation_id) gid:vec3u){
 let i=gid.x;if(i>=u.edges){return;}let e=edges[i];var s=edgeState[i];if(s.y<=0.0){return;}
 let a=src[e.ids.x];let b=src[e.ids.y];if(a.tags.x==0u||b.tags.x==0u){s.y=-1.0;edgeState[i]=s;return;}let len=distance(a.p.xyz,b.p.xyz);let strain=(len-s.x)/max(s.x,0.001);
 s.z=max(s.z,abs(strain));
 // Distinct material thresholds: mount failure releases a component,
 // cohesion failure splits it. Accumulated excess strain is a dimensionless
 // damage proxy, not calibrated fracture energy. No timed or impact scripts.
 if(e.ids.z==1u||e.ids.z==3u){
  let direction=(a.p.xyz-b.p.xyz)/max(len,.000001);
  let strainRate=abs(dot(a.v.xyz-b.v.xyz,direction))/max(s.x,.001);
  let load=abs(strain)+.25*strainRate*u.dt;s.z=max(s.z,load);
  let limit=max(.001,e.data.z);
  let excess=max(0.0,load/limit-1.0);
  s.w+=excess*.18;
  if(load>=2.0*limit||s.w>=1.0){s.y=0.0;}
 }
 // Elastic until the compression threshold; plastic shortening permanently
 // lowers rest length and softens the connection, not the entire cabin.
 if(e.ids.z==2u&&strain < -e.data.z){s.x=max(e.data.x*.42,mix(s.x,len,.65));s.w=1.0;}
 edgeState[i]=s;
}
// A brittle occupied voxel subdivides only following actual material
// bond failure with sufficient recorded peak strain. Parents and their
// children read one immutable buffer, so activation is race-free.
fn splitTrigger(i:u32)->bool{
 if(src[i].tags.x!=3u||restPose[i].w!=-1.0){return false;}
 let threshold=restPose[i].z;
 for(var k=1u;k<=adjacent[i*u.stride];k++){let j=adjacent[i*u.stride+k];
  if(edges[j].ids.z==3u&&edgeState[j].y==0.0&&edgeState[j].z>=threshold){return true;}
 }return false;
}
@compute @workgroup_size(64) fn subdivide(@builtin(global_invocation_id) gid:vec3u){
 let i=gid.x;if(i>=u.n){return;}var b=src[i];let r=restPose[i];
 if(r.w==-1.0&&splitTrigger(i)){b.tags.x=0u;dst[i]=b;return;}
 if(r.w==-2.0&&b.tags.x==0u){
  let parent=u32(r.x);if(splitTrigger(parent)){
   let p=src[parent];let bits=u32(r.y);let h=p.p.w*.5;
   let offset=vec3f(select(-h,h,(bits&1u)!=0u),select(-h,h,(bits&2u)!=0u),select(-h,h,(bits&4u)!=0u));
   b.p=vec4f(p.p.xyz+offset,h);b.old=vec4f(p.old.xyz+offset,p.old.w);
   b.v=vec4f(p.v.xyz,p.v.w*8.0);b.tags=vec4u(3,0,1,0);b.hits=vec4u(0);b.measure=vec4f(0);
  }
 }dst[i]=b;
}
// One workgroup per fit. Only the reads are parallel: both f32 sums
// traverse the same ascending body slots as the original full scan.
// Two 512-entry tables use the baseline WebGPU limit of 16 KiB.
var<workgroup> corePositions:array<vec4f,512>;
var<workgroup> coreRest:array<vec4f,512>;
@compute @workgroup_size(64) fn fitCore(@builtin(local_invocation_index) lane:u32){
 let base=u.n*u.stride+1u;
 let count=adjacent[base];
 for(var i=lane;i<count;i+=64u){
  let j=adjacent[base+1u+i];
  corePositions[i]=src[j].p;
  coreRest[i]=restPose[j];
 }
 workgroupBarrier();
 if(lane==0u){reduceCore(count);}
}
fn reduceCore(count:u32){
 var com=vec3f(0);var mass=0.0;
 for(var i=0u;i<count;i++){
  let r=coreRest[i];if(r.w<=0.0){continue;}
  com+=corePositions[i].xyz*r.w;mass+=r.w;
 }
 if(mass<=0.0){return;}com/=mass;
 var c0=vec3f(0);var c1=vec3f(0);var c2=vec3f(0);
 for(var i=0u;i<count;i++){
  let r=coreRest[i];if(r.w<=0.0){continue;}
  let p=(corePositions[i].xyz-com)*r.w;
  c0+=p*r.x;c1+=p*r.y;c2+=p*r.z;
 }
 var R=mat3x3f(c0,c1,c2)*mat3x3f(fitData[4].xyz,fitData[5].xyz,fitData[6].xyz);
 // Polar iteration for a proper best-fit rigid rotation, then orthonormalize.
 for(var k=0u;k<4u;k++){
  let a=R[0];let b=R[1];let c=R[2];let det=dot(a,cross(b,c));
  if(det<.000001){break;}
  let inverseTranspose=mat3x3f(cross(b,c)/det,cross(c,a)/det,cross(a,b)/det);
  R=(R+inverseTranspose)*.5;
 }
 if(length(R[0])<.00001||length(cross(R[0],R[1]))<.00001){R=mat3x3f(vec3f(1,0,0),vec3f(0,1,0),vec3f(0,0,1));}
 let X=normalize(R[0]);let Z=normalize(cross(X,R[1]));let Y=cross(Z,X);
 fitData[0]=vec4f(com,1);fitData[1]=vec4f(X,0);fitData[2]=vec4f(Y,0);fitData[3]=vec4f(Z,0);
}

@compute @workgroup_size(64) fn projectCore(@builtin(global_invocation_id) gid:vec3u){
 let i=gid.x;if(i>=u.n){return;}dst[i]=applyCore(src[i],restPose[i]);
}
fn applyCore(body:Body,r:vec4f)->Body{
 var b=body;
 if(r.w>0.0){let R=mat3x3f(fitData[1].xyz,fitData[2].xyz,fitData[3].xyz);let goal=fitData[0].xyz+R*r.xyz;
  b.p=vec4f(mix(b.p.xyz,goal,.96),b.p.w);bounds(&b);}
 return b;
}
@compute @workgroup_size(64) fn project(@builtin(global_invocation_id) gid:vec3u){
 let i=gid.x;if(i<u.n){dst[i]=projectBody(i);}
}
fn projectBody(i:u32)->Body{
 var b=src[i];if(b.tags.x==0u){return b;}var correction=vec3f(0);var count=0.0;
 for(var k=1u;k<=adjacent[i*u.stride];k++){
  let j=adjacent[i*u.stride+k];let e=edges[j];let s=edgeState[j];if(s.y<=0.0){continue;}
  let other=src[select(e.ids.x,e.ids.y,e.ids.x==i)];if(other.tags.x==0u){continue;}let diff=b.p.xyz-other.p.xyz;let len=length(diff);
  if(len<0.000001){continue;}
  let ratio=b.v.w/(b.v.w+other.v.w);
  let stiffness=select(e.data.y,.58,e.ids.z==2u&&s.w>0.0);
  correction-=diff/len*(len-s.x)*stiffness*ratio;count+=1.0;
 }
 b.p=vec4f(b.p.xyz+correction/max(1.0,count*.46),b.p.w);bounds(&b);return b;
}
// Ordered layers solve the small articulated island,
// avoiding Jacobi averaging of heavily connected torso constraints.
// All mass-weighted corrections act on real dynamic participants.
fn move4(ids:vec4u,g0:vec3f,g1:vec3f,g2:vec3f,g3:vec3f,error:f32,k:f32){
 var gradient=array<vec3f,4>(g0,g1,g2,g3);var weights=vec4f(0);var denom=0.0;
 // A hinge reference can coincide with a limb endpoint. Accumulate
 // gradients before applying the constraint so that mass is not counted twice.
 for(var i=0u;i<4u;i++){
  for(var j=i+1u;j<4u;j++){
   if(ids[i]==ids[j]){gradient[i]+=gradient[j];gradient[j]=vec3f(0);}
  }
  weights[i]=dst[ids[i]].v.w;denom+=weights[i]*dot(gradient[i],gradient[i]);
 }
 if(denom<1e-8){return;}
 let lambda=-error*k/denom;
 // Bound a single nonlinear correction; repeated iterations converge.
 var scale=1.0;
 for(var i=0u;i<4u;i++){
  scale=min(scale,.10/max(1e-7,length(gradient[i]*weights[i]*lambda)));
 }
 for(var i=0u;i<4u;i++){
  var b=dst[ids[i]];b.p=vec4f(b.p.xyz+gradient[i]*(weights[i]*lambda*scale),b.p.w);dst[ids[i]]=b;
 }
}
// Each layer touches disjoint bodies. On a shared body every operation
// still sees the result of its immediate predecessor in the original sweep.
fn solveRig(op:u32,base:u32,nd:u32,na:u32){
 if(op<nd){
   let k=op;
   let index=u32(fitData[base+k].x);let e=edges[index];let a=dst[e.ids.x];let b=dst[e.ids.y];
   let diff=a.p.xyz-b.p.xyz;let len=length(diff);if(len<1e-6){return;}
   let n=diff/len;move4(vec4u(e.ids.x,e.ids.y,e.ids.y,e.ids.y),n,-n,vec3f(0),vec3f(0),len-e.data.x,1.0);
   return;
 }
 let angleBase=base+nd;
 if(op<nd+na){
   let k=op-nd;
   let desc=fitData[angleBase+2u*k];let data=fitData[angleBase+2u*k+1u];let ids=vec3u(desc.xyz);
   let a=dst[ids.x];let b=dst[ids.y];let c=dst[ids.z];let x=a.p.xyz-b.p.xyz;let y=c.p.xyz-b.p.xyz;
   let lx=length(x);let ly=length(y);if(min(lx,ly)<1e-6){return;}
   let X=x/lx;let Y=y/ly;let cosine=clamp(dot(X,Y),-1.0,1.0);
   let clamped=clamp(cosine,data.x,data.y);
   let hard=abs(cosine-clamped)>1e-6;let targetCos=select(desc.w,clamped,hard);
   let gx=(Y-X*cosine)/lx;let gy=(X-Y*cosine)/ly;
   move4(vec4u(ids.x,ids.y,ids.z,ids.z),gx,-gx-gy,gy,vec3f(0),cosine-targetCos,select(data.z,1.0,hard));
   return;
 }
 let hingeBase=angleBase+2u*na;
 let k=op-nd-na;
   let ids=vec4u(fitData[hingeBase+2u*k]);let data=fitData[hingeBase+2u*k+1u];
   let x=dst[ids.y].p.xyz-dst[ids.x].p.xyz;let y=dst[ids.w].p.xyz-dst[ids.z].p.xyz;
   let lx=length(x);let ly=length(y);if(min(lx,ly)<1e-6){return;}
   let X=x/lx;let Y=y/ly;let cosine=clamp(dot(X,Y),-1.0,1.0);
   let clamped=clamp(cosine,data.x,data.y);if(abs(cosine-clamped)<1e-6){return;}
   let gx=(Y-X*cosine)/lx;let gy=(X-Y*cosine)/ly;
   move4(ids,-gx,gx,-gy,gy,cosine-clamped,1.0);
}
@compute @workgroup_size(8) fn projectDummy(@builtin(local_invocation_index) lane:u32){
 solveLayers(lane);
}
fn solveLayers(lane:u32){
 let sizes=vec4u(fitData[7]);
 let base=8u+sizes.x;
 let schedule=base+sizes.y+2u*(sizes.z+sizes.w);
 for(var sweep=0u;sweep<2u;sweep++){
  for(var layer=0u;layer<u.layers;layer++){
   if(lane<8u){
    let task=fitData[schedule+2u*layer+lane/4u][lane%4u];
    if(task>=0.0){solveRig(u32(task),base,sizes.y,sizes.z);}
   }
   storageBarrier();
  }
 }
}
// One lane owns each bond, then one lane owns each receiver. Reuse the
// two fit tables before the core reduction (1024 vec4 slots in total).
// Zero means broken or degenerate. Resting constraints still contribute
// to the Jacobi divisor even when no directional correction is required.
fn stress(j:u32)->vec4f{
 let s=edgeState[j];if(s.y<=0.0){return vec4f(0);}
 let e=edges[j];let a=src[e.ids.x];let b=src[e.ids.y];
 if(a.tags.x==0u||b.tags.x==0u){return vec4f(0);}
 let diff=a.p.xyz-b.p.xyz;let len=length(diff);
 if(len<.000001){return vec4f(0);}
 if(len==s.x){return vec4f(0,0,0,1);}
 let stiffness=select(e.data.y,.58,e.ids.z==2u&&s.w>0.0);
 return vec4f(diff/len*(len-s.x)*stiffness,2);
}
fn refine(i:u32){
 var b=src[i];if(b.tags.x==2u){return;}
 if(b.tags.x==0u){dst[i]=b;return;}
 var correction=vec3f(0);var count=0.0;
 for(var k=1u;k<=adjacent[i*u.stride];k++){
  let j=adjacent[i*u.stride+k];
  var q:vec4f;
  if(j<512u){q=corePositions[j];}else{q=coreRest[j-512u];}
  count+=select(0.0,1.0,q.w>0.0);
  if(q.w!=2.0){continue;}
  let ids=edges[j].ids;
  let left=ids.x==i;
  let other=src[select(ids.x,ids.y,left)];
  let ratio=b.v.w/(b.v.w+other.v.w);
  correction-=select(-q.xyz,q.xyz,left)*ratio;
 }
 b.p=vec4f(b.p.xyz+correction/max(1.0,count*.46),b.p.w);bounds(&b);dst[i]=b;
}
fn projectIslands(group:u32,lane:u32,fit:bool){
 if(group==0u){
  if(lane<adjacent[u.endpointBase-1u]){
   let i=adjacent[u.endpointBase+lane*u.endpointStride];
   dst[i]=projectBody(i);
  }
  storageBarrier();
  solveLayers(lane);
  return;
 }
 for(var i=lane;i<u.n;i+=256u){if(src[i].tags.x!=2u){dst[i]=projectBody(i);}}
 if(fit){
  workgroupBarrier();
  storageBarrier();
  let base=u.n*u.stride+1u;
  let count=adjacent[base];
  for(var slot=lane;slot<count;slot+=256u){
   let i=adjacent[base+1u+slot];
   corePositions[slot]=dst[i].p;
   coreRest[slot]=restPose[i];
  }
  workgroupBarrier();
  if(lane==0u){reduceCore(count);}
  storageBarrier();
  for(var slot=lane;slot<count;slot+=256u){
   let i=adjacent[base+1u+slot];
   dst[i]=applyCore(dst[i],coreRest[slot]);
  }
 }
}
@compute @workgroup_size(256) fn projectRigCore(@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_index) lane:u32){
 projectIslands(group.x,lane,true);
}
@compute @workgroup_size(256) fn projectRig(@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_index) lane:u32){
 projectIslands(group.x,lane,false);
}
// Each manufactured panel consists of three voxels. An intact internal
// link is NOT a mount. Follow the active links up to two hops to determine
// whether any part of this 3-voxel connected component is chassis-mounted.
fn mounted(i:u32)->bool{
 for(var k=1u;k<=adjacent[i*u.stride];k++){let j=adjacent[i*u.stride+k];if(edgeState[j].y<=0.0){continue;}let e=edges[j];let a=select(e.ids.x,e.ids.y,e.ids.x==i);
  if(src[a].tags.x==1u){return true;}
  if(src[a].tags.x!=3u){continue;}
  for(var l=1u;l<=adjacent[a*u.stride];l++){let j2=adjacent[a*u.stride+l];if(edgeState[j2].y<=0.0){continue;}let e2=edges[j2];let b=select(e2.ids.x,e2.ids.y,e2.ids.x==a);
   if(src[b].tags.x==1u){return true;}
   if(b==i||src[b].tags.x!=3u){continue;}
   for(var m=1u;m<=adjacent[b*u.stride];m++){let j3=adjacent[b*u.stride+m];if(edgeState[j3].y<=0.0){continue;}let e3=edges[j3];let c=select(e3.ids.x,e3.ids.y,e3.ids.x==b);if(src[c].tags.x==1u){return true;}}
  }
 }return false;
}
// Position intervals map onto three independent 32-cell axes. Clamp
// overflow into the end cells. A shared bit can only add a candidate.
var<workgroup> bins:array<atomic<u32>,1536>;
fn cells(pos:vec3f)->vec3u{
 return vec3u(clamp(floor(pos*vec3f(2.,4.,4.)+vec3f(20.,4.,16.)),vec3f(0.),vec3f(31.)));
}
fn insert(offset:u32,lo:u32,hi:u32,bit:u32){
 for(var k=lo;k<=hi;k++){atomicOr(&bins[offset+k],bit);}
}
fn gather(offset:u32,lo:u32,hi:u32)->u32{
 var bits=0u;
 for(var k=lo;k<=hi;k++){bits|=atomicLoad(&bins[offset+k]);}
 return bits;
}
fn buildBounds(lane:u32,width:u32){
 for(var j=lane;j<u.n;j+=width){
  if(src[j].tags.x==0u){continue;}
  let p=src[j].p;let lo=cells(p.xyz-vec3f(p.w));let hi=cells(p.xyz+vec3f(p.w));
  let start=(j/32u)*96u;let bit=1u<<(j%32u);
  insert(start,lo.x,hi.x,bit);insert(start+32u,lo.y,hi.y,bit);insert(start+64u,lo.z,hi.z,bit);
 }
 workgroupBarrier();
}
fn candidates(k:u32,lo:vec3u,hi:vec3u)->u32{
 let start=k*96u;
 let x=gather(start,lo.x,hi.x);
 if(x==0u){return 0u;}
 let xy=x&gather(start+32u,lo.y,hi.y);
 if(xy==0u){return 0u;}
 return xy&gather(start+64u,lo.z,hi.z);
}
// The cache holds geometric candidates only. Never cache contact normals,
// connectivity, impulses or attachment state. The movement guard reads the
// current projected positions on every reuse, including after limb contact.
const SKIN=0.04;
var<workgroup> moved:array<atomic<u32>,16>;
fn cacheBase(i:u32)->u32{return u.n*u.n+i*(4u+(u.n+31u)/32u);}
fn guardMotion(lane:u32,width:u32){
 for(var j=lane;j<u.n;j+=width){
  let base=cacheBase(j);
  let a=bitcast<vec3f>(vec3u(linked[base],linked[base+1u],linked[base+2u]));
  let b=src[j];
  if(linked[base+3u]!=bitcast<u32>(b.p.w) || !all(abs(b.p.xyz-a)<=vec3f(SKIN))){
   atomicOr(&moved[j/32u],1u<<(j%32u));
  }
 }
 workgroupBarrier();
}
@compute @workgroup_size(64) fn contact(@builtin(global_invocation_id) gid:vec3u,@builtin(local_invocation_index) lane:u32){
 buildBounds(lane,64u);
 solveContacts(gid.x,false,false);
}
@compute @workgroup_size(64) fn seedContacts(@builtin(global_invocation_id) gid:vec3u,@builtin(local_invocation_index) lane:u32){
 buildBounds(lane,64u);
 solveContacts(gid.x,true,false);
}
@compute @workgroup_size(64) fn reuseContacts(@builtin(global_invocation_id) gid:vec3u,@builtin(local_invocation_index) lane:u32){
 guardMotion(lane,64u);
 solveContacts(gid.x,false,true);
}
fn solveContacts(i:u32,seed:bool,reuse:bool){
 if(i>=u.n){return;}
 let base=cacheBase(i);
 var b=src[i];
 if(seed){
  let p=bitcast<vec4u>(b.p);
  linked[base]=p.x;linked[base+1u]=p.y;linked[base+2u]=p.z;linked[base+3u]=p.w;
 }
 if(b.tags.x==0u){dst[i]=b;return;}
 var invalid=false;
 if(reuse){invalid=(atomicLoad(&moved[i/32u])&(1u<<(i%32u)))!=0u;}
 var dp=vec3f(0);var count=0.0;var contactHit=false;var objectHit=false;

 // Car cells never collide with each other. All other groups, including
 // newly activated children, retain their original visit order.
 let first=select(0u,adjacent[u.n*u.stride],b.tags.x==1u);
 // Expand outward to cover f32 rounding of the narrow-phase faces.
 let reach=vec3f(b.p.w)+(abs(b.p.xyz)+vec3f(1.0))*0.000004;
 // Two bodies can each approach by SKIN on any axis. Include an
 // extra outward margin for f32 subtraction at the interval boundaries.
 let extent=reach+vec3f(select(0.0,2.0*SKIN+.0001,seed));
 let lo=cells(b.p.xyz-extent);let hi=cells(b.p.xyz+extent);
 for(var k=first/32u;k<(u.n+31u)/32u;k++){
  let slot=base+4u+k;
  var mask=0u;var keep=0u;
  if(reuse){
   // A displaced receiver scans every slot. Other receivers merge all
   // displaced neighbours with their original list in ascending ID order.
   mask=select(linked[slot]|atomicLoad(&moved[k]),0xffffffffu,invalid);
  }else{mask=candidates(k,lo,hi);}
  while(mask!=0u){
   let j=k*32u+firstTrailingBit(mask);mask&=mask-1u;
  if(j>=u.n){break;}
  if(i==j){continue;}
  let group=src[j].tags.x;
  if(group==0u||(b.tags.x==1u&&group==1u)){continue;}
  // A mask includes neighbours in a shared spatial cell. Reject false
  // positives before loading the full state and checking connectivity.
  let pos=src[j].p;
  let sep=abs(pos.xyz-b.p.xyz);
  if(seed && all(sep<=extent+vec3f(pos.w))){keep|=1u<<(j%32u);}
  if(any(sep>reach+vec3f(pos.w))){continue;}
  let o=src[j];
  let link=linked[i*u.n+j];if(link==0xffffffffu){continue;}if(link>0u&&edgeState[link-1u].y>0.0){continue;}
  let c=shapeContact(b,o,i,j);if(c.w<=0.0){continue;}
  let n=c.xyz;let ratio=b.v.w/(b.v.w+o.v.w);dp+=n*(c.w+.000001)*ratio;count+=1.0;
  if(b.tags.x==2u&&o.tags.w!=0u&&n.y>.5&&(b.tags.y&16u)==0u){b.tags.y|=16u;b.measure.x+=1.0;}
  if(dot(b.v.xyz-o.v.xyz,n)<-.12){
   if(i<j){contactHit=true;}
   if(b.tags.x==3u&&o.tags.x==4u){objectHit=true;}
  }
 }
 if(seed){linked[slot]=keep;}
 }
 if(contactHit&&(b.tags.y&4u)==0u){b.tags.y|=4u;b.hits.z+=1u;}
 if(objectHit&&(b.tags.y&8u)==0u&&!mounted(i)){b.tags.y|=8u;b.hits.w+=1u;}
 b.p=vec4f(b.p.xyz+dp/max(1.0,count*.50),b.p.w);bounds(&b);dst[i]=b;
}
// A solid capsule spans each visible limb, rather than an invisible
// distance constraint plus two disjoint endpoint spheres. The contact
// gradient distributes the correction between both joint masses and
// the contacted voxel; no passenger position clamp or seat glue.
fn capsuleDelta(a:Body,b:Body,v:Body,r:f32,which:u32)->vec4f{
 let lo=v.p.xyz-vec3f(v.p.w);let hi=v.p.xyz+vec3f(v.p.w);
 if(any(max(a.p.xyz,b.p.xyz)+vec3f(r)<lo)||any(min(a.p.xyz,b.p.xyz)-vec3f(r)>hi)){return vec4f(0);}
 var l=0.0;var h=1.0;
 for(var k=0u;k<12u;k++){
  let m=mix(l,h,1.0/3.0);let n=mix(l,h,2.0/3.0);
  let p=mix(a.p.xyz,b.p.xyz,m);let q=mix(a.p.xyz,b.p.xyz,n);
  let dp=p-clamp(p,lo,hi);let dq=q-clamp(q,lo,hi);
  if(dot(dp,dp)<dot(dq,dq)){h=n;}else{l=m;}
 }
 let t=(l+h)*.5;let p=mix(a.p.xyz,b.p.xyz,t);
 var sphere=a;sphere.p=vec4f(p,r);sphere.old=vec4f(mix(a.old.xyz,b.old.xyz,t),a.old.w);
 let hit=sphereVoxel(sphere,v);
 if(hit.w<=0.0||dot(hit.xyz,hit.xyz)<.5){return vec4f(0);}
 let s=1.0-t;
 let den=a.v.w*s*s+b.v.w*t*t+v.v.w;
 if(den<.000001){return vec4f(0);}
 let w=select(select(-v.v.w,b.v.w*t,which==1u),a.v.w*s,which==0u);
 return vec4f(hit.xyz*hit.w*w/den,1.0);
}
// A single group owns both Jacobi phases. After body resolution the bins
// become voxel rows [0,512), compact jobs [512,704) and per-capsule hit
// masks [704,960). Reuse keeps the entire working set under 16 KiB.
struct PairDelta { a:vec4f,b:vec4f,v:vec4f }
var<workgroup> limitsLo:array<vec3f,16>;
var<workgroup> limitsHi:array<vec3f,16>;
var<workgroup> results:array<PairDelta,192>;
var<workgroup> queued:atomic<u32>;
fn queueVoxel(i:u32){
 let b=dst[i];
 if(b.tags.x==0u||b.tags.z==0u||b.tags.x==2u){return;}
 let lo=b.p.xyz-vec3f(b.p.w);let hi=b.p.xyz+vec3f(b.p.w);
 var mask=0u;
 for(var e=0u;e<u.capsules;e++){
  if(all(limitsHi[e]>=lo)&&all(limitsLo[e]<=hi)){mask|=1u<<e;}
 }
 if(mask==0u){return;}
 let offset=atomicAdd(&queued,countOneBits(mask));
 atomicStore(&bins[i],(offset<<16u)|mask);
 var j=offset;
 while(mask!=0u && j<192u){
  atomicStore(&bins[512u+j],(i<<4u)|firstTrailingBit(mask));mask&=mask-1u;j++;
 }
}
fn pairAt(i:u32,e:u32,side:u32)->vec4f{
 let edge=fitData[8u+e];
 return capsuleDelta(dst[u32(edge.x)],dst[u32(edge.y)],dst[i],edge.z,side);
}
fn limbSum(i:u32,fast:bool)->vec4f{
 let b=dst[i];
 var sum=vec4f(0);
 if(b.tags.x==2u){
  for(var k=0u;k<u.capsules;k++){
   let e=fitData[8u+k];
   let left=i==u32(e.x);
   if(!left && i!=u32(e.y)){continue;}
   if(fast){
    for(var w=0u;w<(u.n+31u)/32u;w++){
     var bits=atomicLoad(&bins[704u+16u*k+w]);
     while(bits!=0u){
      let j=w*32u+firstTrailingBit(bits);bits&=bits-1u;
      let row=atomicLoad(&bins[j]);
      let hit=results[(row>>16u)+countOneBits(row&((1u<<k)-1u))];
      sum+=select(hit.b,hit.a,left);
     }
    }
   }else{
    for(var j=0u;j<u.n;j++){
     if(dst[j].tags.x==0u||dst[j].tags.z==0u){continue;}
     sum+=pairAt(j,k,select(1u,0u,left));
    }
   }
  }
 }else if(b.tags.x!=0u && b.tags.z!=0u){
  if(fast){
   let row=atomicLoad(&bins[i]);let start=row>>16u;
   for(var j=0u;j<countOneBits(row&65535u);j++){sum+=results[start+j].v;}
  }else{
   for(var k=0u;k<u.capsules;k++){sum+=pairAt(i,k,2u);}
  }
 }
 return sum;
}

fn applyLimb(i:u32,sum:vec4f){
 if(i>=u.n){return;}
 var b=dst[i];
 if(b.tags.x==0u){return;}
 b.p=vec4f(b.p.xyz+sum.xyz/max(1.0,sum.w*.75),b.p.w);bounds(&b);
 dst[i]=b;
}
fn collisionIsland(lane:u32,seed:bool,reuse:bool){
 if(reuse){guardMotion(lane,256u);}
 else{buildBounds(lane,256u);}
 solveContacts(lane,seed,reuse);
 solveContacts(lane+256u,seed,reuse);
 storageBarrier();
 workgroupBarrier();
 // Recycle broad-phase scratch only when no body can still consult it.
 for(var j=lane;j<960u;j+=256u){atomicStore(&bins[j],0u);}
 if(lane<min(u.capsules,16u)){
  let e=fitData[8u+lane];let a=dst[u32(e.x)].p.xyz;let b=dst[u32(e.y)].p.xyz;
  limitsLo[lane]=min(a,b)-vec3f(e.z);limitsHi[lane]=max(a,b)+vec3f(e.z);
 }
 workgroupBarrier();
 if(u.capsules<=16u){
  for(var i=lane;i<u.n;i+=256u){queueVoxel(i);}
 }
 workgroupBarrier();
 let count=atomicLoad(&queued);
 let fast=false;
 // Use the reference's scalar expression for every receiver. Reservations
 // determine addresses only, never the order in which impulses are added.
 if(fast && lane<count){
  let job=atomicLoad(&bins[512u+lane]);let i=job>>4u;let k=job&15u;
  let hit=PairDelta(pairAt(i,k,0u),pairAt(i,k,1u),pairAt(i,k,2u));
  results[lane]=hit;
  if(hit.v.w>0.0){atomicOr(&bins[704u+k*16u+i/32u],1u<<(i%32u));}
 }
 workgroupBarrier();
 // Overflow takes the complete reference path. All receivers must finish
 // reading the same post-body snapshot before either half is committed.
 var first=vec4f(0);var second=vec4f(0);
 if(lane<u.n){first=limbSum(lane,fast);}
 if(lane+256u<u.n){second=limbSum(lane+256u,fast);}
 storageBarrier();
 applyLimb(lane,first);
 applyLimb(lane+256u,second);
}
@compute @workgroup_size(256) fn seedIsland(@builtin(local_invocation_index) lane:u32){
 collisionIsland(lane,true,false);
}
@compute @workgroup_size(256) fn reuseIsland(@builtin(local_invocation_index) lane:u32){
 collisionIsland(lane,false,true);
}
@compute @workgroup_size(256) fn plainIsland(@builtin(local_invocation_index) lane:u32){
 collisionIsland(lane,false,false);
}
@compute @workgroup_size(64) fn finish(@builtin(global_invocation_id) gid:vec3u){
 let i=gid.x;if(i>=u.n){return;}var b=src[i];if(b.tags.x==0u){dst[i]=b;return;}bounds(&b);
 if(b.tags.x==2u){
   var support=-1e6;var maxBelow=0.0;var overlap=0.0;let p=b.p.xyz;
   for(var j=0u;j<u.n;j++){
    let c=src[j];if(c.tags.w==0u){continue;}
    let lo=c.p.xyz-vec3f(c.p.w);let hi=c.p.xyz+vec3f(c.p.w);
    if(p.x>=lo.x&&p.x<=hi.x&&p.z>=lo.z&&p.z<=hi.z&&b.old.y>=c.old.y+c.p.w-.045&&p.y-b.p.w<hi.y){
       support=max(support,hi.y+b.p.w);
    }
   }
   if(u.pad2==0.0&&support>-1e5&&b.p.y<support&&u32(fitData[7].x)==0u){
    b.p.y=support+.000001;
    if((b.tags.y&16u)==0u){b.tags.y|=16u;b.measure.x+=1.0;}
   }
   // Readback diagnostic against the actual floor volume; count severe
   // centre-below-top only for a sphere over a floor cell and near its top.
   for(var j=0u;j<u.n;j++){
    let c=src[j];if(c.tags.w==0u){continue;}
    let lo=c.p.xyz-vec3f(c.p.w);let hi=c.p.xyz+vec3f(c.p.w);
    if(b.p.x>=lo.x&&b.p.x<=hi.x&&b.p.z>=lo.z&&b.p.z<=hi.z){
     if(b.old.y>=c.old.y+c.p.w-.045){overlap=max(overlap,hi.y+b.p.w-b.p.y);}
     if(c.tags.w==1u){maxBelow=max(maxBelow,hi.y-b.p.y);}
    }
   }
   b.measure.y=max(b.measure.y,overlap);b.measure.z=max(b.measure.z,maxBelow);
 }
 // Position-based dynamics: resolved displacement determines velocity.
 var vel=(b.p.xyz-b.old.xyz)/u.dt;
 if((b.tags.y&1u)!=0u){
  if(b.v.y<-.25){vel.y=max(vel.y,-b.v.y*b.old.w);}else{vel.y=max(0.0,vel.y);}
  vel.x*=u.friction;vel.z*=u.friction;
 }
 if((b.tags.y&2u)!=0u){
  let n=wallNormal(b.p.xyz);let oldNormal=dot(b.v.xyz,n);let newNormal=dot(vel,n);
  if(oldNormal<0.0){vel+=n*max(0.0,-oldNormal*b.old.w-newNormal);}
 }
 // Mild uniform drag. No CPU integration or externally animated fragments.
 b.v=vec4f(vel*.999,b.v.w);dst[i]=b;
}
`;
// Copy directly into owned arrays without an intermediate typed slice per edge.
function readFour(view, j) {
  return [view[j], view[j + 1], view[j + 2], view[j + 3]];
}

export async function requestSceneDevice(timestamps = false) {
  if (!globalThis.navigator?.gpu) throw Error("WebGPU is unavailable in this browser");
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
  if (!adapter) throw Error("No WebGPU adapter");
  const i = adapter.info,
    details = {
      vendor: i?.vendor ?? "",
      architecture: i?.architecture ?? "",
      description: i?.description ?? "",
      device: i?.device ?? "",
      isFallbackAdapter: i?.isFallbackAdapter ?? adapter.isFallbackAdapter ?? null,
    };
  const device = await adapter.requestDevice(
    timestamps && adapter.features?.has("timestamp-query")
      ? { requiredFeatures: ["timestamp-query"] }
      : undefined,
  );
  return { device, details };
}

export async function connect(timestamps = false) {
  const { device, details } = await requestSceneDevice(timestamps);
  try {
    const module = device.createShaderModule({ code: WGSL });
    const compilation = await module.getCompilationInfo();
    const errs = compilation.messages.filter((x) => x.type === "error");
    if (errs.length) throw Error(errs.map((x) => x.message).join(" | "));
    const layout = device.createBindGroupLayout({
      entries: [
        ["read-only-storage", 0],
        ["storage", 1],
        ["read-only-storage", 2],
        ["storage", 3],
        ["storage", 4],
        ["uniform", 5],
        ["read-only-storage", 6],
        ["read-only-storage", 7],
        ["storage", 8],
      ].map(([type, binding]) => ({ binding, visibility: GPUShaderStage.COMPUTE, buffer: { type } })),
    });
    const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] });
    const pipes = {};
    for (const entryPoint of [
      "integrate",
      "damage",
      "subdivide",
      "project",
      "fitCore",
      "projectCore",
      "projectDummy",
      "projectRig",
      "projectRigCore",
      "contact",
      "seedContacts",
      "reuseContacts",
      "seedIsland",
      "reuseIsland",
      "plainIsland",
      "finish",
    ])
      pipes[entryPoint] = await device.createComputePipelineAsync({
        layout: pipelineLayout,
        compute: { module, entryPoint },
      });
    return { device, details, layout, pipes };
  } catch (error) {
    device.destroy();
    throw error;
  }
}
// Topological layers preserve the exact sequence at each endpoint.
// Eight independent operations fit in one workgroup. A repeated hinge
// endpoint participates once in scheduling and still uses move4 on GPU.
export function rigLayers(operations) {
  const next = new Map();
  const layers = [];
  operations.forEach((ids, index) => {
    let level = Math.max(0, ...ids.map((id) => next.get(id) ?? 0));
    while (layers[level]?.length === 8) level++;
    (layers[level] ??= []).push(index);
    for (const id of ids) next.set(id, level + 1);
  });
  return layers;
}

export class GPUCrash {
  constructor(conn, scene) {
    this.buffers = [];
    try {
      this.initialize(conn, scene);
    } catch (error) {
      this.destroy();
      throw error;
    }
  }
  initialize(conn, scene) {
    this.conn = conn;
    this.scene = scene;
    this.n = scene.particles.length;
    this.ne = scene.bonds.length;
    if (this.n > 512) throw new RangeError("Exceeded crash tile capacity");
    if (!this.n) throw Error("No bodies");
    this.bytes = this.n * 96;
    this.edgeBytes = Math.max(16, this.ne * 16);
    this.index = 0;
    this.ticks = 0;
    this.dispatches = 0;
    this.workgroups = 0;
    const d = conn.device;
    const buf = (size, usage) => {
      const b = d.createBuffer({ size, usage });
      this.buffers.push(b);
      return b;
    };
    const RW = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
    this.b = [buf(this.bytes, RW), buf(this.bytes, RW)];
    this.edge = buf(Math.max(32, this.ne * 32), RW);
    this.es = buf(this.edgeBytes, RW);
    // Static link table followed by an anchor and 32-bit words per receiver.
    this.link = buf(this.n * (this.n + 4 + Math.ceil(this.n / 32)) * 4, RW);
    const lists = Array.from({ length: this.n }, () => []);
    scene.bonds.forEach((e, i) => {
      lists[e.a].push(i);
      lists[e.b].push(i);
    });
    this.stride = 1 + Math.max(...lists.map((a) => a.length));
    const coreSlots = [...new Set(scene.coreIds ?? [])].sort((a, b) => a - b);
    const receivers = [];
    scene.particles.forEach((body, id) => {
      if (body.group !== 2) return;
      const incident = lists[id].filter((j) => scene.bonds[j].capsuleRadius > 0);
      receivers.push([id, incident.length, ...incident]);
    });
    this.endpointBase = this.n * this.stride + 3 + coreSlots.length;
    this.endpointStride = Math.max(2, ...receivers.map((row) => row.length));
    const adjacent = new Uint32Array(this.endpointBase + this.endpointStride * receivers.length + this.n);
    for (const panel of scene.panels ?? []) {
      const [a, b, c] = panel;
      if (panel.length === 3 && a >= 0 && c < this.n && b === a + 1 && c === a + 2 &&
          panel.every((i) => scene.particles[i].group === 3 && !adjacent[adjacent.length - this.n + i])) {
        adjacent.fill(a + 1, adjacent.length - this.n + a, adjacent.length - this.n + c + 1);
      }
    }
    adjacent.set([coreSlots.length, ...coreSlots, receivers.length], this.n * this.stride + 1);
    receivers.forEach((row, i) => adjacent.set(row, this.endpointBase + i * this.endpointStride));
    // Store the immutable car prefix after the adjacency table. A splitting
    // parent can deactivate, but no car slot is recycled as debris.
    const firstOther = scene.particles.findIndex((body) => body.group !== 1);
    adjacent[this.n * this.stride] = firstOther < 0 ? this.n : firstOther;
    lists.forEach((a, i) => adjacent.set([a.length, ...a], i * this.stride));
    this.adj = buf(adjacent.byteLength, RW);
    d.queue.writeBuffer(this.adj, 0, adjacent);
    this.coreCount = scene.coreIds?.length ?? 0;
    this.rest = buf(this.n * 16, RW);
    const capsules = scene.bonds.filter((e) => e.capsuleRadius > 0);
    this.capsuleCount = capsules.length;
    const angles = scene.angles ?? [],
      hinges = scene.hinges ?? [];
    this.dummyRig = angles.length + hinges.length > 0;
    // Rig and rigid-fit writes must be disjoint, including children that
    // can wake during a later subdivision. Otherwise keep the split passes.
    const rigIds = new Set(receivers.map(([id]) => id));
    const coreIds = new Set(coreSlots);
    this.fused = this.ne <= 1024 && this.dummyRig && this.coreCount > 0 && rigIds.size <= 64 &&
      coreSlots.every((id) => !rigIds.has(id) && scene.particles[id].m > 0) &&
      [...angles, ...hinges].every((joint) => joint.ids.every((id) => rigIds.has(id))) &&
      (scene.subdivision ?? []).every(({ parent, children }) =>
        [parent, ...children].every((id) => !rigIds.has(id) && !coreIds.has(id)));
    const dummyEdges = this.dummyRig
      ? scene.bonds
          .map((e, i) => ({ e, i }))
          .filter(({ e }) => scene.particles[e.a].group === 2 && scene.particles[e.b].group === 2)
          .map(({ i }) => i)
      : [];
    const layers = rigLayers([
      ...dummyEdges.map((i) => [scene.bonds[i].a, scene.bonds[i].b]),
      ...angles.map((a) => a.ids),
      ...hinges.map((h) => h.ids),
    ]);
    this.layers = layers.length;
    const schedule = 8 + capsules.length + dummyEdges.length + 2 * (angles.length + hinges.length);
    const count = schedule + 2 * this.layers;
    this.fit = buf(count * 16, RW);
    const rest = new Float32Array(this.n * 4),
      fit = new Float32Array(count * 4);
    fit.fill(-1, schedule * 4);
    layers.forEach((ops, i) => fit.set(ops, schedule * 4 + i * 8));
    fit.set([capsules.length, dummyEdges.length, angles.length, hinges.length], 28);
    capsules.forEach((e, i) => fit.set([e.a, e.b, e.capsuleRadius, 0], (8 + i) * 4));
    let cursor = 8 + capsules.length;
    dummyEdges.forEach((i) => {
      fit.set([i, 0, 0, 0], cursor++ * 4);
    });
    angles.forEach((a) => {
      fit.set([...a.ids, a.restCos], cursor++ * 4);
      fit.set([a.loCos, a.hiCos, a.spring, 0], cursor++ * 4);
    });
    hinges.forEach((a) => {
      fit.set(a.ids, cursor++ * 4);
      fit.set([a.lo, a.hi, a.rest, 0], cursor++ * 4);
    });
    if (this.coreCount) {
      const mass = scene.coreIds.reduce((sum, i) => sum + scene.particles[i].m, 0);
      const com = [0, 1, 2].map(
        (k) =>
          scene.coreIds.reduce((sum, i) => sum + scene.particles[i].p[k] * scene.particles[i].m, 0) /
          mass,
      );
      const C = Array.from({ length: 3 }, () => [0, 0, 0]);
      for (const i of scene.coreIds) {
        const b = scene.particles[i],
          r = b.p.map((v, k) => v - com[k]);
        rest.set([...r, b.m], i * 4);
        for (let x = 0; x < 3; x++) for (let y = 0; y < 3; y++) C[x][y] += b.m * r[x] * r[y];
      }
      const cross = (a, b) => [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
      ];
      const invT = [cross(C[1], C[2]), cross(C[2], C[0]), cross(C[0], C[1])];
      const det = C[0].reduce((sum, x, k) => sum + x * invT[0][k], 0);
      if (det < 1e-9) throw Error("Core shape fit requires noncoplanar rest geometry");
      for (let k = 0; k < 3; k++)
        fit.set([invT[0][k] / det, invT[1][k] / det, invT[2][k] / det, 0], (4 + k) * 4);
    }
    this.splitCount = scene.subdivision?.length ?? 0;
    for (const q of scene.subdivision ?? []) {
      rest.set([q.children[0], q.children.length, q.threshold, -1], q.parent * 4);
      q.children.forEach((id, k) => rest.set([q.parent, k, 0, -2], id * 4));
    }
    d.queue.writeBuffer(this.rest, 0, rest);
    d.queue.writeBuffer(this.fit, 0, fit);
    this.param = buf(48, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
    this.staging = buf(this.bytes + this.edgeBytes, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST);
    const raw = new ArrayBuffer(this.bytes),
      f = new Float32Array(raw),
      u = new Uint32Array(raw);
    scene.particles.forEach((b, i) => {
      const j = i * 24;
      f.set([...b.p, b.r, ...b.v, 1 / b.m, ...b.p, b.elastic ?? 0.25], j);
      u[j + 12] = b.group;
      u[j + 14] = b.shape ?? 0;
      u[j + 15] = b.floor ?? 0;
    });
    const eb = new ArrayBuffer(Math.max(32, this.ne * 32)),
      ef = new Float32Array(eb),
      eu = new Uint32Array(eb),
      es = new Float32Array(this.edgeBytes / 4),
      links = new Uint32Array(this.n * this.n);
    scene.bonds.forEach((e, i) => {
      const j = i * 8;
      eu.set([e.a, e.b, e.kind ?? 0, 0], j);
      ef.set([e.rest, e.k, e.limit ?? 0, e.capsuleRadius ?? 0], j + 4);
      es.set([e.rest, 1, 0, 0], i * 4);
      links[e.a * this.n + e.b] = i + 1;
      links[e.b * this.n + e.a] = i + 1;
    });
    // Adjacent anatomy already overlaps by design. Other non-neighbour
    // sphere pairs have real self-collision (including initially separated limbs).
    for (let i = 0; i < this.n; i++)
      for (let j = i + 1; j < this.n; j++) {
        const a = scene.particles[i],
          b = scene.particles[j];
        if (
          a.group === 2 &&
          b.group === 2 &&
          !links[i * this.n + j] &&
          Math.hypot(...a.p.map((x, k) => x - b.p[k])) < a.r + b.r + 0.025
        ) {
          links[i * this.n + j] = links[j * this.n + i] = 0xffffffff;
        }
      }
    d.queue.writeBuffer(this.b[0], 0, raw);
    d.queue.writeBuffer(this.edge, 0, eb);
    d.queue.writeBuffer(this.es, 0, es);
    d.queue.writeBuffer(this.link, 0, links);
    this.groups = [0, 1].map((i) =>
      d.createBindGroup({
        layout: conn.layout,
        entries: [
          this.b[i],
          this.b[1 - i],
          this.edge,
          this.es,
          this.link,
          this.param,
          this.adj,
          this.rest,
          this.fit,
        ].map((buffer, binding) => ({ binding, resource: { buffer } })),
      }),
    );
  }
  async run(ticks, options) {
    return (await this.capture(1, ticks, options))[0];
  }
  copyFrame(encoder, offset) {
    encoder.copyBufferToBuffer(this.b[this.index], 0, this.staging, offset, this.bytes);
    encoder.copyBufferToBuffer(this.es, 0, this.staging, offset + this.bytes, this.edgeBytes);
  }
  async capture(
    count,
    ticks,
    {
      barrier = true,
      gravity = 9.81,
      friction = 0.998,
      skipConstraints = false,
      skipContacts = false,
      reuseContacts = true,
      skipCore = false,
      skipLimbs = false,
      skipRig = false,
    } = {},
    probe,
  ) {
    if (!this.buffers.length) throw Error("Crash simulation disposed");
    if (this.busy || !Number.isInteger(ticks) || ticks < 1 || ticks > 720)
      throw Error("Bad or concurrent tick request");
    this.busy = true;
    const d = this.conn.device;
    const p = new ArrayBuffer(48);
    new Uint32Array(p).set([this.layers, this.capsuleCount, this.endpointBase, this.endpointStride], 8);
    new Uint32Array(p).set([this.n, this.ne, barrier ? 1 : 0, this.stride]);
    new Float32Array(p).set([DT, gravity, friction, skipContacts ? 1 : 0], 4);
    let pending = false;
    try {
      d.pushErrorScope("validation");
      pending = true;
      d.queue.writeBuffer(this.param, 0, p);
      const frameBytes = this.bytes + this.edgeBytes;
      const size = count * frameBytes;
      if (this.staging.size < size) {
        const replacement = d.createBuffer({ size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
        this.buffers[this.buffers.indexOf(this.staging)] = replacement;
        this.staging.destroy();
        this.staging = replacement;
      }
      const enc = d.createCommandEncoder();
      const frames = [];
      for (let i = 0; i < count; i++) {
        const pass = enc.beginComputePass(probe?.pass);
        const dispatch = (entry, flip = true, n = this.n) => {
          if (!n) return;
          pass.setPipeline(this.conn.pipes[entry]);
          // The layered dummy projection writes the current buffer in place.
          const binding = entry === "projectDummy" ? 1 - this.index : this.index;
          pass.setBindGroup(0, this.groups[binding]);
          const groups = entry.endsWith("Island") ? 1 : Math.ceil(n / 64);
          pass.dispatchWorkgroups(groups);
          this.workgroups += groups;
          this.dispatches++;
          if (flip) this.index = 1 - this.index;
        };
        for (let t = 0; t < ticks; t++) {
          dispatch("integrate");
          dispatch("damage", false, this.ne);
          if (this.splitCount) dispatch("subdivide");
          for (let k = 0; k < (this.capsuleCount ? 16 : 8); k++) {
            if (!skipConstraints) {
              const fit = !skipCore && this.coreCount && k % 2 === 0;
              if (this.fused && !skipRig) {
                dispatch(fit ? "projectRigCore" : "projectRig", true, 128);
              } else {
                dispatch("project");
                if (this.dummyRig && !skipRig) dispatch("projectDummy", false, 1);
                if (fit) {
                  dispatch("fitCore", false, 1);
                  dispatch("projectCore");
                }
              }
            }
            if (!skipContacts) {
              // Damage and subdivision precede the first projection each tick.
              if (this.capsuleCount && !skipLimbs) {
                dispatch(!reuseContacts ? "plainIsland" : k === 0 ? "seedIsland" : "reuseIsland");
              } else {
                dispatch(!reuseContacts ? "contact" : k === 0 ? "seedContacts" : "reuseContacts");
              }
            }
          }
          dispatch("finish");
        }
        pass.end();
        const offset = i * frameBytes;
        if (!probe?.resident) this.copyFrame(enc, offset);
        this.ticks += ticks;
        frames.push({ ticks: this.ticks, dispatches: this.dispatches });
      }
      d.queue.submit([enc.finish()]);
      if (probe) {
        await probe.submitted();
        if (probe.resident) {
          if (!probe.final) {
            pending = false;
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
      pending = false;
      const err = await d.popErrorScope();
      if (err) throw Error(err.message);
      if (probe?.final) probe.bytes = new Uint8Array(copy);
      return frames.map((stats, index) => {
        const offset = index * frameBytes;
        const f = new Float32Array(copy, offset, frameBytes / 4),
          u = new Uint32Array(copy, offset, frameBytes / 4);
        const bodies = Array.from({ length: this.n }, (_, i) => {
          const j = i * 24;
          return {
            p: [f[j], f[j + 1], f[j + 2]],
            r: f[j + 3],
            v: [f[j + 4], f[j + 5], f[j + 6]],
            invMass: f[j + 7],
            group: u[j + 12],
            flags: u[j + 13],
            shape: u[j + 14],
            floor: u[j + 15],
            hits: readFour(u, j + 16),
            measure: readFour(f, j + 20),
          };
        });
        const edgeStates = Array.from({ length: this.ne }, (_, i) =>
          readFour(f, this.bytes / 4 + i * 4),
        );
        return { bodies, edgeStates, ...stats };
      });
    } finally {
      this.busy = false;
      if (pending) await d.popErrorScope();
    }
  }
  destroy() {
    for (const b of this.buffers.splice(0)) b.destroy();
  }
}
