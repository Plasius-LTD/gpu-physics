import { workSize, workShader, tallyShader, readBudget } from "./yard-work.js";
import { sampleCrush } from "./crush-audit.js";
// Numerical fixture, SI units. One world and one frozen pose per microstep.
import { impactMesh } from "./impact.js";
import { clippedPairs } from "./fragment-contact.js";
import { requestSceneDevice } from "./crash-gpu.js";
const frames = 120,
  stride = 20;
export function materialYard(
  speed = 12,
  overload = false,
  masonry = false,
  striker = false,
  support = "original",
  barrier = false,
) {
  if (!["original", "seated", "braced", "truss", "fold"].includes(support))
    throw RangeError("Unknown support model");
  if (![1.5, 6, 12].includes(speed))
    throw RangeError("Use approach speed 1.5, 6 or 12");
  const mesh = impactMesh(true, { split: true }),
    cabin = mesh.rig.cabin;
  const parts = mesh.cells.map(({ p, r, m, material }, i) => ({
    p: [p[0] + 4.24 - (i >= 222 && i < 228 ? 0.06 : 0), p[1], p[2]],
    r,
    m: i >= 210 ? (i >= 234 ? 0.3 : 2.4) : m,
    kind:
      i >= 234
        ? "child"
        : i >= 210
          ? "panel"
          : i >= 195
            ? "passenger"
            : i >= 191
              ? "wheel"
              : material,
    box: false,
  }));
  // Rebuild the rest axes with tyres tangent to the surface. All component
  // masses, tyre radii, wheel spin, deck springs and link limits are retained.
  if (support !== "original")
    for (const i of cabin.wheels) parts[i].p[1] = parts[i].r;
  const edges = [];
  function tie(a, b, kind, k, limit, yieldAt = 0, shear = 0, damping = 45) {
    const d = parts[b].p.map((v, i) => v - parts[a].p[i]);
    edges.push({ a, b, d, kind, k, limit, yieldAt, shear, damping });
  }
  mesh.links.forEach((list, a) => {
    for (const e of list)
      if (e.sign > 0) {
        const type = e.kind;
        const axle = cabin.wheels.includes(a) || cabin.wheels.includes(e.other);
        tie(
          a,
          e.other,
          ["frame", "clip", "crush", "panel", "rig"][type],
          e.k * (type === 2 ? 45000 : type === 1 ? 9000 : 90000),
          axle
            ? 0.18
            : type === 1 || type === 3
              ? 2 * e.limit
              : type === 4
                ? 0.55
                : type === 2
                  ? 0.92
                  : 0.65,
          type === 2 ? e.limit : 0,
          axle ? 0.24 : 0,
          axle ? 280 : type === 4 ? 110 : 45,
        );
      }
  });
  if (support === "braced" || support === "truss" || support === "fold")
    for (const e of edges) {
      // Finite shear in the material axes, consistent with this yard's
      // axis-aligned cells. Limbs remain articulated. Keep the crush rails
      // axial and compliant so the stiffened cage can decelerate over a
      // longer stroke. Keep their yield strain, failure limit and damping.
      // This is one material across all speeds, with no world pins.
      if (e.kind === "crush") {
        e.k *= 0.5;
        continue;
      }
      const seat = e.kind === "rig" && (e.b < 195 || e.a < 195);
      const limb = e.kind === "rig" && e.k < 100000 && !seat;
      if (e.kind === "rig" && !seat && !limb) continue;
      if (e.kind === "frame") {
        e.k *= 2.4;
        e.shear = 0.55;
        e.damping = 210;
      }
      if (e.kind === "panel") {
        e.shear = 0.48;
        e.damping = 135;
      }
      if (e.kind === "clip") {
        e.k *= 2;
        e.shear = 0.6;
        e.damping = 120;
      }
      if (seat) {
        e.shear = 0.055;
        e.damping = 120;
      }
      if (limb) {
        e.shear = 0.009;
        e.damping = 110;
      }
    }
  // 35 mm of compliant seat padding. The closest thigh capsule at
  // rest retains 4.26 mm of clearance above the enlarged contact surface.
  if (support === "braced" || support === "truss" || support === "fold")
    for (const i of [99, 100]) parts[i].r += 0.035;
  if (support === "truss" || support === "fold") {
    // Every brace connects two moving nodes. Strain and damping both
    // act along the current line of centres. Keep all four axle links.
    const connected = new Set();
    // Triangulate each wheel to two raised side rails and two floor nodes.
    // Four planar arms can invert as the floor settles past the hub.
    for (const e of edges)
      if ((e.a === 191 && e.b === 6) || (e.a === 192 && e.b === 8)) {
        e.b = 7;
        e.d = parts[7].p.map((v, i) => v - parts[e.a].p[i]);
        e.k = 720000;
        e.damping = 760;
      }
    const towers = new Map([
      [0, 50],
      [10, 54],
      [4, 51],
      [14, 55],
      [35, 128],
      [40, 64],
      [39, 129],
      [44, 65],
    ]);
    for (const e of edges)
      if (
        e.a >= 191 &&
        e.a <= 194 &&
        (towers.has(e.b) || e.b === 36 || e.b === 38)
      ) {
        e.b = towers.get(e.b) ?? (e.b === 36 ? 31 : 33);
        e.d = parts[e.b].p.map((v, i) => v - parts[e.a].p[i]);
        e.k = 960000;
        e.damping = 1050;
      }
    const key = (a, b) => Math.min(a, b) * 256 + Math.max(a, b);
    for (const e of edges) {
      connected.add(key(e.a, e.b));
      e.shear = 0;
    }
    function struts(i, targets, count, kind, k, limit, damping) {
      const choices = targets
        .filter((j) => i !== j && !connected.has(key(i, j)))
        .map((j) => {
          const d = parts[j].p.map((x, h) => x - parts[i].p[h]);
          const l = Math.hypot(...d);
          return { j, l, v: d.map((x) => x / l) };
        });
      // Prefer independent directions over several parallel spokes.
      const used = [];
      for (let m = 0; m < count && choices.length; m++) {
        const score = ({ l, v }) =>
          l *
          (1 +
            2 *
              Math.max(
                0,
                ...used.map(
                  (u) => Math.abs(u.reduce((s, x, h) => s + x * v[h], 0)) ** 4,
                ),
              ));
        choices.sort((a, b) => score(a) - score(b) || a.j - b.j);
        const { j, v } = choices.shift();
        used.push(v);
        connected.add(key(i, j));
        tie(i, j, kind, k, limit, 0, 0, damping);
      }
    }
    const cage = Array.from({ length: 191 }, (_, i) => i).filter(
      (i) => parts[i].kind !== "crush",
    );
    const nose = Array.from({ length: 191 }, (_, i) => i).filter(
      (i) => parts[i].kind === "crush",
    );
    // Short diagonal ties reinforce the otherwise thin unsupported bay.
    // Span at most one longitudinal station and release on local overload.
    for (const i of nose) {
      const local = [...nose, ...cage].filter((j) => {
        const [x, y, z] = parts[i].p.map((v, k) => Math.abs(v - parts[j].p[k]));
        return (
          Math.abs(x - 0.4) < 1e-6 &&
          Math.hypot(y, z) > 0.5 &&
          Math.hypot(y, z) < 0.95
        );
      });
      struts(i, local, 5, "frame", 170000, 0.18, 270);
    }
    for (const i of cage)
      struts(
        i,
        cage.filter(
          (j) =>
            Math.hypot(...parts[i].p.map((x, h) => x - parts[j].p[h])) < 1.23,
        ),
        5,
        "frame",
        230000,
        0.65,
        310,
      );
    for (let i = 210; i < 234; i++)
      struts(
        i,
        i < 222 ? nose : [...cage, ...nose],
        6,
        "clip",
        27000,
        0.22,
        175,
      );
    // Axial stays triangulate the overhanging hood with the upper cage.
    for (const a of [128, 129])
      for (const b of [85, 86, 87, 88, 89, 90, 91, 92, 93, 94])
        tie(a, b, "stay", 55000, 0.04, 0, 0, 180);
    const seats = cage.filter((i) => parts[i].kind.startsWith("seat"));
    for (const i of [195, 196, 198, 199, 204, 205])
      struts(i, seats, 6, "rig", 14000, 0.55, 100);
    for (const i of [200, 201, 202, 203, 206, 207, 208, 209])
      struts(
        i,
        [195, 196, 198, 199, 204, 205, ...seats],
        6,
        "rig",
        5400,
        0.55,
        42,
      );
  }
  // Route every longitudinal load path crossing the front bays through
  // the same crushing law, including diagonal braces and hood stays.
  if (support === "fold")
    for (const e of edges) {
      if (
        e.a >= 191 ||
        e.b >= 191 ||
        Math.abs(e.d[0]) <= 0.2 ||
        ![e.a, e.b].some((i) => parts[i].kind === "crush")
      )
        continue;
      e.fold = true;
      e.yieldAt =
        e.kind === "crush" ? 0.035 : e.kind === "stay" ? 0.014 : 0.009;
    }
  const car = parts.length;
  function cube(p, r, m, kind) {
    return parts.push({ p, r, m, kind, box: true }) - 1;
  }
  // The foundation has no collision shape. Every tile has a finite, breakable mount.
  const deck = parts.length;
  for (let x = -6; x <= 11; x++)
    for (let z = -3; z <= 3; z++) {
      const i = cube([x, -0.5, z], 0.5, 110, "deck");
      if (x > -6) tie(i, i - 7, "seam", 180000, 0.074, 0.025, 0.8, 1000);
      if (z > -3) tie(i, i - 1, "seam", 180000, 0.074, 0.025, 0.8, 1000);
    }
  const wall = parts.length;
  const bricks = [];
  if (masonry) {
    if (overload) throw RangeError("Run the corner overload separately");
    let prior = [];
    for (let course = 0; course < 7; course++) {
      const row = [];
      for (const z of [
        -2,
        ...Array.from(
          { length: 9 - (course % 2) },
          (_, k) => (k - 4 + 0.5 * (course % 2)) * 0.4,
        ),
        2,
      ]) {
        const post = Math.abs(z) === 2;
        const i = cube(
          [0, 0.2 + 0.4 * course, z],
          0.2,
          post ? 14 : 6,
          post ? "post" : "brick",
        );
        if (!post) bricks.push(i);
        if (!course)
          tie(
            i,
            deck + 45 + Math.round(z),
            "mount",
            post ? 240000 : 130000,
            post ? 0.15 : 0.1,
            post ? 0.055 : 0,
            1,
            260,
          );
        for (const j of prior) {
          const gap = Math.abs(z - parts[j].p[2]);
          if (post && gap < 0.01)
            tie(i, j, "steel", 230000, 0.25, 0.04, 0.72, 220);
          else if (!post && gap < 0.21)
            tie(i, j, "mortar", 135000, 0.1, 0, 1, 190);
        }
        if (row.length && z - parts[row.at(-1)].p[2] < 0.41)
          tie(i, row.at(-1), "mortar", 230000, 0.1, 0, 1, 280);
        row.push(i);
      }
      prior = row;
    }
  } else
    for (let y = 0; y < 7; y++)
      for (let z = -5; z <= 5; z++) {
        const post = Math.abs(z) === 5;
        const i = cube(
          [0, 0.2 + 0.4 * y, 0.4 * z],
          0.2,
          post ? 14 : 6,
          post ? "post" : "brick",
        );
        if (!y)
          tie(
            i,
            deck + 42 + 3 + Math.round(z * 0.4),
            "mount",
            post ? 185000 : 70000,
            post ? 0.15 : 0.1,
            post ? 0.055 : 0,
            1,
            230,
          );
        if (y)
          tie(
            i,
            i - 11,
            post ? "steel" : "mortar",
            post ? 180000 : 74000,
            post ? 0.25 : 0.1,
            post ? 0.04 : 0,
            0.72,
            180,
          );
        if (z > -5) tie(i, i - 1, "mortar", 74000, 0.1, 0, 0.72, 180);
      }
  if (barrier) {
    if (masonry || overload || striker)
      throw Error("Separate barrier required");
    for (let i = wall; i < parts.length; i++) {
      parts[i].m = 42;
      parts[i].kind = "post";
    }
    for (const e of edges)
      if (e.a >= wall) {
        e.kind = e.kind === "mount" ? "mount" : "steel";
        e.k = 1500000;
        e.damping = 1800;
        e.limit = 0.32;
        e.shear = 1;
        e.yieldAt = 0.055;
      }
  }
  const props = parts.length;
  for (let n = 0; n < 3; n++)
    for (let j = 0; j < 8; j++) {
      const i = cube(
        [
          1.45 + n * 0.42 + 0.36 * (j & 1),
          0.18 + 0.36 * ((j >> 1) & 1),
          (n - 1) * 1.15 + 0.36 * (j >> 2) - 0.18,
        ],
        0.18,
        3,
        "crate",
      );
      for (const bit of [1, 2, 4])
        if (j & bit) tie(i, i - bit, "wood", 36000, 0.135, 0.075, 0.7, 95);
    }
  if (masonry) {
    const rubble = parts.length;
    for (const i of bricks)
      for (let k = 0; k < 8; k++)
        cube(parts[i].p, 0.1, parts[i].m / 8, "rubble");
    if (striker) {
      const strikeTarget = bricks.find(
        (i) => parts[i].p[2] === 0 && parts[i].p[1] > 2.5,
      );
      cube([0.46, parts[strikeTarget].p[1], 0], 0.1, 8, "striker");
      return {
        parts,
        edges,
        car,
        deck,
        wall,
        props,
        speed,
        cabin,
        bricks,
        rubble,
        strikeTarget,
      };
    }
    return {
      parts,
      edges,
      car,
      deck,
      wall,
      props,
      speed,
      cabin,
      bricks,
      rubble,
    };
  }
  if (overload) {
    // One downward incident impulse at the outer corner. A loose witness
    // cube below the deck accelerates under gravity before the tile hits it.
    cube([11, -2.8, 3], 0.24, 50, "witness");
    return { parts, edges, car, deck, wall, props, speed, cabin, overload };
  }
  return { parts, edges, car, deck, wall, props, speed, cabin };
}

