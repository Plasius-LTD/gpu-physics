// The rack shares the AA contact step, floor and platen. One group per
// world. Every lane reads the old poses before any sphere is advanced.
export function attachRack(mesh, layout, omit = false) {
  if (!["rack", "dense"].includes(layout))
    throw new RangeError("Unknown rack layout");
  const rows = layout === "dense" ? 5 : 3;
  const count = (rows * (rows + 1)) / 2;
  const balls = new Float32Array(32 * (2 + count));
  balls.set(mesh.balls);
  let index = 2;
  for (let row = 0; row < rows; row++)
    for (let j = 0; j <= row; j++) {
      const offset = (row % 2) * 0.24;
      balls.set(
        [
          3.04 - offset - 0.655 * j,
          0.3,
          7.65 + 0.6 * row,
          0.3,
          0,
          0,
          0,
          6,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          1,
        ],
        32 * index++,
      );
    }
  mesh.balls = balls;
  mesh.rack = mesh.rig.cabin.rack = { count, layout, omit };
}

// Reuse the signed fragment narrow phase, central impulse and rough floor
// integrator. Quantize the same shell impulse at both ends for a race-free
// parallel reduction. All ball pairs use the same canonical argument order.
export function rackShader({ count, omit }) {
  return `
const ballCount=${count + 2}u;
var<workgroup> extra:array<atomic<i32>,${5 * count}>;
fn rackContact(i:u32,p:vec4f,v:vec4f)->vec4f{
 var sum=vec4f(0);
 for(var j=2u;j<ballCount;j++){
  let other=balls[j];
  if(u.full==0u&&any(abs(p.xyz-other.p.xyz)>vec3f(p.w+other.p.w+.00001))){continue;}
  let hit=fragmentBall(i,p,v,other);
  if(hit.w>0.){
   let base=(j-2u)*5u;
   let impulse=vec3i(round(hit.xyz*1048576.));
   atomicMax(&extra[base+4u],bitcast<i32>(hit.w));
   if(any(impulse!=vec3i(0))){
    for(var k=0u;k<3u;k++){atomicAdd(&extra[base+k],impulse[k]);}
    atomicAdd(&extra[base+3u],1);
    sum+=vec4f(vec3f(impulse)/1048576.,1.);
   }
  }
 }
 return sum;
}
fn rackStep(i:u32,slot:u32)->Ball{
 let old=balls[i];
 var total=vec4f(0);var depth=0.;var journal=slot;
 if(i==0u){total=primary[0];depth=depths[0].x;}
 else if(i==1u){total=secondary[0];depth=depths[0].y;journal+=32u;}
 else{
  let base=(i-2u)*5u;
  for(var k=0u;k<3u;k++){total[k]=f32(atomicLoad(&extra[base+k]))/1048576.;}
  total.w=f32(atomicLoad(&extra[base+3u]));
  depth=bitcast<f32>(atomicLoad(&extra[base+4u]));
  journal+=124u+(i-2u)*32u;
 }
 var pair=vec4f(0);var hits=0.;var maskBits=0u;var overlap=0u;
 for(var j=0u;j<ballCount;j++){
  if(i==j){continue;}
  ${omit ? "if(max(i,j)>=2u){continue;}" : ""}
  let a=balls[min(i,j)];let b=balls[max(i,j)];
  if(u.full==0u&&any(abs(a.p.xyz-b.p.xyz)>vec3f(a.p.w+b.p.w+.00001))){continue;}
  let f=collide(a.p,a.v,b);
  let d=b.p.xyz-a.p.xyz;let reach=a.p.w+b.p.w; if(dot(d,d)<reach*reach){overlap|=1u<<j;}if(dot(f.xyz,f.xyz)>0.){hits+=1.;maskBits|=1u<<j;}
  pair=vec4f(pair.xyz+select(-f.xyz,f.xyz,i>j),max(pair.w,f.w));
 }
 ledger[124u+(ballCount-2u)*32u+i]=vec2f(f32(maskBits),f32(overlap));
 var result=roll(old,total,pair,depth,journal);
 result.events.y=old.events.y+hits;
 return result;
}`;
}

export const rackAdvance = (fused) => `
 workgroupBarrier();
 var nextBall:Ball;
 if(i==0u){ledger[64u+u32(state[0].v.w)%32u]=vec2f(select(0.,1.,needed),1.);}
 if(i<ballCount){nextBall=rackStep(i,u32(state[0].v.w)%32u);}
 storageBarrier();
 if(i<ballCount){balls[i]=nextBall;}
 storageBarrier();
 workgroupBarrier();
 ${fused ? "advance(vec3u(i,0u,0u));" : ""}
}
`;
