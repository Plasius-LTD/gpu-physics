// Fixed C5 layout. No mutation of the retiring parent while another
// workgroup still reads its frozen state. Only the next dispatch commits it.
export const partitions = (grid) => /* wgsl */ `
struct Transfers {
  primary:array<vec4f,256>, secondary:array<vec4f,256>,
  depth:array<vec2f,256>, kick:array<vec4f,242>,
  reaction:array<atomic<i32>,69>, counts:array<atomic<u32>,7>,
  touched:atomic<u32>, slot:u32, birth:u32, sourceD:vec4f, sourceV:vec4f,
}
@group(0) @binding(10) var<storage,read_write> transfer:Transfers;
fn sourceOf(i:u32)->u32{
 return select(i,parentId,i>=firstChild && state[parentId].d.w==0.);
}
// Each of four groups reads the same 15 passenger spheres. A lane owns
// one bound and a fixed binary tree preserves the exact minima and maxima.
var<workgroup> low:array<vec3f,16>;
var<workgroup> high:array<vec3f,16>;
fn prepareContact(i:u32){
 let lane=i%64u;
 if(lane<16u){
  let j=person+min(lane,14u);
  let c=centre(j);let r=vec3f(radius(j)+.0001);
  low[lane]=c-r;high[lane]=c+r;
 }
 for(var step=8u;step>0u;step>>=1u){
  workgroupBarrier();
  if(lane<step){
   low[lane]=min(low[lane],low[lane+step]);
   high[lane]=max(high[lane],high[lane+step]);
  }
 }
 workgroupBarrier();
 let spawn=state[parentId].d.w==0. && breaking();
 if(i==0u){
  transfer.birth=select(0u,1u,spawn);
  transfer.slot=u32(state[0].v.w)%32u;
  if(spawn){transfer.sourceD=state[parentId].d;transfer.sourceV=state[parentId].v;}
 }
 var ca=vec4f(0);var cb=vec4f(0);
 if(i<u.cells && select(live(i),i!=parentId,spawn)){
  let id=sourceOf(i);
  let shift=u.speed*((pose[0].z+state[id].v.w)*u.dt);
  let rest=nodes[u.cells+i];
  let p=rest+vec4f(state[id].d.xyz+vec3f(shift,0,0),0);
  let v=vec4f(state[id].v.xyz+vec3f(u.speed,0,0),nodes[i].y);
  if(u.full!=0u || all(abs(p.xyz-balls[0].p.xyz)<=vec3f(p.w+balls[0].p.w+1e-5))){ca=collide(p,v,balls[0]);}
  if(u.full!=0u || all(abs(p.xyz-balls[1].p.xyz)<=vec3f(p.w+balls[1].p.w+1e-5))){cb=collide(p,v,balls[1]);}
  if(ca.w>0. || cb.w>0.){atomicStore(&transfer.touched,1u);}
  transfer.depth[i]=vec2f(ca.w,cb.w);
  ca.w=select(0.,1.,dot(ca.xyz,ca.xyz)>0.);
  cb.w=select(0.,1.,dot(cb.xyz,cb.xyz)>0.);
  var impulse=ca+cb;
  impulse+=vec4f(localContacts(i),0.);
  impulse+=vec4f(neckImpulse(i),0.);
  transfer.kick[i]=impulse;
 }else{
  transfer.depth[i]=vec2f(0);
  if(i<u.cells){transfer.kick[i]=vec4f(0);}
 }
 transfer.primary[i]=ca;transfer.secondary[i]=cb;
}

// All incoming terms have been written by the previous dispatch. Keep
// the 256-term addition tree in the same order, using 64 lanes for the
// first two levels. No lane changes the other sphere's frozen input.
fn resolveBalls(i:u32){
 if(i==0u){
  reduce=atomicExchange(&transfer.touched,0u);
  ledger[99]+=vec2f(f32(atomicExchange(&transfer.counts[6],0u)),0.);
 }
 if(i<3u){
  let prev=ledger[96u+i];
  ledger[96u+i]=vec2f(prev.x+f32(atomicExchange(&transfer.counts[i],0u)),max(prev.y,bitcast<f32>(atomicExchange(&transfer.counts[i+3u],0u))));
 }
 let needed=workgroupUniformLoad(&reduce)!=0u || u.full!=0u;
 let a=balls[0];let b=balls[1];
 if(needed){
  primary[i]=(transfer.primary[i]+transfer.primary[i+128u])+(transfer.primary[i+64u]+transfer.primary[i+192u]);
  secondary[i]=(transfer.secondary[i]+transfer.secondary[i+128u])+(transfer.secondary[i+64u]+transfer.secondary[i+192u]);
  depths[i]=max(max(transfer.depth[i],transfer.depth[i+128u]),max(transfer.depth[i+64u],transfer.depth[i+192u]));
  for(var stride=32u;stride>0u;stride>>=1u){
   workgroupBarrier();
   if(i<stride){
    primary[i]+=primary[i+stride];secondary[i]+=secondary[i+stride];
    depths[i]=max(depths[i],depths[i+stride]);
   }
  }
 }
 workgroupBarrier();
 storageBarrier();
 if(i<2u){
  let slot=transfer.slot;
  let pair=collide(a.p,a.v,b);
  if(i==0u){
   ledger[64u+slot]=vec2f(select(0.,1.,needed),1.);
   balls[0]=roll(a,primary[0],vec4f(-pair.xyz,pair.w),depths[0].x,slot);
  }else{
   balls[1]=roll(b,secondary[0],pair,depths[0].y,slot+32u);
  }
 }
}
@compute @workgroup_size(64) fn exchange(@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_index) lane:u32){${grid ? "replica=group.y;" : ""}
 if(group.x==4u){resolveBalls(lane);return;}
 let i=group.x*64u+lane;
 if(i>=u.cells){return;}
 if(transfer.birth!=0u){
  let v=transfer.sourceV;
  if(i==parentId){state[i].d.w= -(pose[0].z+v.w+1.);}
  if(i>=firstChild){
   state[i].d=vec4f(transfer.sourceD.xyz,1.);state[i].v=v;
   let slot=100u+3u*(i-firstChild);
   ledger[slot]=state[i].d.xy;
   ledger[slot+1u]=vec2f(state[i].d.z,state[i].v.x);
   ledger[slot+2u]=state[i].v.yz;
  }
 }
 kick[i]=transfer.kick[i];
 if((i>=person&&i<person+15u)||i>=firstChild){
  let j=3u*select(i-person,15u+i-firstChild,i>=firstChild);
  let q=vec3f(f32(atomicExchange(&transfer.reaction[j],0)),f32(atomicExchange(&transfer.reaction[j+1u],0)),f32(atomicExchange(&transfer.reaction[j+2u],0)));
  kick[i]-=vec4f(q/1048576.,0.);
 }
 advance(vec3u(i,0u,0u));
}
`;