export function materialShader(
  {
    parts,
    edges,
    cabin,
    wall,
    props,
    car,
    bricks,
    rubble,
    probe,
    rateLimited,
    support,
    barrier,
  },
  exhaustive = false,
  control = "normal",
  masks = false,
  striped = false,
  anyImpact = false,
  ledger = false,
  work = false,
) {
  // All folding modes compile the same entry points. Only telemetry storage
  // length changes. Plain uses 32 words, ledger 45 + steps, work has scratch.
  if (support === "fold") {
    work = true;
    ledger = true;
  }
  // One owner per 32 possible partners. Masks only exclude pairs if
  // at least one axis cannot overlap even with a maximum 0.5 m partner.
  // Hash aliasing adds work but cannot remove a candidate.
  if (masks && (parts.length > 1024 || parts.some((p) => p.r > 0.5)))
    throw RangeError("Mask bounds");
  const lanes = bricks ? 32 : 16;
  const witness = parts.at(-1).kind === "striker";
  return /* wgsl */ `
const N=${parts.length}u;const E=${edges.length}u;const wall=${wall}u;const props=${props}u;const deck=${car}u;
${
  bricks
    ? `const rubble=${rubble}u;
fn brickSlot(i:u32)->u32{return u32(s[i].rest.w);}
`
    : ""
}
const parent=${cabin.parent}u;const child=${cabin.first}u;
const dt=1./${barrier ? 3840 : 1920}.;const scale=65536.;
struct Body {p:vec4f,v:vec4f,rest:vec4f,reaction:vec4f,spin:vec4f}
struct Bond {ends:vec4f,axis:vec4f,law:vec4f,log:vec4f}
struct Counter {x:atomic<i32>,y:atomic<i32>,z:atomic<i32>,hit:atomic<i32>,tx:atomic<i32>,ty:atomic<i32>,tz:atomic<i32>,live:u32,px:atomic<i32>,py:atomic<i32>,pz:atomic<i32>,pad:u32}
@group(0) @binding(0) var<storage,read_write> s:array<Body>;
@group(0) @binding(1) var<storage,read_write> bonds:array<Bond>;
@group(0) @binding(2) var<storage,read_write> sums:array<Counter>;
@group(0) @binding(3) var<storage,read_write> bins:array<atomic<u32>>;
@group(0) @binding(4) var<storage,read_write> logbook:array<atomic<u32>>;
const capsules=array<vec3f,14>(${cabin.capsules.map((v) => "vec3f(" + v + ")").join(",")});
${clippedPairs}
fn micro(i:u32)->bool{return i>=child&&i<deck;}
fn wheel(i:u32)->bool{return i>=191u&&i<195u;}
fn person(i:u32)->bool{return i>=195u&&i<210u;}
fn bin(v:vec3i)->u32{let h=vec3u(v)&vec3u(15,7,7);return h.x+16u*h.y+128u*h.z;}
fn send(i:u32,j:vec3i){
 atomicAdd(&sums[i].x,j.x);atomicAdd(&sums[i].y,j.y);atomicAdd(&sums[i].z,j.z);
}
// Split positional impulse, in kg m. The inverse-mass gather preserves
// the pair centre of mass without turning penetration into rebound speed.
fn separate(i:u32,f:vec3i){
 atomicAdd(&sums[i].px,f.x);atomicAdd(&sums[i].py,f.y);atomicAdd(&sums[i].pz,f.z);
}
${
  ledger
    ? `// Free body = brick and post slots plus all of their descendants.
fn belongs(i:u32)->bool{return (i>=wall&&i<props)||i>=${bricks ? "rubble" : "N"};}
fn account(w:u32,other:u32,q:vec3i){
 var slot=select(38u,41u,other>=props);
 if(other<deck){slot=select(32u,35u,w>=${bricks ? "rubble" : "N"});}
 for(var k=0u;k<3u;k++){atomicAdd(&logbook[slot+k],bitcast<u32>(q[k]));}
}`
    : ""
}
${work ? "var<private> booked:vec3i;" : ""}
fn couple(i:u32,j:u32,f:vec3f){
 let q=vec3i(round(f*scale));send(i,q);send(j,-q);
 ${work ? "booked=q;" : ""}
 ${
   ledger
     ? `if(arrayLength(&logbook)>32u&&belongs(i)!=belongs(j)){
 if(belongs(i)){account(i,j,q);}else{account(j,i,-q);}
 }`
     : ""
 }
}
fn count(i:u32){atomicAdd(&logbook[i],1u);}
 ${work ? `${workShader}` : ""}
fn peak(i:u32,x:f32){atomicMax(&logbook[i],bitcast<u32>(max(0.,x)));}
fn neck(){
 let a=s[197].p.xyz-s[196].p.xyz;let b=s[195].p.xyz-s[196].p.xyz;
 let normal=cross(a,b);let n=normal/max(length(normal),1e-8);
 let gh=cross(a,n)/max(dot(a,a),1e-8);let gp=cross(n,b)/max(dot(b,b),1e-8);
 let rate=dot(gh,s[197].v.xyz-s[196].v.xyz)+dot(gp,s[195].v.xyz-s[196].v.xyz);
 let j=-(1300.*(atan2(length(normal),dot(a,b))-2.968346987)+11.*rate)*dt;
 couple(197u,196u,gh*j);${work ? "share(197u,196u,6u,booked);" : ""}couple(195u,196u,gp*j);
 ${work ? `share(195u,196u,6u,booked);` : ""}
}
@compute @workgroup_size(128) fn evaluate(@builtin(global_invocation_id) id:vec3u){
 let i=id.x;
 ${probe === "springs" ? "" : "if(i==0u){neck();}"}
 if(i<N){
 let enabled=s[i].p.w>0.; sums[i].live=select(0u,1u,enabled);
 ${
   masks
     ? striped
       ? `if(enabled){
 // Stripe nearby slots across lanes. Half-metre cells padded for a
 // 0.25 m query. Larger bodies also query both adjoining intervals.
 let p=2.*s[i].p.xyz;let reach=2.*(s[i].v.w+.2501);
 let lo=vec3i(floor(p-reach));let hi=vec3i(floor(p+reach));
 let lane=i%${lanes}u;let bit=1u<<(i/${lanes}u);
 for(var axis=0u;axis<3u;axis++){
 for(var coord=lo[axis];coord<=hi[axis];coord++){
 atomicOr(&bins[(axis*16u+u32(coord&15))*${lanes}u+lane],bit);
 }}
 }`
       : `if(enabled){
 let p=s[i].p.xyz;let reach=s[i].v.w+.5001;
 let lo=vec3i(floor(p-reach));let hi=vec3i(floor(p+reach));
 let base=(i>>5u)*24u;let bit=1u<<(i&31u);
 for(var axis=0u;axis<3u;axis++){
 for(var coord=lo[axis];coord<=hi[axis];coord++){
 atomicOr(&bins[base+8u*axis+(u32(coord&7))],bit);
 }}
 }`
     : `if(enabled){let key=bin(vec3i(floor(s[i].p.xyz)));atomicStore(&bins[1024u+i],atomicExchange(&bins[key],i+1u));}`
 }
 }
 if(i>=E){return;}
 var e=bonds[i];if(e.log.x== -1.){return;}
 ${work ? `let loss=7725u+56u*N+2u*i;` : ""}
 let a=u32(e.ends.x);let b=u32(e.ends.y);
 if(s[a].p.w==0.||s[b].p.w==0.){${work ? "saveWork(loss,e.log.w);" : ""}bonds[i].log.x=-1.;return;}
 let d=s[b].p.xyz-s[a].p.xyz;let v=s[b].v.xyz-s[a].v.xyz;
 let L=max(1e-6,length(d));let n=d/L;let rest=e.axis.w;
 let shear=e.law.y;
 let disp=d-e.axis.xyz;
 ${
   edges.some((e) => e.fold)
     ? `if(e.law.w==2.){
 // Compressive return mapping. Densification when 60% of the axial
 // bay has folded. Diagonal ties retain their transverse dimension.
 let strokeLimit=rest-length(e.axis.xyz*vec3f(.4,1,1));
 let prior= -e.log.x;
 let hard=.025;
 let onset=e.law.x*rest;
 let change=select(0.,clamp((rest-L-onset)/(1.+hard)-prior,0.,max(0.,strokeLimit-prior)),${control !== "elastic"});
 let shortening=prior+change;
 let extension=L-rest+shortening;
 e.log.y=max(e.log.y,abs(L-rest)/rest);
 e.log.z+=e.ends.z*change*(onset+hard*(prior+.5*change));
 e.log.x= -shortening;
 e.log.w=.5*e.ends.z*extension*extension;
 if(extension>rest*e.ends.w&&${control !== "unbreakable"}){${work ? "saveWork(loss+1u,e.log.w);" : ""}e.log.x=-1.;e.log.w=0.;}
 else{
 ${
   rateLimited
     ? `let cap=.25*e.ends.z*(onset+hard*shortening);
 let viscous=clamp(e.law.z*dot(n,v),-cap,cap);
 couple(a,b,n*((e.ends.z*extension+viscous)*dt));`
     : "couple(a,b,n*((e.ends.z*extension+e.law.z*dot(n,v))*dt));"
 }
 ${work ? `book(a,b,11u,n*(${rateLimited ? "viscous" : "e.law.z*dot(n,v)"}*dt));` : ""}}
 bonds[i].log=e.log;return;
 }`
     : ""
 }
 ${
   bricks
     ? `if(e.law.w==1.){
 // Bed and head joints use the face normal, not the diagonal centre line.
 let face=select(vec3f(0,0,sign(e.axis.z)),vec3f(0,1,0),e.axis.y>.1);
 let opening=dot(disp,face);
 let slip=disp-opening*face;
 let slipDamage=length(slip)/.018;
 let demand=max(slipDamage,max(opening/.010,-opening/.055));
 e.log.y=max(e.log.y,demand);
 e.log.z=max(e.log.z,clamp((demand-.55)/.45,0.,1.));
 ${work ? `let increment=e.log.z-bonds[i].log.z; saveWork(loss+1u,.5*increment*e.ends.z*(select(1.35,1.,opening>=0.)*opening*opening+.75*dot(slip,slip)));` : ""}
 if(e.log.z>=1.&&${control !== "unbreakable"}){e.log.x=-1.;e.log.w=0.;bonds[i].log=e.log;return;}
 let intact=select(1.-e.log.z,1.,${control === "unbreakable"});
 let normal=select(1.35,1.,opening>=0.)*opening;
 let force=e.ends.z*(normal*face+.75*slip);
 couple(a,b,(force+e.law.z*v)*(intact*dt));
 ${work ? `book(a,b,2u,e.law.z*v*(intact*dt));` : ""}
 e.log.w=.5*intact*dot(force,disp);bonds[i].log=e.log;return;
 }`
     : ""
 }
 let strain=select(abs(L-rest),length(disp),shear>0.)/rest;
 e.log.y=max(e.log.y,strain);
 if((strain>e.ends.w||(shear>0.&&e.log.z>rest*e.ends.w*2.))&&${control !== "unbreakable"}){
 if(wheel(a)){atomicAdd(&logbook[20u+a-191u],1u);}
 if(wheel(b)){atomicAdd(&logbook[20u+b-191u],1u);}
 ${work ? `saveWork(loss+1u,e.log.w);` : ""}
 e.log.x=-1.;bonds[i].log=e.log;return;
 }
 let yieldAt=e.law.x;
 var delta=select(n*(L-rest-e.log.x),disp-e.log.x*normalize(e.axis.xyz),shear>0.);
 if(yieldAt>0.&&length(delta)>yieldAt*rest){
 if(shear>0.){
 let creep=delta*(.25*(1.-yieldAt*rest/length(delta)));
 e.axis=vec4f(e.axis.xyz+creep,rest);delta-=creep;e.log.z+=length(creep);
 }else if(L<rest+e.log.x){let change=min(.65*(rest+e.log.x-L),max(0.,.58*rest+e.log.x));
 e.log.x-=change;e.log.z+=change;delta+=n*change;}
 }
 let force=e.ends.z*mix(n*dot(n,delta),delta,shear)+e.law.z*mix(n*dot(n,v),v,shear);
 couple(a,b,force*dt);
 ${work ? `book(a,b,select(2u,1u,a<deck&&b<deck),e.law.z*mix(n*dot(n,v),v,shear)*dt);` : ""}e.log.w=.5*e.ends.z*dot(delta,mix(n*dot(n,delta),delta,shear));
 bonds[i]=e;
}
// Normal points from A to B. Signed interior response uses the nearest face.
fn box(a:vec3f,h:f32,b:vec3f,r:f32,square:bool)->vec4f{
 let d=b-a;
 if(!square){
 let v=d-clamp(d,vec3f(-h),vec3f(h));let l=length(v);
 if(l>1e-7){return vec4f(v/l,r-l);}
 }
 let q=abs(d);var k=select(1u,0u,q.x>q.y);if(q.z>q[k]){k=2u;}
 var n=vec3f(0);n[k]=select(-1.,1.,d[k]>=0.);return vec4f(n,h+r-q[k]);
}
fn shape(i:u32,a:vec3f,r:f32,b:vec3f,t:f32,square:bool)->vec4f{
 if(i>=deck){return box(a,r,b,t,square);}
 if(micro(i)){
 let side=orientation(i-child);
 let d=(b-a)*side+vec3f(r);
 // The closest point in a cube to the octant origin must be in the positive halfspaces.
 if(square){
 let hi=d+vec3f(t);let lo=max(vec3f(0),d-vec3f(t));
 if(any(hi<=vec3f(0))||length(lo)>=2.*r){return vec4f(0);}
 var best=vec4f(lo/max(1e-7,length(lo)),2.*r-length(lo));
 if(all(lo==vec3f(0))){best=vec4f(1.,0.,0.,2.*r-(d.x-t));
 for(var k=1u;k<3u;k++){if(2.*r-(d[k]-t)<best.w){best=vec4f(0,0,0,2.*r-(d[k]-t));best[k]=1.;}}}
 for(var k=0u;k<3u;k++){if(hi[k]<best.w){best=vec4f(0,0,0,hi[k]);best[k]=-1.;}}
 return vec4f(side*best.xyz,best.w);
 }
 let p=max(d,vec3f(0));let diff=d-p*min(1.,2.*r/max(length(p),1e-7));
 if(length(diff)>1e-7){return vec4f(side*normalize(diff),t-length(diff));}
 var best=vec4f(d/max(length(d),1e-7),2.*r-length(d));
 for(var k=0u;k<3u;k++){if(d[k]<best.w){best=vec4f(0,0,0,d[k]);best[k]=-1.;}}
 return vec4f(side*best.xyz,t+best.w);
 }
 if(square){let q=box(b,t,a,r,false);return vec4f(-q.xyz,q.w);}
 let d=b-a;let l=length(d);
 return vec4f(d/max(l,1e-8),t+r-l);
}
fn wallCell(i:u32)->bool{return i>=wall&&i<props;}
${
  anyImpact
    ? `fn pressureAt(i:u32,mag:f32,r:f32,boxFace:bool){
 if(!wallCell(i)||brickSlot(i)==0u){return;}
 let area=min(.16,select(3.14159265,4.,boxFace)*r*r);
 let impactPressure=mag/(dt*area);
 atomicMax(&sums[i].hit,i32(min(1e8,impactPressure)));
}`
    : ""
}
fn contact(i:u32,j:u32){
 if(j<=i||sums[j].live==0u){return;}
 // A fully detached wheel is a separate contact body.
 if(i<195u&&j<195u&&!(wheel(j)&&atomicLoad(&logbook[20u+j-191u])==4u)){return;}
 if(person(i)&&person(j)){return;}
 if(i>=deck&&j<wall&&s[i].reaction.w==0.&&s[j].reaction.w==0.){return;}
 let a=s[i];let b=s[j];let r=a.v.w;let t=b.v.w;
 if(any(abs(b.p.xyz-a.p.xyz)>vec3f(r+t))){return;}
 var q=shape(i,a.p.xyz,r,b.p.xyz,t,j>=deck);
 if(micro(j)){
 if(micro(i)){q=clippedPair(a.p.xyz,b.p.xyz,r,i-child,j-child);}
 else{q=shape(j,b.p.xyz,t,a.p.xyz,r,false);q=vec4f(-q.xyz,q.w);}
 }
 if(q.w<=0.){return;}
 if(i<deck&&wallCell(j)&&${control === "ghost"}){return;}
 let n=q.xyz;
 let velocity=b.v.xyz-a.v.xyz;
 let inv=1./a.p.w+1./b.p.w;
 if(micro(i)||micro(j)){
 peak(10u,q.w);
 if(q.w>.002){
 let correction=vec3i(round(n*(.38*(q.w-.002)/inv*1048576.)));
 separate(i,-correction);separate(j,correction);
 }
 }
 let vn=dot(velocity,n);
 let mag=.67*max(0.,min(9.,.21*q.w/dt)-vn)/inv;
 if(mag<=0.){return;}
 var impulse=n*mag;
 if(wheel(i)){
 let slip=velocity-n*vn-cross(a.spin.xyz,n*r);
 let friction=slip*min(.6*mag/max(length(slip),1e-7),1./(inv+2.5/a.p.w));
 impulse-=friction;
 let torque=vec3i(round(cross(r*n,friction)*scale));
 atomicAdd(&sums[i].tx,torque.x);atomicAdd(&sums[i].ty,torque.y);atomicAdd(&sums[i].tz,torque.z);
 }else{
 let slip=velocity-n*vn;impulse-=slip*min(.26*mag/max(length(slip),1e-7),.24/inv);
 }
 couple(j,i,impulse);
 ${
   work
     ? `let normalQ=vec3i(round(n*mag*scale)); share(j,i,select(3u,7u,i<deck&&(wallCell(j)||j>=props+24u)),normalQ);var kind=4u;
 if(i>=deck&&i<wall&&j>=wall){kind=10u;}
 if(i<deck&&(wallCell(j)||j>=props+24u)){kind=8u;}
 if(wheel(i)){kind=9u;}
 share(j,i,kind,booked-normalQ);if(metering()){
 let step=atomicLoad(&logbook[44]);
 if(i<deck&&wallCell(j)){observe(i,j,q,velocity,inv,mag,step);}
 else if(step%${barrier ? 64 : 32}u==0u){
 let groupIndex=select(select(2u,1u,i>=deck&&i<wall),0u,wheel(i));
 observe(i,j,q,velocity,inv,mag,7680u+3u*(step/${barrier ? 64 : 32}u)+groupIndex);
 }}`
     : ""
 }
 ${parts.at(-1).kind === "witness" ? "if(i==wall-1u&&j==N-1u&&a.reaction.w>0.){count(25u);}" : ""}
 if(i<deck&&wallCell(j)){
 count(0u);peak(8u,q.w);atomicAdd(&logbook[16],u32(mag*1024.));
 ${ledger ? "if(arrayLength(&logbook)>32u){atomicAdd(&logbook[45u+atomicLoad(&logbook[44])],u32(mag*1024.));}" : ""}
 if(i==parent){atomicMax(&sums[i].hit,i32(mag*scale));}
 if(person(i)){count(5u);}
 }
 ${
   bricks
     ? `if(wallCell(i)&&j>=props&&j<rubble){count(1u);}
 ${
   anyImpact
     ? `if(vn< -8.){
 pressureAt(j,mag,r,i>=deck);
 pressureAt(i,mag,t,j>=deck);
 ${witness ? "if(j==N-1u&&wallCell(i)){count(30u);atomicAdd(&logbook[31],u32(round(mag*scale)));}" : ""}
 }`
     : `if(i<deck&&wallCell(j)&&brickSlot(j)!=0u){
 // A bounded nominal contact patch scales with the incident proxy.
 let area=min(.16,3.14159265*r*r);
 let impactPressure=mag/(dt*area);
 if(vn< -8.){atomicMax(&sums[j].hit,i32(min(1e8,impactPressure)));}
 }
 `
 }
 if(j>=rubble${witness ? "&&j!=N-1u" : ""}){count(27u);if(i<deck){count(28u);}if(i>=props&&i<rubble){count(29u);}}`
     : "if(wallCell(i)&&j>=props){count(1u);}"
 }
 if(i<deck&&j>=deck&&j<wall){count(2u);}
 if(person(j)||person(i)){count(3u);peak(9u,q.w);}
 if(micro(i)||micro(j)){count(4u);}
 if(i>=deck&&j>=wall){peak(11u,q.w);}
}
${
  striped
    ? `fn stripe(c:i32,lane:u32,axis:u32,wide:bool)->u32{
 let block=axis*16u;
 var v=atomicLoad(&bins[(block+u32(c&15))*${lanes}u+lane]);
 if(wide){
 v |= atomicLoad(&bins[(block+u32((c-1)&15))*${lanes}u+lane]);
 v |= atomicLoad(&bins[(block+u32((c+1)&15))*${lanes}u+lane]);
 }
 return v;
}`
    : ""
}
@compute @workgroup_size(64) fn exchange(@builtin(global_invocation_id) id:vec3u){
 ${masks ? `let i=id.x/${lanes}u;let lane=id.x%${lanes}u;` : "let i=id.x;"}if(i>=N||sums[i].live==0u){return;}
 let x=s[i].p.xyz;let r=s[i].v.w;
 ${
   exhaustive
     ? masks
       ? `for(var j=i+1u+lane;j<N;j+=${lanes}u){contact(i,j);}`
       : `for(var j=i+1u;j<N;j++){contact(i,j);}`
     : masks
       ? striped
         ? `
 let c=vec3i(floor(x*2.));let wide=r>.25;
 var bits=stripe(c.x,lane,0u,wide)&stripe(c.y,lane,1u,wide)&stripe(c.z,lane,2u,wide);
 let start=max(i+1u,select(0u,191u,i<191u));
 let skip=(start+${lanes - 1}u-lane)/${lanes}u;
 bits=select(bits&(0xffffffffu<<(skip&31u)),0u,skip>=32u);
 while(bits!=0u){
 let j=lane+${lanes}u*firstTrailingBit(bits);bits &= bits-1u;contact(i,j);
 }
 `
         : `
 let c=vec3u(vec3i(floor(x))&vec3i(7));
 let base=lane*24u;
 var bits=atomicLoad(&bins[base+c.x]) & atomicLoad(&bins[base+8u+c.y]) & atomicLoad(&bins[base+16u+c.z]);
 let start=max(i+1u,select(0u,191u,i<191u));
 if(start>=32u*(lane+1u)){bits=0u;}
 else if(start>32u*lane){bits &= 0xffffffffu<<(start&31u);}
 while(bits!=0u){
 let j=32u*lane+firstTrailingBit(bits);bits &= bits-1u;contact(i,j);
 }
 `
       : `
 // Radius <= .5. Even on the bin seam every possible centre is within the inclusive range.
 let l=vec3i(floor(x-vec3f(r+.50001)));let h=vec3i(floor(x+vec3f(r+.50001)));
 for(var z=l.z;z<=h.z;z++){for(var y=l.y;y<=h.y;y++){for(var k=l.x;k<=h.x;k++){
 var key=atomicLoad(&bins[bin(vec3i(k,y,z))]);
 while(key!=0u){let j=key-1u;contact(i,j);key=atomicLoad(&bins[1024u+j]);}
 }}}
 `
 }
 if(person(i)||wheel(i)){return;}
 for(var k=${masks ? "lane" : "0u"};k<14u;k+=${masks ? lanes + "u" : "1u"}){
 let link=capsules[k];let a=u32(link.x);let b=u32(link.y);
 let p=s[a].p.xyz;let v=s[b].p.xyz-p;
 let u=dot(x-p,v)/max(dot(v,v),1e-8);
 if(u<=0.||u>=1.){continue;}
 let c=p+u*v;
 if(any(abs(x-c)>vec3f(r+link.z))){continue;}
 let q=shape(i,x,r,c,link.z,false);
 if(q.w<=0.){continue;}
 let rel=mix(s[a].v.xyz,s[b].v.xyz,u)-s[i].v.xyz;
 let inv=1./s[i].p.w+(1.-u)*(1.-u)/s[a].p.w+u*u/s[b].p.w;
 let f=q.xyz*(.7*max(0.,.18*q.w/dt-dot(q.xyz,rel))/inv);
 ${anyImpact ? "if(dot(q.xyz,rel)< -8.){pressureAt(i,length(f),link.z,false);}" : ""}
 if(any(f!=vec3f(0))){couple(a,i,f*(1.-u));${work ? "share(a,i,5u,booked);" : ""}couple(b,i,f*u);
 ${work ? `share(b,i,5u,booked);` : ""}count(6u);peak(12u,q.w);}
 }
}
@compute @workgroup_size(128) fn advance(@builtin(global_invocation_id) id:vec3u){
 ${ledger ? "if(id.x==0u&&arrayLength(&logbook)>32u){count(44u);}" : ""}
 let i=id.x;
 if(i<${striped ? lanes * 48 : masks ? (parts.length > 512 ? 768 : 384) : 1024}u){atomicStore(&bins[i],0u);}
 if(i>=N||sums[i].live==0u){return;}
 var a=s[i];let m=a.p.w;
 let gathered=vec3i(atomicExchange(&sums[i].x,0),atomicExchange(&sums[i].y,0),atomicExchange(&sums[i].z,0));let j=vec3f(gathered)/scale;
 var ext=vec3f(0);
 if(i>=deck&&i<wall&&a.reaction.w==0.){
 let def=a.p.xyz-a.rest.xyz;
 ext=dt*(-360000.*def-4500.*a.v.xyz);
 if(length(def)>.066&&${control !== "unbreakable"}){a.reaction.w=1.;ext=vec3f(0);}
 }
 a.reaction=vec4f(a.reaction.xyz+ext,a.reaction.w);
 ${
   probe
     ? `// Carry whole 64 Ns units separately to avoid losing small vertical
 // reaction increments in long gravity-only captures. Deck has no spin.
 if(i>=deck&&i<wall&&abs(a.reaction.y)>=64.){
 let carry=trunc(a.reaction.y/64.);a.reaction.y-=carry*64.;a.spin.w+=carry;
 }`
     : ""
 }
 var v=a.v.xyz+(j+ext)/m;v.y-=9.81*dt;
 ${work ? `if(metering()){${tallyShader}}` : ""}
 peak(13u,length(v)*dt);
 if(wheel(i)){
 let torque=vec3f(vec3i(atomicExchange(&sums[i].tx,0),atomicExchange(&sums[i].ty,0),atomicExchange(&sums[i].tz,0)))/scale;
 let w=a.spin.xyz+torque/(.4*m*a.v.w*a.v.w);
 ${work ? `saveWork(item(i)+35u,dot(.5*(w+a.spin.xyz),torque));` : ""}
 a.spin=vec4f(w,a.spin.w+w.z*dt);
 }
 let projection=vec3f(vec3i(atomicExchange(&sums[i].px,0),atomicExchange(&sums[i].py,0),atomicExchange(&sums[i].pz,0)))/(1048576.*m);
 peak(13u,length(v*dt+projection));
 a.p=vec4f(a.p.xyz+v*dt+projection,m);a.v=vec4f(v,a.v.w);
 if(i==parent&&atomicExchange(&sums[i].hit,0)>i32(m*5.*scale)){
 // All eight dormant slots return above via the frozen eligibility snapshot.
 for(var k=0u;k<8u;k++){
 let h=child+k;let r=.5*a.v.w;
 s[h].p=vec4f(a.p.xyz+r*orientation(k),m/8.);
 s[h].v=vec4f(v,r);
 }
 a.p.w=0.;
 }
 ${
   bricks
     ? `if(i>=wall&&i<props&&a.rest.w>0.){
 let stress=atomicExchange(&sums[i].hit,0);
 a.spin.w=max(a.spin.w,f32(stress));
 if(stress>400000&&${control !== "unbreakable" && control !== "noShatter"}){
 let start=u32(a.rest.w);
 for(var k=0u;k<8u;k++){
 let h=start+k;
 s[h].p=vec4f(a.p.xyz+.1*orientation(k),m/8.);
 s[h].v=vec4f(v,.1);
 }
 count(26u);a.p.w=0.;
 }
 }`
     : ""
 }
 s[i]=a;
}
`;
}
export function yardInput({
  parts,
  edges,
  speed,
  car,
  overload,
  wall,
  bricks,
  rubble,
  strikeTarget,
}) {
  const state = new Float32Array(parts.length * stride),
    links = new Float32Array(edges.length * 16);
  parts.forEach(({ p, m, r, kind }, i) =>
    state.set(
      [
        ...p,
        kind === "child" || kind === "rubble" ? 0 : m,
        i < car ? speed : strikeTarget && kind === "striker" ? -16 : 0,
        overload && i === wall - 1 ? -26 : 0,
        0,
        r,
        ...p,
        bricks?.includes(i) ? rubble + 8 * bricks.indexOf(i) : 0,
        0,
        0,
        0,
        0,
        0,
        0,
        kind === "wheel" ? -speed / r : 0,
        0,
      ],
      stride * i,
    ),
  );
  edges.forEach(
    ({ a, b, k, d, limit, yieldAt, shear, damping, kind, fold }, i) =>
      links.set(
        [
          a,
          b,
          k,
          limit,
          ...d,
          Math.hypot(...d),
          yieldAt,
          shear,
          damping,
          fold ? 2 : bricks && kind === "mortar" ? 1 : 0,
        ],
        16 * i,
      ),
  );
  return { state, links };
}

