// Optional untimed diagnostics. Per-body scratch records use quantized solver
// impulses. Accumulation runs once per body after all simultaneous contacts.
export const workSize = (n, e) => 7725 + 56 * n + 2 * e + (7680 + 360) * 18;
export const workShader = `
fn metering()->bool{return arrayLength(&logbook)>7725u;}
fn saveWork(index:u32,w:f32){
 if(!metering()){return;}
 let prev=bitcast<f32>(atomicLoad(&logbook[index]));
 atomicStore(&logbook[index],bitcast<u32>(prev+w));
}
fn item(i:u32)->u32{return 7725u+56u*i;}
fn share(a:u32,b:u32,kind:u32,q:vec3i){
 if(!metering()){return;}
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
fn observe(i:u32,j:u32,q:vec4f,velocity:vec3f,inv:f32,mag:f32,slot:u32){
 if(!metering()){return;}
 // One witness per active substep. The winning pair may vary with scheduling.
 let base=7725u+56u*N+2u*E+18u*slot;
 if(atomicCompareExchangeWeak(&logbook[base],0u,i+1u).exchanged){
 atomicStore(&logbook[base+1u],j);
 atomicStore(&logbook[base+11u],atomicLoad(&logbook[44]));
 for(var k=0u;k<3u;k++){
 atomicStore(&logbook[base+12u+k],bitcast<u32>(booked[k]));
 atomicStore(&logbook[base+15u+k],bitcast<u32>(s[i].spin[k]));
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
      base = 7725 + i * 56;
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
  const start = 7725 + parts.length * 56;
  for (let i = 0; i < edges.length; i++) {
    const k = parts.length * 20 + i * 16 + 12;
    if (f[k] !== -1) elastic += f[k + 3];
    release += x[start + 2 * i];
    failure += x[start + 2 * i + 1];
  }
  const witnesses = [],
    steps = model.barrier ? 64 : 32;
  const slip = [];
  for (let k = 0; row.frame && k < steps + 3; k++) {
    const slot =
      k < steps
        ? (row.frame - 1) * steps + k
        : 7680 + (row.frame - 1) * 3 + k - steps;
    const base = start + 2 * edges.length + 18 * slot;
    if (w[base])
      (k < steps ? witnesses : slip).push({
        step: w[base + 11],
        applied: Array.from(
          w.slice(base + 12, base + 15),
          (v) => (v | 0) / 65536,
        ),
        spin: Array.from(x.slice(base + 15, base + 18)),
        i: w[base] - 1,
        j: w[base + 1],
        normal: Array.from(x.slice(base + 2, base + 5)),
        velocity: Array.from(x.slice(base + 5, base + 8)),
        depth: x[base + 8],
        inv: x[base + 9],
        impulse: x[base + 10],
      });
  }
  return {
    kinetic,
    potential,
    elastic,
    work,
    release,
    failure,
    witnesses,
    slip,
  };
}

// Independent reconstruction of the normal law from sampled pre-impulse data.
// Tangential work includes the torque applied to the tyres.
export function checkContact(
  { normal, velocity, depth, inv, impulse },
  hz = 1920,
) {
  const vn = normal.reduce((s, n, i) => s + n * velocity[i], 0);
  const expected =
    (0.67 * Math.max(0, Math.min(9, 0.21 * hz * depth) - vn)) / inv;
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
// Independently reconstruct the Coulomb and low-slip branches from the
// actual fixed-point pair impulse, including the wheel contact arm.
export function verifySlip(w, body) {
  const n = w.normal,
    v = w.velocity,
    tyre = body.kind === "wheel";
  const [x, y, z] = w.spin,
    r = tyre ? body.r : 0;
  const spin = [y * n[2] - z * n[1], z * n[0] - x * n[2], x * n[1] - y * n[0]];
  const vn = v.reduce((s, t, i) => s + t * n[i], 0);
  const slip = v.map((t, i) => t - vn * n[i] - r * spin[i]);
  const speed = Math.hypot(...slip),
    cap = (tyre ? 0.6 : 0.26) * w.impulse;
  const slope = tyre ? 1 / (w.inv + 2.5 / body.m) : 0.24 / w.inv;
  const factor = Math.min(cap / Math.max(1e-7, speed), slope);
  const error = Math.hypot(
    ...n.map((t, i) => w.applied[i] - t * w.impulse + factor * slip[i]),
  );
  if (!(error < 0.00004 + 0.00001 * w.impulse))
    throw Error("Tangential impulse mismatch");
  return { error, capped: cap < speed * slope };
}
export function verifyYardWork({ rows, budgets, ledger, model }) {
  if (
    !budgets ||
    budgets.length !== 121 ||
    rows.length !== 121 ||
    ledger?.length !== 121
  )
    throw Error("Incomplete work trace");
  const steps = model.barrier ? 64 : 32;
  const start = budgets[0],
    end = budgets.at(-1);
  let peakResidual = 0,
    maxContactError = 0,
    samples = 0,
    peakForce = 0;
  const curve = [],
    friction = { samples: 0, capped: 0, tyres: 0, deck: 0, maxError: 0 };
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
        w.step >= steps * (i - 1) &&
        w.step < steps * i &&
        Math.abs(w.inv - 1 / model.parts[w.i].m - 1 / model.parts[w.j].m) <
          0.00001
      ))
        throw Error("Invalid contact source");
      maxContactError = Math.max(maxContactError, checkContact(w, steps * 60));
      samples++;
    }
    for (const w of [...r.witnesses, ...(r.slip ?? [])]) {
      if (!w.applied) continue;
      if (w.step < (i - 1) * steps || w.step >= i * steps)
        throw Error("Invalid friction step");
      checkContact(w, steps * 60);
      const { error, capped } = verifySlip(w, model.parts[w.i]);
      friction.samples++;
      if (capped) friction.capped++;
      if (model.parts[w.i].kind === "wheel") friction.tyres++;
      if (model.parts[w.i].kind === "deck") friction.deck++;
      friction.maxError = Math.max(friction.maxError, error);
    }
    const dampingWork = [1, 2, 9, 15].reduce(
      (s, j) => s + r.work[j] - (budgets[i - 1]?.work[j] ?? 0),
      0,
    );
    const foldDampingWork = r.work[15] - (budgets[i - 1]?.work[15] ?? 0);
    const forward = ledger[i].vehicle[0] + ledger[i].vehicleRubble[0];
    const force = i ? 60 * (forward - curve[i - 1].forward) : 0;
    peakForce = Math.max(peakForce, force);
    curve.push({
      frame: i,
      dampingWork,
      foldDampingWork,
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
    friction,
  };
}

// Power iteration on M^-1/2 C M^-1/2 for vehicle axial dashpots only.
// This is a lower bound for the fastest damping mode, not a CFL guarantee.
export function assessYardMode({ model, poses }, frame) {
  if (model.support !== "fold" || model.rateLimited || !poses[frame])
    throw Error("Need a mapped linear-damping fold pose");
  const { xyz, failed } = poses[frame],
    gone = new Set(failed),
    mass = model.parts.map((p) => Math.sqrt(p.m));
  let pair = 0;
  const links = [];
  for (const [i, e] of model.edges.entries()) {
    const { a, b, damping: c } = e;
    if (gone.has(i) || a >= 234 || b >= 234 || !c) continue;
    if (e.shear) throw Error("Expected axial damping");
    const d = [0, 1, 2].map((j) => xyz[3 * b + j] - xyz[3 * a + j]);
    const length = Math.max(Math.hypot(...d), 1e-6);
    links.push({ a, b, k: e.k, c, n: d.map((x) => x / length) });
    pair = Math.max(pair, c * (1 / mass[a] ** 2 + 1 / mass[b] ** 2));
  }
  let v = Float64Array.from({ length: 702 }, (_, i) => Math.sin(i + 1));
  for (let k = 0; k < 100; k++) {
    const norm = Math.hypot(...v);
    if (!(norm > 0)) throw Error("No damping mode");
    v = v.map((x) => x / norm);
    const q = new Float64Array(v.length);
    for (const { a, b, c, n } of links) {
      let rate = 0;
      for (let j = 0; j < 3; j++)
        rate += n[j] * (v[3 * b + j] / mass[b] - v[3 * a + j] / mass[a]);
      for (let j = 0; j < 3; j++) {
        q[3 * a + j] -= (c * n[j] * rate) / mass[a];
        q[3 * b + j] += (c * n[j] * rate) / mass[b];
      }
    }
    if (k === 99) {
      const lambda = q.reduce((s, x, j) => s + x * v[j], 0),
        gain = (hz) => v.reduce((s, x, j) => s + (x - q[j] / hz) ** 2, 0);
      const peak = Math.max(...v.map(Math.abs));
      const node = Math.floor(v.findIndex((x) => Math.abs(x) === peak) / 3);
      // Rayleigh test for the frozen elastic, axial tangent. At multiplier
      // -1 the Verlet-like kick/drift recurrence has 4M - 2hC - h²K.
      const stiffness = links.reduce((total, { a, b, k, n }) => {
        const projected = n.reduce(
          (value, axis, j) =>
            value + axis * (v[3 * b + j] / mass[b] - v[3 * a + j] / mass[a]),
          0,
        );
        return total + k * projected * projected;
      }, 0);
      const index = (hz) => ((2 * lambda) / hz + stiffness / (hz * hz)) / 4;
      return {
        frame,
        node,
        degree: links.filter((e) => e.a === node || e.b === node).length,
        pair,
        lambda,
        stiffness,
        originalIndex: index(1920),
        refinedIndex: index(3840),
        originalGain: gain(1920),
        refinedGain: gain(3840),
      };
    }
    v = q;
  }
}
