// Optional untimed diagnostics. Per-body scratch records use quantized solver
// impulses. Accumulation runs once per body after all simultaneous contacts.
export const workSize = (n, e) => 3885 + 56 * n + 2 * e + 3840 * 12;
export const workShader = `
fn saveWork(index:u32,w:f32){
 let prev=bitcast<f32>(atomicLoad(&logbook[index]));
 atomicStore(&logbook[index],bitcast<u32>(prev+w));
}
fn item(i:u32)->u32{return 3885u+56u*i;}
fn share(a:u32,b:u32,kind:u32,q:vec3i){
 let off=select(0u,16u,kind>=8u);
 for(var k=0u;k<3u;k++){
 atomicAdd(&logbook[item(a)+off+3u*kind+k],bitcast<u32>(q[k]));
 atomicSub(&logbook[item(b)+off+3u*kind+k],bitcast<u32>(q[k]));
 }
}
fn book(a:u32,b:u32,kind:u32,portion:vec3f){
 let part=vec3i(round(portion*scale));
 share(a,b,kind,part);
 share(a,b,0u,booked-part);
}
fn readWork(i:u32,k:u32,mid:vec3f)->vec3i{
 var q=vec3i(0);
 for(var j=0u;j<3u;j++){q[j]=bitcast<i32>(atomicExchange(&logbook[item(i)+select(0u,16u,k>=8u)+k*3u+j],0u));}
 saveWork(item(i)+select(24u,44u,k>=8u)+k,dot(mid,vec3f(q)/scale));return q;
}
fn observe(i:u32,j:u32,q:vec4f,velocity:vec3f,inv:f32,mag:f32){
 // One witness per active substep. The winning pair may vary with scheduling.
 let base=3885u+56u*N+2u*E+12u*atomicLoad(&logbook[44]);
 if(atomicCompareExchangeWeak(&logbook[base],0u,i+1u).exchanged){
 atomicStore(&logbook[base+1u],j);
 for(var k=0u;k<3u;k++){
 atomicStore(&logbook[base+2u+k],bitcast<u32>(q[k]));
 atomicStore(&logbook[base+5u+k],bitcast<u32>(velocity[k]));
 }
 atomicStore(&logbook[base+8u],bitcast<u32>(q.w));
 atomicStore(&logbook[base+9u],bitcast<u32>(inv));
 atomicStore(&logbook[base+10u],bitcast<u32>(mag));
 }
}
`;
export const tallyShader = `
 let mid=.5*(a.v.xyz+v);
 var sum=vec3i(0);
 for(var k=0u;k<12u;k++){sum+=readWork(i,k,mid);}
 if(any(sum!=gathered)){atomicAdd(&logbook[item(i)+38u],1u);}
 let dv=select(vec3f(0),-4500.*dt*a.v.xyz, i>=deck&&i<wall&&a.reaction.w==0.);
 saveWork(item(i)+32u,dot(mid,ext-dv));
 saveWork(item(i)+33u,dot(mid,dv));
 saveWork(item(i)+34u,-9.81*m*dt*mid.y);
`;
export function readBudget(model, f, w, row) {
  const { parts, edges } = model,
    x = new Float32Array(w.buffer, w.byteOffset, w.length),
    work = Array(16).fill(0);
  let kinetic = 0,
    potential = 0,
    elastic = 0,
    release = 0,
    failure = 0;
  for (const [i, b] of parts.entries()) {
    const k = i * 20,
      m = f[k + 3],
      base = 3885 + i * 56;
    for (let j = 0; j < 4; j++) work[12 + j] += x[base + 52 + j];
    if (w[base + 38])
      throw Error("Missing impulse channel " + i + " frame " + row.frame);
    for (let j = 0; j < 12; j++) work[j] += x[base + 24 + j];
    if (m === 0) continue;
    potential += m * 9.81 * f[k + 1];
    for (let j = 0; j < 3; j++)
      kinetic +=
        m * (0.5 * f[k + 4 + j] ** 2 + 0.2 * b.r * b.r * f[k + 16 + j] ** 2);
    if (i >= model.deck && i < model.wall && !f[k + 15])
      elastic += 180000 * b.p.reduce((s, r, j) => s + (r - f[k + j]) ** 2, 0);
  }
  const start = 3885 + parts.length * 56;
  for (let i = 0; i < edges.length; i++) {
    const k = parts.length * 20 + i * 16 + 12;
    if (f[k] !== -1) elastic += f[k + 3];
    release += x[start + 2 * i];
    failure += x[start + 2 * i + 1];
  }
  const witnesses = [];
  for (
    let step = (row.frame - 1) * 32;
    step >= 0 && step < row.frame * 32;
    step++
  ) {
    const base = start + 2 * edges.length + 12 * step;
    if (w[base])
      witnesses.push({
        step,
        i: w[base] - 1,
        j: w[base + 1],
        normal: Array.from(x.slice(base + 2, base + 5)),
        velocity: Array.from(x.slice(base + 5, base + 8)),
        depth: x[base + 8],
        inv: x[base + 9],
        impulse: x[base + 10],
      });
  }
  return { kinetic, potential, elastic, work, release, failure, witnesses };
}