export async function captureMaterialYard({
  speed = 12,
  exhaustive = false,
  control = "normal",
  benchmark = false,
  masks = false,
  overload = false,
  masonry = false,
  striped = false,
  anyImpact = false,
  striker = false,
  support = "original",
  trial = "impact",
  measureCrush = false,
  rateLimited = false,
  energyAudit = false,
  barrier = false,
  ledger = false,
} = {}) {
  if (
    !(support === "fold" && control === "elastic") &&
    !(masonry && control === "noShatter") &&
    !["normal", "ghost", "unbreakable"].includes(control)
  )
    throw RangeError("Unknown control");
  if (overload && speed !== 1.5)
    throw RangeError("Use gentle speed for the separate overload fixture");
  if (
    ledger &&
    ((!masonry && !barrier) ||
      benchmark ||
      trial !== "impact" ||
      striker ||
      overload)
  )
    throw Error("Ledger requires a mapped masonry impact or supported barrier");
  if (energyAudit && (!ledger || support !== "fold"))
    throw Error("Use a mapped fold ledger");
  if (
    barrier &&
    (masonry || trial !== "impact" || overload || striker || support !== "fold")
  )
    throw Error("Separate fold barrier required");
  const records = [],
    budgets = [];
  const steps = barrier ? 64 : 32;
  let logBytes = ledger ? (45 + steps * frames) * 4 : 128;
  let hist;
  if (striped) masks = true;
  if (
    (anyImpact && !masonry) ||
    (striker && (!anyImpact || speed !== 1.5 || benchmark))
  )
    throw RangeError(
      "Striker needs mapped 1.5 m/s masonry with anyImpact enabled",
    );
  if (!["impact", "rest", "roll", "pulse"].includes(trial))
    throw RangeError("Unknown resilience trial");
  const probe = trial !== "impact";
  if (probe && (overload || striker || benchmark || speed !== 1.5 || !masonry))
    throw RangeError(
      "Use a mapped 1.5 m/s masonry input for resilience trials",
    );
  const model = materialYard(
      speed,
      overload,
      masonry,
      striker,
      support,
      barrier,
    ),
    { parts, edges } = model;
  if (rateLimited) {
    if (support !== "fold") throw Error("Rate limit requires folding links");
    model.rateLimited = true;
  }
  if (barrier) model.barrier = true;
  if (energyAudit) logBytes = 4 * workSize(parts.length, edges.length);
  if (support !== "original") model.support = support;
  const duration = trial === "rest" ? 240 : frames;
  if (probe) {
    model.probe = trial;
    model.speed = trial === "roll" ? 0.6 : 0;
    if (trial === "roll")
      for (let i = 0; i < model.car; i++) parts[i].p[0] -= 1.4;
  }
  const { device: d, details: adapter } = await requestSceneDevice(benchmark);
  const { state, links } = yardInput(model);
  if (trial === "pulse") {
    const i = model.bricks.find(
      (i) => parts[i].p[2] === 0 && parts[i].p[1] > 2.5,
    );
    model.pulse = i;
    state[i * stride + 4] = 0.6;
  }
  const N = parts.length,
    E = edges.length;
  try {
    const shaderSource = materialShader(
      model,
      exhaustive,
      control,
      masks,
      striped,
      anyImpact,
      ledger,
      energyAudit,
    );
    const shaderSHA256 = Array.from(
      new Uint8Array(
        await crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(shaderSource),
        ),
      ),
      (b) => b.toString(16).padStart(2, "0"),
    ).join("");
    const module = d.createShaderModule({ code: shaderSource });
    const errors = (await module.getCompilationInfo()).messages.filter(
      (x) => x.type === "error",
    );
    if (errors.length)
      throw Error(errors.map((x) => x.lineNum + " " + x.message).join("\n"));
    const B = globalThis.GPUBufferUsage,
      M = globalThis.GPUMapMode;
    const buf = (size, usage) => d.createBuffer({ size, usage });
    const buffers = [
      state.byteLength,
      links.byteLength,
      N * 48,
      (1024 + N) * 4,
      logBytes,
    ].map((n) => buf(n, B.STORAGE | B.COPY_SRC | B.COPY_DST));
    const groupLayout = d.createBindGroupLayout({
      entries: buffers.map((_, binding) => ({
        binding,
        visibility: globalThis.GPUShaderStage.COMPUTE,
        buffer: { type: "storage" },
      })),
    });
    const layout = d.createPipelineLayout({ bindGroupLayouts: [groupLayout] });
    const group = d.createBindGroup({
      layout: groupLayout,
      entries: buffers.map((buffer, binding) => ({
        binding,
        resource: { buffer },
      })),
    });
    const pipes = await Promise.all(
      ["evaluate", "exchange", "advance"].map((entryPoint) =>
        d.createComputePipelineAsync({
          layout,
          compute: { module, entryPoint },
        }),
      ),
    );
    const groups = [
      Math.ceil(Math.max(N, E) / 128),
      Math.ceil((N * (masks ? (model.bricks ? 32 : 16) : 1)) / 64),
      Math.ceil(
        Math.max(
          striped
            ? model.bricks
              ? 1536
              : 768
            : masks
              ? parts.length > 512
                ? 768
                : 384
              : 1024,
          N,
        ) / 128,
      ),
    ];
    const bytes = state.byteLength + links.byteLength + logBytes;
    const stage = buf(bytes, B.MAP_READ | B.COPY_DST);
    const query = d.features.has("timestamp-query")
      ? d.createQuerySet({ type: "timestamp", count: 2 })
      : null;
    const resolve = query && buf(16, B.QUERY_RESOLVE | B.COPY_SRC),
      read = query && buf(16, B.MAP_READ | B.COPY_DST);
    const rows = [],
      poses = [],
      timings = [];
    const reset = () => {
      d.queue.writeBuffer(buffers[0], 0, state);
      d.queue.writeBuffer(buffers[1], 0, links);
      d.queue.writeBuffer(buffers[4], 0, new Uint32Array(logBytes / 4));
    };
    reset();
    const snap = async (frame) => {
      const e = d.createCommandEncoder();
      let offset = 0;
      for (const b of [buffers[0], buffers[1], buffers[4]]) {
        e.copyBufferToBuffer(b, 0, stage, offset, b.size);
        offset += b.size;
      }
      d.queue.submit([e.finish()]);
      await stage.mapAsync(M.READ);
      const raw = stage.getMappedRange().slice();
      stage.unmap();
      const floats = new Float32Array(raw, 0, (bytes - logBytes + 128) / 4),
        words = new Uint32Array(raw, bytes - logBytes);
      if (ledger) {
        if (words[44] !== steps * frame) throw Error("Missing ledger step");
        const next = wallBalance(model, floats, words, frame);
        if (barrier && frame) unwrapBarrier(next, records.at(-1));
        records.push(next);
        if (frame === duration)
          hist = Array.from(
            words.slice(45, 45 + steps * frames),
            (q) => q / 1024,
          );
      }
      const record = inspectYard(model, frame, floats, words);
      if (support === "fold" || measureCrush)
        record.row.crush = sampleCrush(model, floats);
      if (
        probe ||
        ((support === "braced" || support === "truss" || support === "fold") &&
          !record.row.hits &&
          !striker &&
          !overload)
      )
        record.row.stability = measureSupport(model, floats, record.row);
      if (energyAudit)
        budgets.push(readBudget(model, floats, words, record.row));
      rows.push(record.row);
      if (!benchmark) poses.push(record.pose);
      if (frame === duration)
        return Array.from(
          new Uint8Array(await crypto.subtle.digest("SHA-256", floats)),
          (x) => x.toString(16).padStart(2, "0"),
        ).join("");
    };
    if (!benchmark) await snap(0);
    let digest;
    for (let frame = benchmark ? -9 : 1; frame <= duration; frame++) {
      if (frame === 1 && benchmark) reset();
      const t = performance.now(),
        e = d.createCommandEncoder();
      const pass = e.beginComputePass(
        query
          ? {
              timestampWrites: {
                querySet: query,
                beginningOfPassWriteIndex: 0,
                endOfPassWriteIndex: 1,
              },
            }
          : {},
      );
      pass.setBindGroup(0, group);
      for (let k = 0; k < steps; k++)
        for (let j = 0; j < 3; j++) {
          pass.setPipeline(pipes[j]);
          pass.dispatchWorkgroups(groups[j]);
        }
      pass.end();
      if (query) {
        e.resolveQuerySet(query, 0, 2, resolve, 0);
        e.copyBufferToBuffer(resolve, 0, read, 0, 16);
      }
      d.queue.submit([e.finish()]);
      const t1 = performance.now();
      if (benchmark) {
        await d.queue.onSubmittedWorkDone();
        const end = performance.now();
        let gpu = null;
        if (query) {
          await read.mapAsync(M.READ);
          const stamp = new BigUint64Array(read.getMappedRange());
          gpu = Number(stamp[1] - stamp[0]) / 1e6;
          read.unmap();
        }
        if (frame > 0)
          timings.push({ frame, wall: end - t, submit: t1 - t, gpu });
      }
      if (!benchmark || frame === duration) digest = await snap(frame);
    }
    const summary = rows.at(-1);
    if (probe) {
      if (summary.hits) throw Error("Contact contaminated free-motion probe");
    } else if (striker) verifyBrickStrike({ model, summary, rows, poses });
    else if (overload) verifyDeckOverload({ model, summary, poses });
    else if (barrier) {
      if (
        !summary.hits ||
        !summary.flex ||
        !summary.deflection ||
        !summary.normalImpulse ||
        Math.abs(summary.reaction[0]) < 1
      )
        throw Error("Missing barrier resistance");
    } else {
      if (masonry && control === "noShatter") verifyMasonry({ model, summary });
      qualifyYard(summary);
      if (masonry) verifyMasonry({ model, poses, summary });
    }
    auditYardRows(model, rows);
    const timing = benchmark
      ? {
          wall: distribution(timings.map((t) => t.wall)),
          gpu: distribution(timings.map((t) => t.gpu)),
          submit: distribution(timings.map((t) => t.submit)),
        }
      : null;
    return {
      timing,
      ...(energyAudit ? { budgets } : {}),
      ...(ledger ? { ledger: records, hist } : {}),
      adapter,
      model,
      rows,
      poses,
      timings,
      digest,
      summary,
      dispatches: 3 * steps,
      shaderSHA256,
      workgroups: steps * groups.reduce((a, b) => a + b, 0),
    };
  } finally {
    d.destroy();
  }
}
export function qualifyYard(row) {
  if (!row.hits) throw Error("Missing wall contact");
  if (row.speed === 12 && !row.broken) throw Error("Missing fracture");
  if (row.speed === 1.5 && (row.broken || row.free || row.anchors))
    throw Error("Gentle impact broke the structure");
  if (
    row.speed === 12 &&
    !(
      row.debris &&
      row.free &&
      row.yielded &&
      row.children &&
      row.capsules &&
      // AD must tear a wall mount. Brickwork may keep its stronger footings,
      // but must transfer load through a cracking joint and moving rubble.
      (row.shattered
        ? row.jointCracks > 0 && row.anchors === 0
        : row.counts.mount) &&
      row.counts.mortar
    )
  )
    throw Error("Incomplete load path " + JSON.stringify(row));
  if (
    !row.deck ||
    !row.normalImpulse ||
    !row.flex ||
    Math.abs(row.reaction[0]) < 1
  )
    throw Error("Missing support reaction");
}
export function auditYardRows(model, rows) {
  const mass = model.parts.reduce(
    (n, b) => n + (b.kind === "child" || b.kind === "rubble" ? 0 : b.m),
    0,
  );
  for (const row of rows) {
    if (
      ![
        row.mass,
        row.energy,
        row.momentum,
        row.violation,
        row.escape,
        ...row.peak,
      ].every(Number.isFinite)
    )
      throw Error("Invalid material sample");
    if (
      Math.abs(row.mass - mass) > 0.0001 ||
      row.energy > 1.02 ||
      row.momentum > 0.003
    )
      throw Error("Balance failure " + JSON.stringify(row));
    if (
      row.escape > 0 ||
      row.violation > 0 ||
      row.peak[0] > 0.04 ||
      row.peak[2] > 0.04 ||
      row.peak[5] > 0.05
    )
      throw Error("Contact or rig failure " + JSON.stringify(row));
  }
}
export function inspectYard(
  {
    parts,
    edges,
    speed,
    deck,
    wall,
    props,
    cabin,
    overload,
    bricks,
    rubble,
    strikeTarget,
    pulse,
    probe,
  },
  frame,
  f,
  w,
) {
  if (!f.every(Number.isFinite)) throw Error("Non-finite state");
  const detached = new Set(),
    xyz = [],
    spin = [],
    failed = [],
    p = [0, 0, 0],
    ext = [0, 0, 0];
  let mass = 0,
    initial = 0,
    energy = 0,
    elastic = 0,
    flex = 0,
    deflection = 0,
    broken = 0,
    yielded = 0,
    anchors = 0;
  for (const [i, b] of parts.entries()) {
    const k = i * stride,
      m = f[k + 3];
    xyz.push(...f.slice(k, k + 3));
    if (b.kind === "wheel") spin.push(f[k + 19]);
    if (b.kind !== "child" && i < deck) initial += b.m;
    if (!m) continue;
    mass += m;
    energy += 9.81 * m * (f[k + 1] - b.p[1]);
    for (let j = 0; j < 3; j++) {
      const v = f[k + 4 + j];
      p[j] += m * v;
      ext[j] += f[k + 12 + j];
      energy += 0.5 * m * v * v + 0.2 * m * b.r * b.r * f[k + 16 + j] ** 2;
    }
    if (i >= deck && i < wall) {
      if (probe) ext[1] += 64 * f[k + 19];
      anchors += f[k + 15];
      if (f[k + 15]) detached.add(i);
      flex = Math.max(flex, Math.abs(f[k + 1] - b.p[1]));
      if (!f[k + 15])
        elastic += 180000 * Math.hypot(...b.p.map((x, j) => x - f[k + j])) ** 2;
    }
    if (i >= wall && i < props)
      deflection = Math.max(deflection, Math.abs(f[k]));
  }
  const counts = {};
  let jointCracks = 0,
    worstDemand = 0;
  for (const [i, e] of edges.entries()) {
    const k = parts.length * stride + i * 16 + 12;
    if (bricks && e.kind === "mortar") {
      worstDemand = Math.max(worstDemand, f[k + 1]);
      if (f[k] === -1 && f[k + 1] >= 1) jointCracks++;
    }
    if (f[k] === -1) {
      failed.push(i);
      counts[e.kind] = (counts[e.kind] ?? 0) + 1;
      if (e.kind === "mount" || e.kind === "mortar" || e.kind === "steel")
        broken++;
    } else elastic += f[k + 3];
    if (e.kind === "steel" && f[k + 2] > 0) yielded++;
  }
  const pos = (i) => xyz.slice(i * 3, i * 3 + 3);
  const sub = (i, j) => pos(i).map((v, k) => v - xyz[3 * j + k]);
  const unit = (v) => v.map((x) => x / Math.hypot(...v));
  const dot = (a, b) => a.reduce((s, x, k) => s + x * b[k], 0);
  let violation = 0,
    escape = 0;
  for (const {
    ids: [a, b, c],
    min,
    max,
  } of cabin.angles) {
    const angle =
      (Math.acos(
        Math.min(1, Math.max(-1, dot(unit(sub(a, b)), unit(sub(c, b))))),
      ) *
        180) /
      Math.PI;
    violation = Math.max(violation, min - angle, angle - max);
  }
  const C = cabin.planes;
  const cross = (a, b) =>
    a.map(
      (_, i) =>
        a[(i + 1) % 3] * b[(i + 2) % 3] - a[(i + 2) % 3] * b[(i + 1) % 3],
    );
  const X = unit(sub(C.axisX[1], C.axisX[0])),
    Y = unit(cross(sub(C.axisZ[1], C.axisZ[0]), X)),
    Z = cross(X, Y);
  for (const [i, n, direction] of [
    [C.front, X, 1],
    [C.rear, X, -1],
    [C.roof, Y, 1],
    [C.floor, Y, -1],
    [C.right, Z, 1],
    [C.left, Z, -1],
  ]) {
    for (let j = 195; j < 210; j++)
      escape = Math.max(
        escape,
        direction * dot(sub(j, i), n) + parts[j].r - parts[i].r,
      );
  }
  const momentum =
    Math.hypot(
      p[0] -
        initial * speed -
        ext[0] +
        (strikeTarget ? 128 : 0) -
        (pulse ? 3.6 : 0),
      p[1] + (mass * 9.81 * frame) / 60 - ext[1] + (overload ? 110 * 26 : 0),
      p[2] - ext[2],
    ) /
    (initial * (speed || 1));
  const shattered = bricks?.filter((i) => !f[i * stride + 3]);
  if (bricks)
    for (const [idx, i] of bricks.entries()) {
      const mass = f[i * stride + 3];
      for (let k = 0; k < 8; k++)
        if (
          f[(rubble + 8 * idx + k) * stride + 3] !== (mass ? 0 : parts[i].m / 8)
        )
          throw Error("Invalid masonry topology");
    }
  const peak = new Float32Array(w.buffer, w.byteOffset + 32, 6);
  return {
    row: {
      free: freeBlocks(
        { deck, wall, props, edges },
        failed,
        detached,
        shattered,
      ),
      frame,
      speed,
      mass,
      momentum,
      energy:
        (energy + elastic) /
        (0.5 * (initial + 4.8) * (speed * speed || 1) +
          (overload ? 55 * 26 * 26 : 0) +
          (strikeTarget ? 1024 : 0)),
      reaction: ext,
      flex,
      deflection,
      broken,
      yielded,
      anchors,
      ...(strikeTarget
        ? {
            strikerHits: w[30],
            strikerImpulse: w[31] / 65536,
            strikerV: f[(parts.length - 1) * stride + 4],
          }
        : {}),
      ...(overload
        ? {
            tileReleased: detached.has(wall - 1),
            tileY: xyz[(wall - 1) * 3 + 1],
            witnessVy: f[(parts.length - 1) * stride + 5],
            tileHits: w[25],
          }
        : {}),
      ...(bricks
        ? {
            jointCracks,
            worstDemand,
            shattered,
            shatterCount: w[26],
            rubbleHits: w[27],
            rubbleCar: w[28],
            rubbleCrate: w[29],
            pressures: bricks.map((i) => f[i * stride + 19]),
          }
        : {}),
      counts,
      hits: w[0],
      debris: w[1],
      deck: w[2],
      nodes: w[3],
      children: w[4],
      passengerWall: w[5],
      capsules: w[6],
      peak: Array.from(peak),
      normalImpulse: w[16] / 1024,
      violation,
      escape,
    },
    pose: { xyz, spin, failed, split: !f[cabin.parent * stride + 3] },
  };
}

