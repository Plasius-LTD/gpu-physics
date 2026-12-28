// The parent sphere is partitioned by the three coordinate planes.
// The external shell sees each clipped octant. Its AABB is still the
// child cube. Project into the orthant first, then onto the radius.
// A centre inside the octant is already beyond the penetration gate.
export const octantContact = /* wgsl */ `
 var delta=p+t*line-x;
 var limit=extent;
 if(kind==2u && i<firstChild){
   let bits=a-firstChild;
   let signAxis=select(vec3f(-1.),vec3f(1.),(vec3u(bits)&vec3u(1u,2u,4u))!=vec3u(0u));
   let fromCentre=x-p+signAxis*r;
   let local=max(signAxis*fromCentre,vec3f(0));
   let projection=local*min(1.,(2.*r)/max(length(local),1e-8));
   delta=signAxis*projection-fromCentre;
   limit=radius(i);
 }
 if(dot(delta,delta)>=limit*limit){return vec3f(0);}
 let dist=length(delta);let n=delta/max(dist,1e-7);
 let depth=limit-dist;
`;

// The unit normal points from the shell toward the fragment.
// Resolve the normal velocity attainable after projecting onto both
// unilateral supports. A body separating from a plane retains its DOF.
export const supportedImpulse = /* wgsl */ `
 var j=.7*max(0.,select(.18,.35,kind==2u)*depth/u.dt-dot(v,n))/inv;
 if(kind==2u&&i<firstChild){
  let shift=u.speed*((pose[0].z+state[i].v.w)*u.dt);
  let wall=n.x>0. && p.x+shift+r>=u.wall-.00002;
  let floorHit=n.y<0. && p.y<=r+.00002;
  if(wall||floorHit){
   let free=vec3f(select(n.x,0.,wall),select(n.y,0.,floorHit),n.z);
   let effective=1./nodes[i].y+dot(free,free)/nodes[a].y;
   let speedTarget=min(3.,.25*depth/u.dt);
   j=.7*max(0.,speedTarget-dot(v,n))/effective;
  }
 }
`;

// Sibling contacts can be blocked at either end. The pair receives
// equal and opposite impulses. Only directions pushed into a support
// lose mobility. A given normal component can be blocked at one end.
export const siblingImpulse = /* wgsl */ `
 if(kind==2u&&i>=firstChild){
  let shift=u.speed*((pose[0].z+state[i].v.w)*u.dt);
  let right=vec2<bool>(n.x>0. && p.x+shift+r>=u.wall-.00002,n.y<0. && p.y<=r+.00002);
  let left=vec2<bool>(n.x<0. && x.x+shift+radius(i)>=u.wall-.00002,n.y>0. && x.y<=radius(i)+.00002);
  if(any(left)||any(right)){
   let freeA=vec3f(select(n.xy,vec2f(0),left),n.z);
   let freeB=vec3f(select(n.xy,vec2f(0),right),n.z);
   let effective=dot(freeA,freeA)/nodes[i].y+dot(freeB,freeB)/nodes[a].y;
   j=.7*max(0.,min(3.,.25*depth/u.dt)-dot(v,n))/effective;
  }
 }
`;

// Axis-aligned equal-radius clipped siblings. In A's signed coordinates,
// same-facing offsets consume squared radius at one endpoint. Opposed
// axes must all have positive span, bounded by the two remaining radii.
// Use the smallest support gap among the planes and curved tangent.
// This is a separating direction, not a general minimum translation.
export const clippedPairs = /* wgsl */ `
var<workgroup> pairBits:atomic<u32>;
fn orientation(bits:u32)->vec3f{
 return select(vec3f(-1.),vec3f(1.),(vec3u(bits)&vec3u(1u,2u,4u))!=vec3u(0u));
}
fn clippedPair(a:vec3f,b:vec3f,r:f32,i:u32,j:u32)->vec4f{
 let s=orientation(i);let flip=orientation(j)!=s;
 let R=2.*r;
 let d=(b-a)*s+select(vec3f(0),vec3f(R),flip);
 let o=select(vec3f(0),d,flip);
 let same=d-o;
 let pos=max(same,vec3f(0));let neg=min(same,vec3f(0));
 let remaining=vec2f(R*R)-vec2f(dot(pos,pos),dot(neg,neg));
 if(any(remaining<=vec2f(0))||any(select(vec3f(1),o,flip)<=vec3f(0))){return vec4f(0);}
 let h=sqrt(remaining);let span=length(o);
 if(span>=h.x+h.y){return vec4f(0);}
 let grad=pos/h.x+neg/h.y+o/span;
 var best=vec4f(grad,h.x+h.y-span)/length(grad);
 for(var k=0u;k<3u;k++){
  if(flip[k]&&o[k]<best.w){best=vec4f(0,0,0,o[k]);best[k]=-1.;}
 }
 let la=length(pos);let lb=length(neg);
 if(R-la<best.w&&la>0.){best=vec4f(pos/la,R-la);}
 if(R-lb<best.w&&lb>0.){best=vec4f(neg/lb,R-lb);}
 return vec4f(best.xyz*s,best.w);
}
`;
export const clippedContact = octantContact
  .replace(
    "let n=delta/max(dist,1e-7);\n let depth=limit-dist;",
    `var n=delta/max(dist,1e-7);
 var depth=limit-dist;
 if(kind==2u&&i>=firstChild){
  let l=i-firstChild;let h=a-firstChild;
  let hit=clippedPair(x,p,r,l,h);
  if(hit.w<=0.){return vec3f(0);}
  n=hit.xyz;depth=hit.w;
  atomicOr(&pairBits,1u<<((h*(h-1u))/2u+l));
 }`,
  )
  .replace(
    "if(dot(delta,delta)>=limit*limit)",
    "if(!(kind==2u&&i>=firstChild)&&dot(delta,delta)>=limit*limit)",
  );

// Inside the solid, projection alone yields a zero vector. Choose
// the nearest exit plane or radial cap with deterministic tie order.
export const interiorBall = /* wgsl */ `
 let signedLocal=signAxis*fromCentre;
 if(all(signedLocal>=vec3f(0))&&length(signedLocal)<=2.*p.w){
  var exitDepth=2.*p.w-length(signedLocal);
  n=fromCentre/max(length(fromCentre),1e-8);
  for(var k=0u;k<3u;k++){
   if(signedLocal[k]<exitDepth){exitDepth=signedLocal[k];n=vec3f(0);n[k]=-signAxis[k];}
  }
  depth=b.p.w+exitDepth;
 }`;
