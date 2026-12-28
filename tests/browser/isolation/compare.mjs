// Offline receiver-level diagnostics. Never edits or advances a simulation.
export function stringify(value) {
  return JSON.stringify(value, (_, v) => {
    if (typeof v === "number" && !Number.isFinite(v)) throw Error("Nonfinite state");
    return v instanceof Set || ArrayBuffer.isView(v) ? Array.from(v) : v;
  });
}
export function canonical(frame) {
  const {dispatches, metrics, ...body} = frame;
  if ("dispatches" in metrics && dispatches !== metrics.dispatches) throw Error("Dispatch counters disagree");
  const {dispatches: ignored, ...audit} = metrics;
  return stringify({...body, metrics: audit});
}
function first(a,b,path="") {
  if (a === b) return;
  if (a && b && typeof a === "object" && typeof b === "object") {
    for(const key of new Set([...Object.keys(a),...Object.keys(b)])) {
      const result=first(a[key],b[key],path+"."+key);
      if(result) return result;
    }
    return;
  }
  return {path,reference:a,actual:b};
}
export function compare(reference, frames) {
  if (!reference.length || frames.length !== reference.length) throw Error("Missing samples");
  const result={identical:0,firstDifference:null,firstContact:null,firstTopology:null,
    maxPosition:{car:0,dummy:0,debris:0,prop:0},maxSameGroup:0,peakFloorOverlap:0,
    maxEnergyDelta:0,trace:[]};
  const groups=["dormant","car","dummy","debris","prop"];
  const energy=state=>state.bodies.reduce((total,b)=>total+(
    b.group && b.invMass>0 ? b.v.reduce((s,v)=>s+v*v,0)/(2*b.invMass):0),0);
  for(let k=0;k<frames.length;k++) {
    const a=reference[k], b=frames[k], t=a.ticks;
    if(b.ticks!==t || a.bodies.length!==b.bodies.length) throw Error("Mismatched sample");
    const x=canonical(a), y=canonical(b);
    if(x===y) result.identical++;
    else result.firstDifference??={tick:t,...first(JSON.parse(x),JSON.parse(y))};
    const m=b.metrics;
    if(m.pairHits!==a.metrics.pairHits) result.firstContact??=t;
    result.peakFloorOverlap=Math.max(result.peakFloorOverlap,m.maxFloorOverlap);
    let distance=0;
    for(let j=0;j<b.bodies.length;j++) {
      const u=a.bodies[j],v=b.bodies[j];
      if(u.group!==v.group) result.firstTopology??={tick:t,slot:j,from:u.group,to:v.group};
      const group=groups[v.group||u.group];
      if(group==="dormant") continue;
      const delta=Math.hypot(...u.p.map((p,i)=>p-v.p[i]));
      distance=Math.max(distance,delta);
      result.maxPosition[group]=Math.max(result.maxPosition[group],delta);
      if(u.group===v.group)result.maxSameGroup=Math.max(result.maxSameGroup,delta);
    }
    const kinetic=energy(b);
    result.maxEnergyDelta=Math.max(result.maxEnergyDelta,Math.abs(kinetic-energy(a)));
    result.trace.push({tick:t,distance,kinetic,pairHits:m.pairHits,carSpeed:m.carSpeed,
      broken:m.broken,crush:m.crushDistance,overlap:m.maxFloorOverlap,micro:m.microFragments});
  }
  result.exact=result.identical===frames.length;
  return result;
}