// Count actual connected load paths to surviving mounts. A broken seam
// alone cannot establish that a brick is loose.
export function freeBlocks(model, failed, detached, shattered = []) {
  const { deck, wall, props, edges } = model;
  const attached = new Set();
  for (let i = deck; i < wall; i++) if (!detached.has(i)) attached.add(i);
  const gone = new Set(failed),
    adj = Array.from({ length: props }, () => []);
  edges.forEach(({ a, b }, id) => {
    if (a < deck || b < deck || a >= props || b >= props || gone.has(id))
      return;
    adj[a].push(b);
    adj[b].push(a);
  });
  for (const i of attached) for (const j of adj[i]) attached.add(j);
  let free = 0;
  for (let i = wall; i < props; i++)
    if (!attached.has(i) && !shattered.includes(i)) free++;
  return free;
}
function distribution(samples) {
  if (samples.some((x) => x === null)) return null;
  samples.sort((a, b) => a - b);
  return {
    median: (samples[59] + samples[60]) / 2,
    p95: samples[113],
    max: samples[119],
  };
}

export function compareMaterialYard(a, b) {
  if (
    a.summary.speed !== b.summary.speed ||
    a.digest !== b.digest ||
    JSON.stringify(a.summary) !== JSON.stringify(b.summary)
  )
    throw Error("Different final world");
  if (
    a.poses.length &&
    b.poses.length &&
    (JSON.stringify(a.poses) !== JSON.stringify(b.poses) ||
      JSON.stringify(a.rows) !== JSON.stringify(b.rows))
  )
    throw Error("Transient contact mismatch");
  return true;
}
export function verifyYardRamp(results) {
  if (
    results.length !== 3 ||
    results.some(
      (r, i) =>
        r.summary.speed !== [1.5, 6, 12][i] ||
        r.rows.length !== 121 ||
        r.poses.length !== 121,
    )
  )
    throw Error("Need three mapped impacts");
  const [a, b, c] = results.map((r) => r.summary);
  for (const r of results) {
    qualifyYard(r.summary);
    if (
      JSON.stringify(r.model.parts) !==
        JSON.stringify(results[0].model.parts) ||
      JSON.stringify(r.model.edges) !== JSON.stringify(results[0].model.edges)
    )
      throw Error("Geometry changed");
  }
  if (!(
    a.broken <= b.broken &&
    b.broken < c.broken &&
    a.normalImpulse < b.normalImpulse &&
    b.normalImpulse < c.normalImpulse
  ))
    throw Error("Load progression");
  return true;
}