// Independent reconstruction of the normal law from sampled pre-impulse data.
// Tangential work includes the torque applied to the tyres.
export function checkContact({ normal, velocity, depth, inv, impulse }) {
  const vn = normal.reduce((s, n, i) => s + n * velocity[i], 0);
  const expected =
    (0.67 * Math.max(0, Math.min(9, 0.21 * 1920 * depth) - vn)) / inv;
  const error = Math.abs(impulse - expected);
  if (!(
    depth > 0 &&
    inv > 0 &&
    impulse > 0 &&
    Math.abs(Math.hypot(...normal) - 1) < 0.0001 &&
    error < 0.0001 + 0.00001 * expected
  ))
    throw Error("Invalid contact impulse");
  return error;
}
export function verifyYardWork({ rows, budgets, ledger, model }) {
  if (
    !budgets ||
    budgets.length !== 121 ||
    rows.length !== 121 ||
    ledger?.length !== 121
  )
    throw Error("Incomplete work trace");
  const start = budgets[0],
    end = budgets.at(-1);
  let peakResidual = 0,
    maxContactError = 0,
    samples = 0,
    peakForce = 0;
  const curve = [];
  for (const [i, r] of budgets.entries()) {
    const loss = start.kinetic - r.kinetic;
    const residual = loss + r.work.reduce((a, b) => a + b, 0);
    peakResidual = Math.max(peakResidual, Math.abs(residual));
    if (!(
      r.work.length === 16 &&
      Math.abs(residual) < 0.5 + 0.00005 * start.kinetic &&
      rows[i].crush.vehicleJ <= r.kinetic + 0.01
    ))
      throw Error("Kinetic work mismatch " + i + " " + residual);
    for (const w of r.witnesses) {
      if (!(
        w.i < model.deck &&
        w.j >= model.wall &&
        w.j < model.props &&
        w.step >= 32 * (i - 1) &&
        w.step < 32 * i &&
        Math.abs(w.inv - 1 / model.parts[w.i].m - 1 / model.parts[w.j].m) <
          0.00001
      ))
        throw Error("Invalid contact source");
      maxContactError = Math.max(maxContactError, checkContact(w));
      samples++;
    }
    const forward = ledger[i].vehicle[0] + ledger[i].vehicleRubble[0];
    const force = i ? 60 * (forward - curve[i - 1].forward) : 0;
    peakForce = Math.max(peakForce, force);
    curve.push({
      frame: i,
      forward,
      force,
      crush: rows[0].crush.nose - rows[i].crush.nose,
      plasticJ: rows[i].crush.plasticJ,
      kinetic: r.kinetic,
      wallJ: rows[i].crush.wallJ + rows[i].crush.rubbleJ,
    });
  }
  if (!samples) throw Error("Missing contact witnesses");
  const w = end.work;
  const loss =
    start.kinetic -
    end.kinetic +
    start.potential -
    end.potential +
    start.elastic -
    end.elastic;
  const gravityResidual = start.potential - end.potential - w[10];
  const elasticTransfer = -w[0] - w[8] + start.elastic - end.elastic;
  const fold = rows.at(-1).crush.plasticJ;
  const reported = (rows[0].energy - rows.at(-1).energy) * start.kinetic;
  if (Math.abs(reported - loss) > 0.05 || !Number.isFinite(reported))
    throw Error("Mechanical balance mismatch");
  const channels = {
    normalVehicleWall: -w[7],
    normalOther: -w[3],
    frictionOther: -w[4],
    frictionVehicleWall: -w[12],
    frictionTyres: -w[13] - w[11],
    frictionYardDeck: -w[14],
    foldDamping: -w[15],
    capsule: -w[5],
    neck: -w[6],
    vehicleDamping: -w[1],
    otherDamping: -w[2],
    foundationDamping: -w[9],
    fold,
    fracture: end.failure,
    subdivisionRelease: end.release,
    unresolvedSpring: elasticTransfer - fold - end.failure - end.release,
    gravityResidual,
  };
  const numerical = loss - Object.values(channels).reduce((x, y) => x + y, 0);
  if (!Number.isFinite(numerical) || Math.abs(numerical) > peakResidual + 0.001)
    throw Error("Non-finite energy ledger");
  return {
    loss,
    reported,
    channels,
    numerical,
    peakResidual,
    samples,
    maxContactError,
    peakForce,
    curve,
  };
}
