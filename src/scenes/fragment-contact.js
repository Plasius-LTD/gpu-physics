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