// Independent swept 50 mm probe across the original wall footprint. A clear
// path excludes the entire conservative bounding cube of every live body.
export function verifyYardOpening({ model, poses, rows }) {
  const { parts, wall, props, cabin } = model;
  if (poses.length !== 121) throw Error("Need a captured world");
  function trace(pose, y, z) {
    const out = [];
    const broken = model.bricks ? rows[poses.indexOf(pose)].shattered : [];
    parts.forEach(({ p, r, box }, i) => {
      if (model.bricks) {
        if (
          broken.includes(i) ||
          (i >= model.rubble &&
            parts[i].kind === "rubble" &&
            !broken.includes(model.bricks[Math.floor((i - model.rubble) / 8)]))
        )
          return;
      }
      if (
        (i === cabin.parent && pose.split) ||
        (i >= cabin.first && i < model.deck && !pose.split)
      )
        return;
      const [x, h, d] = pose.xyz.slice(i * 3, i * 3 + 3);
      if (
        Math.abs(x) > 0.5 + r + 0.025 ||
        Math.abs(h - y) > r + 0.025 ||
        Math.abs(d - z) > r + 0.025
      )
        return;
      out.push(i);
    });
    return out;
  }
  for (let f = 120; f > 0; f--) {
    const pose = poses[f];
    for (let i = wall; i < props; i++) {
      const [, y, z] = parts[i].p;
      if (
        parts[i].kind !== "brick" ||
        trace(pose, y, z).length ||
        !trace(poses[0], y, z).includes(i)
      )
        continue;
      for (let j = wall; j < props; j++) {
        const [, h, d] = parts[j].p;
        if (h !== y || Math.abs(z - d) > 2.5 || !trace(pose, h, d).includes(j))
          continue;
        if (parts[j].kind !== "post" || !trace(poses[0], h, d).includes(j))
          continue;
        return {
          frame: f,
          y,
          z,
          occupiedBefore: i,
          occupiedAfter: null,
          retainedPost: j,
          retainedZ: d,
        };
      }
    }
  }
  throw Error("No verified opening next to a retained post");
}

// Require release, an actual contact after release, and independent receiver
// momentum beyond its analytic gravity-only velocity. Neither body may rest
// on the nominal foundation height after the deck opens.
export function verifyDeckOverload({ model, summary, poses }) {
  const i = model.wall - 1;
  const impulse = 50 * (summary.witnessVy + 9.81 * 2);
  if (
    !model.overload ||
    !summary.tileReleased ||
    !(summary.tileY < -3) ||
    !(summary.tileHits > 0) ||
    !(impulse < -50) ||
    !summary.hits
  )
    throw Error("Missing physical deck release or transfer");
  if (poses.length) {
    const seams = model.edges.flatMap((e, j) =>
      e.a === i || e.b === i ? [j] : [],
    );
    if (
      !seams.length ||
      !seams.every((j) => poses.at(-1).failed.includes(j)) ||
      !(poses.at(-1).xyz.at(-2) < summary.tileY)
    )
      throw Error("Tile still attached or passed through witness");
  }
  return { tile: i, impulse };
}

export function verifyMasonry({ model, summary: r }) {
  if (!model.bricks || !r.shattered || r.shatterCount !== r.shattered.length)
    throw Error("Missing masonry telemetry");
  if (
    r.speed === 12 &&
    (!r.shatterCount ||
      !r.rubbleHits ||
      !r.rubbleCar ||
      r.shatterCount === model.bricks.length)
  )
    throw Error("Missing local brick shatter " + JSON.stringify(r));
  if (r.speed !== 12 && r.shatterCount) throw Error("Premature shatter");
  if (r.speed === 6 && !(r.jointCracks > 0))
    throw Error("Missing movement failure");
  for (const [k, i] of model.bricks.entries())
    if (
      !Number.isFinite(r.pressures[k]) ||
      r.shattered.includes(i) !== r.pressures[k] > 400000
    )
      throw Error("Pressure mismatch");
  return true;
}

// The striker starts with a 160 mm gap, aligned with one high brick.
// Its first impact precedes the gentle vehicle by more than ten frames.
export function verifyBrickStrike({ model, summary, rows, poses }) {
  const id = model.strikeTarget,
    first = rows[1];
  if (
    !id ||
    !first ||
    first.hits ||
    !first.strikerHits ||
    !first.shattered.includes(id) ||
    first.shatterCount !== 1 ||
    !first.rubbleHits ||
    summary.anchors
  )
    throw Error("Missing isolated nonvehicle fracture");
  const receiver = 8 * (first.strikerV + 16);
  const independentPressure =
    (first.strikerImpulse * 1920) / (4 * model.parts.at(-1).r ** 2);
  // One integer impulse quantum over the face gives 0.733 Pa. Allow
  // for truncating the pressure to integer Pa and f32 arithmetic.
  if (
    first.strikerHits !== 1 ||
    Math.abs(independentPressure - first.pressures[model.bricks.indexOf(id)]) >
      3
  )
    throw Error("Striker pressure mismatch");
  const p = poses[0].xyz,
    t = model.parts.at(-1);
  const gap = t.p[0] - t.r - p[3 * id] - model.parts[id].r;
  if (!(
    gap > 0 &&
    gap < 16 / 60 &&
    receiver > 0 &&
    first.strikerImpulse > 0 &&
    first.pressures[model.bricks.indexOf(id)] > 400000
  ))
    throw Error("Invalid striker transfer");
  return {
    id,
    gap,
    receiver,
    pressure: first.pressures[model.bricks.indexOf(id)],
  };
}

export function measureSupport(
  { parts, edges, deck, wall, props, speed },
  f,
  row,
) {
  const max = {
    postX: 0,
    panel: 0,
    chassis: 0,
    passenger: 0,
    mortar: 0,
    wheel: 0,
    deck: 0,
    rig: 0,
    clip: 0,
    frame: 0,
    damage: 0,
    plastic: 0,
    verticalSpeed: 0,
    post: 0,
    crate: 0,
    kinetic: 0,
    slip: 0,
  };
  for (let i = 0; i < parts.length; i++) {
    let b = parts[i],
      k = i * stride;
    if (!f[k + 3]) continue;
    const dx = f[k] - b.p[0] - (i < deck ? (speed * row.frame) / 60 : 0),
      dy = f[k + 1] - b.p[1],
      dz = f[k + 2] - b.p[2];
    const group =
      i >= props
        ? "crate"
        : i >= wall
          ? "post"
          : i >= deck
            ? "deck"
            : i >= 210
              ? "panel"
              : i >= 195
                ? "passenger"
                : i >= 191
                  ? "wheel"
                  : "chassis";
    if (i >= wall && i < props) max.postX = Math.max(max.postX, Math.abs(dx));
    max[group] = Math.max(max[group], Math.hypot(dx, dy, dz));
    max.verticalSpeed = Math.max(max.verticalSpeed, Math.abs(f[k + 5]));
    max.kinetic +=
      0.5 *
      b.m *
      ((f[k + 4] - (i < deck ? speed : 0)) ** 2 +
        f[k + 5] ** 2 +
        f[k + 6] ** 2);
    if (group === "wheel")
      max.slip = Math.max(max.slip, Math.abs(f[k + 4] + b.r * f[k + 18]));
  }
  for (const [i, e] of edges.entries()) {
    const base = parts.length * stride + 16 * i,
      a = e.a * stride,
      b = e.b * stride;
    const d = Math.hypot(
      f[b] - f[a] - e.d[0],
      f[b + 1] - f[a + 1] - e.d[1],
      f[b + 2] - f[a + 2] - e.d[2],
    );
    if (["rig", "clip", "frame", "mortar"].includes(e.kind))
      max[e.kind] = Math.max(max[e.kind], d);
    if (e.kind === "mortar") max.damage = Math.max(max.damage, f[base + 14]);
    else
      max.plastic = Math.max(
        max.plastic,
        Math.abs(f[base + 12]),
        Math.abs(f[base + 14]),
      );
  }
  return {
    ...max,
    mechanical:
      row.energy *
      0.5 *
      (parts
        .slice(0, deck)
        .reduce((n, p) => n + (p.kind === "child" ? 0 : p.m), 0) +
        4.8) *
      (speed * speed || 1),
  };
}

// Measurements use raw states, including the initial drop and every saved
// frame. The original schedule is a negative control, not an alternate pass.
export function assessSupport(capture) {
  const { model, rows, poses } = capture;
  if (
    rows.length < 31 ||
    rows.length !== poses.length ||
    !rows.every((r, i) => r.frame === i && r.stability)
  )
    throw Error("Need an uninterrupted support capture");
  const peak = (k, rs = rows) => Math.max(...rs.map((r) => r.stability[k]));
  const tail = rows.slice(-30),
    energy0 = rows[0].stability.mechanical;
  const maximum = Object.fromEntries(
    Object.keys(rows[0].stability).map((k) => [k, peak(k)]),
  );
  const end = rows.at(-1).stability;
  let jitter = 0,
    wallJitter = 0;
  for (let t = poses.length - 29; t < poses.length; t++) {
    for (let i = 0; i < model.props; i++) {
      if (model.parts[i].kind === "child") continue;
      const step = Math.abs(
        poses[t].xyz[i * 3 + 1] - poses[t - 1].xyz[i * 3 + 1],
      );
      if (i >= model.deck) wallJitter = Math.max(wallJitter, step);
      jitter = Math.max(jitter, step);
    }
  }
  const travel = poses.at(-1).xyz[0] - poses[0].xyz[0];
  const result = {
    maximum,
    end,
    jitter,
    wallJitter,
    travel,
    lateVerticalSpeed: peak("verticalSpeed", tail),
    lateKinetic: peak("kinetic", tail),
    energyGain: maximum.mechanical - energy0,
    energyChange: end.mechanical - energy0,
    irreversible: rows.some(
      (r) =>
        r.hits ||
        r.anchors ||
        r.shatterCount ||
        r.broken ||
        r.yielded ||
        r.stability.damage ||
        r.stability.plastic ||
        Object.values(r.counts).some(Boolean),
    ),
  };
  if (
    ![...Object.values(maximum), jitter, wallJitter, travel].every(
      Number.isFinite,
    )
  )
    throw Error("Invalid stability trace");
  return result;
}
export function verifySupport(capture) {
  const r = assessSupport(capture),
    m = r.maximum,
    v = capture.model.speed;
  if (
    capture.rows.length !== (capture.model.probe === "rest" ? 241 : 121) ||
    !capture.model.probe
  )
    throw Error("Incomplete support trial");
  if (
    r.irreversible ||
    m.panel > 0.055 ||
    m.chassis > 0.055 ||
    m.passenger > 0.06 ||
    m.rig > 0.02 ||
    m.clip > 0.02 ||
    m.frame > 0.02 ||
    m.mortar > 0.01 ||
    r.energyGain > 0.05 ||
    r.jitter > 0.003 ||
    r.wallJitter > 0.001 ||
    r.lateVerticalSpeed > 0.12 ||
    Math.abs(r.travel - (v * (capture.rows.length - 1)) / 60) > 0.04
  )
    throw Error("Unstable support " + JSON.stringify(r));
  if (capture.model.pulse && !(m.postX > 0.0001 && r.end.postX < m.postX * 0.2))
    throw Error("No elastic recovery");
  return r;
}

// Measure panel drift relative to an actual chassis reference, including
// both rolling resistance and rigid translation in the reference motion.
export function assessApproach({ model, rows, poses }) {
  const firstHit = rows.findIndex((r) => r.hits > 0);
  if (
    firstHit < 2 ||
    poses.length !== 121 ||
    rows.length !== 121 ||
    model.strikeTarget ||
    model.overload
  )
    throw Error("Need mapped vehicle approach");
  const peak = { panel: 0, chassis: 0, passenger: 0, wheel: 0 };
  for (let t = 0; t < firstHit; t++) {
    const q = poses[t].xyz,
      base = poses[0].xyz;
    for (let i = 0; i < model.deck; i++) {
      if (model.parts[i].kind === "child") continue;
      const key =
        i >= 210
          ? "panel"
          : i >= 195
            ? "passenger"
            : i >= 191
              ? "wheel"
              : "chassis";
      const drift = Math.hypot(
        ...[0, 1, 2].map(
          (j) => q[3 * i + j] - base[3 * i + j] - (q[j] - base[j]),
        ),
      );
      if (!Number.isFinite(drift)) throw Error("Invalid approach pose");
      peak[key] = Math.max(peak[key], drift);
    }
  }
  return { firstHit, peak, failed: poses[firstHit - 1].failed.length };
}

// Independently integrate the masses and velocities in the raw GPU state.
// Mount forces and deck contacts cross the same free-body boundary.
function wallBalance(model, f, w, frame) {
  const original = [0, 0, 0],
    rubble = [0, 0, 0];
  let mass = 0;
  for (let i = model.wall; i < model.parts.length; i++) {
    if (i >= model.props && i < (model.rubble ?? model.parts.length)) continue;
    const k = i * stride,
      m = f[k + 3],
      dest = i < model.props ? original : rubble;
    mass += m;
    for (let j = 0; j < 3; j++) dest[j] += m * f[k + 4 + j];
  }
  const vector = (i) => [0, 1, 2].map((j) => (w[i + j] | 0) / 65536);
  return {
    frame,
    original,
    rubble,
    gravity: (-mass * 9.81 * frame) / 60,
    vehicle: vector(32),
    vehicleRubble: vector(35),
    deck: vector(38),
    crates: vector(41),
  };
}

export function verifyWallLedger({ ledger, rows, hist, model }) {
  const steps = model?.barrier ? 64 : 32;
  if (
    ledger?.length !== 121 ||
    hist?.length !== steps * frames ||
    rows.length !== 121 ||
    !hist.every((v) => Number.isFinite(v) && v >= 0)
  )
    throw Error("Incomplete wall ledger");
  const first = hist.findIndex((v) => v > 0);
  if (first < 0 || !rows[120].hits) throw Error("Missing wall contact");
  let peakResidual = 0,
    cumulative = 0,
    peakX = 0;
  for (const [i, r] of ledger.entries()) {
    for (let k = (i - 1) * steps; k >= 0 && k < i * steps; k++)
      cumulative += hist[k];
    if (
      r.frame !== i ||
      rows[i].frame !== i ||
      cumulative !== rows[i].normalImpulse
    )
      throw Error("Missing contact impulse");
    const err = r.original.map(
      (x, j) =>
        x +
        r.rubble[j] -
        r.vehicle[j] -
        r.vehicleRubble[j] -
        r.deck[j] -
        r.crates[j] -
        (j === 1 ? r.gravity : 0),
    );
    peakResidual = Math.max(peakResidual, Math.hypot(...err));
    peakX = Math.max(peakX, r.original[0] + r.rubble[0]);
    if (
      err.length !== 3 ||
      !Number.isFinite(peakResidual) ||
      peakResidual > 0.25
    )
      throw Error("Wall momentum mismatch " + i + " " + peakResidual);
  }
  if (!(peakX > 0 && ledger.at(-1).vehicle[0] > 0))
    throw Error("No forward momentum transfer");
  return {
    first: { step: first + 1, normal: hist[first] },
    peakResidual,
    peakX,
    cumulative,
    final: ledger.at(-1),
  };
}

// Zero-velocity, no-gravity constitutive probe. Rotate every rest vector
// together about +Y. A frame-indifferent elastic model would store zero.
export function yardYawProbe(degrees = 5) {
  if (!Number.isFinite(degrees) || Math.abs(degrees) > 180)
    throw RangeError("Yaw angle");
  const { edges, deck } = materialYard(1.5, false, true, false, "braced");
  const angle = (degrees * Math.PI) / 180,
    c = Math.cos(angle),
    s = Math.sin(angle);
  let energy = 0,
    peakForce = 0,
    peakLengthError = 0,
    broken = 0;
  for (const { a, b, d, k, shear, limit } of edges) {
    if (a >= deck || b >= deck) continue;
    const r = [c * d[0] + s * d[2], d[1], -s * d[0] + c * d[2]],
      len = Math.hypot(...r),
      rest = Math.hypot(...d);
    peakLengthError = Math.max(peakLengthError, Math.abs(len - rest));
    if (!shear) continue;
    const delta = r.map((v, i) => v - d[i]),
      dot = delta.reduce((v, x, i) => v + (x * r[i]) / len, 0);
    if (Math.hypot(...delta) > limit * rest) {
      broken++;
      continue;
    }
    const force = delta.map(
      (x, i) => k * (x * shear + ((1 - shear) * dot * r[i]) / len),
    );
    energy += 0.5 * delta.reduce((v, x, i) => v + x * force[i], 0);
    peakForce = Math.max(peakForce, Math.hypot(...force));
  }
  return { degrees, energy, peakForce, peakLengthError, broken };
}

// The 3234 kg witness accumulates more than 32768 N s of vertical
// reaction. Only per-frame increments fit the signed 16.16 counter.
export function unwrapBarrier(next, previous) {
  for (const key of ["vehicle", "vehicleRubble", "deck", "crates"]) {
    next[key] = next[key].map((x, j) => {
      const prior = previous[key][j];
      const increment = (((x - prior) * 65536) | 0) / 65536;
      if (Math.abs(increment) > 16000)
        throw Error("Barrier impulse increment out of range");
      return prior + increment;
    });
  }
}
