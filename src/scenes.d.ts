/** Fixed simulation step in seconds. */
export const STEP: number;
export type ChamberId = "open" | "closed" | "no-contacts";
export type SceneId = ChamberId | "crash";
export type Vec3 = [number, number, number];
export interface AdapterDetails {
  vendor: string;
  architecture: string;
  description: string;
  device: string;
  isFallbackAdapter: boolean | null;
}
interface Snapshot {
  ticks: number;
  dispatches: number;
}
interface Particle {
  p: Vec3;
  v: Vec3;
  r: number;
}
export interface Ball extends Particle {
  id: number;
  escaped: boolean;
  flash: number;
}
export interface ChamberState extends Snapshot {
  balls: Ball[];
  open: boolean;
  collisionDispatches: number;
  pairHits: number;
  wallHits: number;
  floorHits: number;
  escapes: number;
  metrics: {
    finite: boolean;
    maxOverlap: number;
    minY: number;
    maxSpeed: number;
    outside: number;
  };
}
export interface ChamberScene {
  arena: { x: number; z: number; h: number };
  floor: number;
  radius: number;
}
export interface CrashOptions {
  speed?: number;
  belt?: boolean;
  mountScale?: number;
  materialScale?: number;
}
export interface CrashScene extends Required<CrashOptions> {
  barrier: { lo: Vec3; hi: Vec3 };
  cabin: {
    rear: number;
    front: number;
    left: number;
    right: number;
    floor: number;
    roof: number;
    axisX: [number, number];
    axisZ: [number, number];
  };
  particles: (Particle & {
    group: number;
    m: number;
    shape: number;
    floor: number;
    elastic: number;
    material?: string;
    parent?: number;
  })[];
  bonds: {
    a: number;
    b: number;
    kind: number;
    rest: number;
    k: number;
    limit: number;
    capsuleRadius: number;
  }[];
  angles: {
    name: string;
    ids: Vec3;
    min: number;
    max: number;
    restCos: number;
    loCos: number;
    hiCos: number;
    spring: number;
  }[];
  hinges: {
    name: string;
    ids: number[];
    rest: number;
    lo: number;
    hi: number;
  }[];
  nodes: Record<string, number>;
  dummyLinks: Vec3[];
  subdivision: { parent: number; threshold: number; children: number[] }[];
  panels: number[][];
  floorGrid: number[][];
  faces: unknown[];
  wheels: number[];
  dummy: number[];
  fragments: number[];
  props: number[];
  car: number[];
  voxels: number[];
  floorIds: number[];
  frontIds: number[];
  referenceIds: number[];
  coreIds: number[];
  torsoIds: number[];
  microIds: number[];
}
export interface CrashFrame extends Snapshot {
  bodies: (Particle & {
    invMass: number;
    group: number;
    flags: number;
    shape: number;
    floor: number;
    hits: number[];
    measure: number[];
  })[];
  edgeStates: [number, number, number, number][];
}
export interface CrashMetrics {
  finite: boolean;
  jointAngles: Record<string, number>;
  activeBodies: number;
  activeDebris: number;
  angleViolation: number;
  barrierHits: number;
  broken: number;
  cabinContacts: number;
  cabinEscape: number;
  cabinPenetration: number;
  carSpeed: number;
  coreMaxStrain: number;
  coreRmsStrain: number;
  crumpled: number;
  crushDistance: number;
  debrisFloorHits: number;
  debrisObjectHits: number;
  detachedChunks: number;
  detachedIntactPanels: number;
  floorHits: number;
  floorSupports: number;
  fragmentsFree: number;
  hingeViolation: number;
  limbPenetration: number;
  looseVoxels: number;
  materialFailures: number;
  maxAngleDeflection: number;
  maxBelowFloor: number;
  maxDebrisSpeed: number;
  maxFloorOverlap: number;
  maxJointError: number;
  microFragments: number;
  mountFailures: number;
  pairHits: number;
  propDisplacement: number;
  sampledBelowFloor: number;
  sampledEnvelopeBelow: number;
  sampledFloorOverlap: number;
  subdividedParents: number;
  torsoStrain: number;
}
export interface CrashState extends CrashFrame {
  metrics: CrashMetrics;
  fragments: {
    parts: { ids: number[]; attached: boolean }[];
    free: Set<number>;
    chunks: number;
    singles: number;
    detachedIntactPanels: number;
  };
}
export interface PhysicsSession<I extends SceneId> {
  readonly id: I;
  readonly adapter: AdapterDetails;
  readonly scene: I extends "crash" ? CrashScene : ChamberScene;
  readonly initial: I extends "crash" ? CrashState : ChamberState;
  /** Advance 1–120 fixed ticks. Await before issuing more work. */
  step(ticks?: number): Promise<I extends "crash" ? CrashState : ChamberState>;
  /** Capture 1–12 frames in one submission. Positive integer stride defaults to one tick. Total at most 120 ticks. */
  capture(
    count: number,
    stride?: number,
  ): Promise<(I extends "crash" ? CrashState : ChamberState)[]>;
  dispose(): void;
}
export function openPhysicsScene<I extends SceneId>(
  id: I,
  options?: I extends "crash" ? CrashOptions : { seed?: number },
): Promise<PhysicsSession<I>>;
export interface PhysicsReport {
  boundaryControl: { impactVelocity: number; skippedVelocity: number; missVelocity: number };
  pass: boolean;
  adapter: AdapterDetails;
  chamberAdapter: AdapterDetails;
  tests: { case: string; pass: boolean; [metric: string]: unknown }[];
  samples: (CrashMetrics & Snapshot)[];
}
export function verifyPhysicsScenes(options?: {
  full?: boolean;
  onFrame?: (frame: CrashState, scene: CrashScene) => void;
  onProgress?: (sample: CrashMetrics & Snapshot) => void;
}): Promise<PhysicsReport>;

export interface BenchmarkProgress {
  mode: "resident" | "readback";
  frame: number;
  ticks: number;
}
export interface BenchmarkSample {
  frame: number;
  ticks: number;
  /** Change in recorded hit counters, attributed from the matching readback run. */
  contacts: number;
  encodeSubmitMs: number;
  queueMs: number;
  mapMs: number;
  decodeAuditMs: number;
  totalMs: number;
  perTickMs: number;
  gpuMs: number | null;
}
export interface BenchmarkDistribution {
  median: number;
  p95: number;
  p99: number;
  max: number;
}
export interface BenchmarkMode {
  samples: BenchmarkSample[];
  summary: Record<
    "encodeSubmitMs" | "queueMs" | "mapMs" | "decodeAuditMs" | "totalMs" | "perTickMs",
    BenchmarkDistribution
  > & { gpuMs: BenchmarkDistribution | null };
  worst: BenchmarkSample;
  worstContact: BenchmarkSample | null;
  peakContacts: BenchmarkSample;
  withinBudget: boolean;
}
export interface SceneBenchmark {
  /** C5 counts for one full measured trajectory without warmups. */
  submitted?: {dispatches:number; workgroups:number; bodySlots:number; bonds:number; capsules:number};
  id: SceneId;
  adapter: AdapterDetails;
  /** False means software rendering was not identified. Hardware is unverified. */
  software: boolean;
  timestampQuery: boolean;
  stateMatch: boolean;
  frames: 240;
  warmupFrames: 10;
  ticksPerFrame: 2;
  budgetMs: 5;
  resident: BenchmarkMode;
  readback: BenchmarkMode;
}
export function benchmarkPhysicsScene(
  id: SceneId,
  options?: { onProgress?: (progress: BenchmarkProgress) => void },
): Promise<SceneBenchmark>;

/** Isolated axial bar benchmark. It does not replace the crash benchmark. */
export interface IslandBenchmark extends Omit<SceneBenchmark,"id"|"submitted"> {
  id: "islands";
  cells: number;
  islands: number;
  loadedIslands: number;
  stateSha256: string;
  reference: boolean;
  work: {
    ticks: number;
    translation: number;
    contacts: number;
    peakStrain: number;
    maxImbalance: number;
    solves: number;
    dispatches: number;
    workgroups: number;
    refinedCellTicks: number;
    bondProjections: number;
  };
}
export function benchmarkVoxelIslands(options?: {
  /** 64 to 4096, in multiples of 16. Defaults to 256. */
  cells?: number;
  /** Fraction with opposing platens rounded to nearest whole bar. */
  loadedFraction?: number;
  /** Refine every island on every tick for comparison. */
  reference?: boolean;
  onProgress?: (progress:BenchmarkProgress)=>void;
}):Promise<IslandBenchmark>;
/** Separate cubic island fixture with an axially loaded compliant seam. */
export interface LatticeBenchmark extends Omit<IslandBenchmark, "id" | "work"> {
  id: "lattice";
  work: IslandBenchmark["work"] & {
    peakSoftStrain: number;
    peakStiffStrain: number;
    /** Largest transverse component in the final local frame, metres. */
    maxTransverse: number;
    bondsPerIsland: 360;
    sphericalContacts: number;
  };
}
export function benchmarkVoxelLattice(options?: {
  /** 64–4096 cells, in multiples of 64. Defaults to 256. */
  cells?: number;
  /** Fraction of whole lattices loaded by paired platens. Defaults to 0.25. */
  loadedFraction?: number;
  /** Resolve every island for comparison with queued refinement. */
  reference?: boolean;
  onProgress?: (progress: BenchmarkProgress) => void;
}): Promise<LatticeBenchmark>;

export interface C5ImpactSample {
  ticks: number;
  /** Unloaded carrier translation, metres. */
  translation: number;
  /** Cell/substep contact events. */
  contacts: number;
  /** Accumulated longitudinal impulse delivered to platen, N s. */
  impulse: number;
  plastic: number;
  mountFailures: number;
  materialFailures: number;
  peakStrain: number;
  remoteStrain: number;
  peakCorrection: number;
  /** Largest per-shell momentum residual normalized by incoming momentum. */
  momentumError: number;
  /** Largest per-shell mechanical energy (including loose bodies when present) / incoming kinetic energy. */
  energyRatio: number;
  /** Active tile-equivalent substeps, independent of workgroup packing. */
  solves: number;
  /** Directed adjacency visits including broken links. */
  projections: number;
  /** Undirected bond visits including broken links. */
  bondEvaluations: number;
  /** Encoded dispatches including zero-length indirect calls. */
  dispatches: number;
  /** Classification and populated indirect groups, derived from audited counts. */
  workgroups: number;
}
export interface C5ImpactBenchmark extends Omit<SceneBenchmark,"id"|"submitted"> {
  id: "impact";
  copies: number;
  loaded: number;
  tiles: number;
  cells: number;
  bonds: number;
  work: C5ImpactSample;
  trace: C5ImpactSample[];
  stateSha256: string;
  reference: boolean;
}
/** Separate structural test, no occupant, secondary contacts or gravity. */
export function benchmarkC5Impact(options?: {
  /** 1–16 independent C5 shells, default 1. */
  copies?: number;
  /** 0–1 rounded to whole shells, default 1. */
  loadedFraction?: number;
  /** Evaluate all tiles, including undisturbed ones. */
  reference?: boolean;
  onProgress?: (progress: BenchmarkProgress) => void;
}): Promise<C5ImpactBenchmark>;

export type C5RigidSample = C5ImpactSample & Record<
  `${"primary"|"secondary"}${"X"|"Y"|"Z"|"SpeedPeak"|"FloorImpulses"|"ShellHits"|"PairHits"|"Depth"|"SpinPeak"|"AngleTravel"|"TorqueError"}`, number>;
export interface C5RigidBenchmark extends Omit<C5ImpactBenchmark,"work"|"trace"> {
  miss: boolean;
  articulated: boolean;
  work: C5RigidFrame;
  trace: C5RigidFrame[];
}
/** Two loose rolling masses and one deformable shell. Set miss to move both out of reach. */
export function benchmarkC5RigidImpact(options?: {
  miss?: boolean;
  /** Attach six braced C5 torso nodes and a compliant head. */
  articulated?: boolean;
  reference?: boolean;
  onProgress?: (progress: BenchmarkProgress) => void;
}): Promise<C5RigidBenchmark>;

export interface C5RigidFrame extends C5RigidSample {
  neckDegrees?: number;
  torsoStrain?: number;
  headVelocityX?: number;
  frameExchanges: number;
  frameReductions: number;
}
/** Diagnostic replay of the N shader. Throws on the first sampled imbalance. */
export function diagnoseC5GroundTorque(options?:{reference?:boolean}): Promise<{
  reference:boolean;
  trace:C5RigidSample[];
}>;

export function verifyRollingFloor():Promise<Array<{
 initial:number;vx:number;omega:number;uncapped:boolean;impulse:number;
 tangent:number;cap:number;slip:number;residual:number;
}>>;

export interface C5CabinFrame extends C5RigidFrame {
  neckDegrees:number;
  headVelocityX:number;
  torsoStrain:number;
  nodeHits:number;
  nodeDepth:number;
  capsuleHits:number;
  capsuleDepth:number;
  childHits:number;
  childDepth:number;
  wheelTouches:number;
  wheelNetImpulse:number;
  wheelRadians:number;
  childWallHits:number;
  cabinEscape:number;
  angleViolation:number;
  massError:number;
  releaseSubstep:number;
  children:number;
  candidateVisits:number;
  birthError:number;
}
export interface C5CabinBenchmark extends Omit<C5RigidBenchmark,"work"|"trace"> {
  replicas:number;
  batch:{instances:number;slots:number;bonds:number;capsules:number;dispatches:number;workgroups:number;replicaMatch:true};
  mode:CabinMode;
  split:boolean;
  work:C5CabinFrame;
  trace:C5CabinFrame[];
}
/** Coupled four-wheel C5 with passenger capsules and one eligible panel voxel. */
export function benchmarkC5Cabin(options?:{
  replicas?:1|2|4|8|16|32|64;
  mode?:CabinMode;
  split?:boolean;
  reference?:boolean;
  onProgress?:(progress:BenchmarkProgress)=>void;
}): Promise<C5CabinBenchmark>;

export interface CabinRecording {
 mode:CabinMode;
 adapter:AdapterDetails;
 software:boolean;
 reference:boolean;
 split:boolean;
 unconstrained:boolean;
 hz:60;
 wall:number;
 bodies:{id?:number;surface?:Vec3[];r:number;kind:"wheel"|"shell"|"passenger"|"child"|"sphere";material:string}[];
 capsules:[number,number,number][];
 rotating:number[];
 frames:{xyz:(Vec3|null)[];rotation:number[][];row:C5CabinFrame|null}[];
 stages:{frame:number;contacts:number;candidateVisits:number;projections:number;childHits:number;capsuleHits:number;work:Record<string,{dispatches:number;groups:number;gpuMs:number|null}>}[];
 stateSha256:string;
}
/** Independent 60 Hz capture. baseline restores P. Pass mode wall to isolate the Q child impulse. */
export function captureC5Cabin(options?:{split?:boolean;reference?:boolean;profile?:boolean;unconstrained?:boolean;mode?:CabinMode}):Promise<CabinRecording>;

export type FragmentLaw="siblings"|"octants"|"support"|"combined";
export type CabinMode=FragmentLaw|"baseline"|"wall"|"prune"|"flight"|"q-ground"|"q"|"fused"|"partitioned"|"fused-wall"|GridMode;
export interface CabinComparison {
 split:boolean;
 compared:number;
 exact:boolean;
 first:null|{frame:number;tick:number;region:string;index:number;field:number;left:number;right:number;leftBits:number;rightBits:number};
 runs:Array<{mode:CabinMode;reference:boolean;observed:number;passed:boolean;error?:string;stateSha256?:string;adapter?:AdapterDetails;final?:C5CabinFrame;firstDirect:null|{frame:number;tick:number;hits:number;primary:number;candidates:{id:number;material:string;count:number}[]}}>;
}
/** A failed audit is returned as passed:false and always prevents exact qualification. */
export function diagnoseC5Cabin(options?:{split?:boolean;left?:CabinMode;right?:CabinMode;leftReference?:boolean;rightReference?:boolean}):Promise<CabinComparison>;

export interface C5FragmentGeometry {
 depth:number;gap:number;normal:Vec3;
 support:{floorGap:number;wallGap:number}[];
}
export interface C5FragmentWitness {
 substep:number;age:number;measured:number;
 pairs:{indices:number[];ids:number[];kind:"siblings"|"vehicle-child";axis:string;
   pre:C5FragmentGeometry;post:C5FragmentGeometry;parentGapAtBirth:number|null}[];
}
export interface C5OracleBody {p:Vec3;v:Vec3;r:number;m:number}
export interface C5SiblingEvent {step:number;age:number;pre:C5FragmentGeometry;post:C5FragmentGeometry;normalSpeedBefore:number;normalSpeedAfter:number}
export interface C5StrikeEvent {
 step:number;secondary:C5OracleBody;expected:Vec3;observed:Vec3;error:number;
 events:{id:number;material:string;body:C5OracleBody;sphereDepth:number;octantDepth:number|null;depth:number;normal:Vec3;rate:number;impulse:number;cellHits:number}[];
}
/** Diagnostic readback only. Depths and signed clearances are metres. */
export function diagnoseC5Fragments(options?:{mode?:"baseline"|"wall"|FragmentLaw;reference?:boolean}):Promise<{
 peak:number;records:C5FragmentWitness[];birth:C5FragmentWitness;
 surface:{jump:number;nearest:null|{ids:number[];gap:number;previous:number;sphereGap:number}};
 probe:number[];
 siblings:{pairChecks?:number;detected?:number;boundary?:number;both:number;sphereOnly:number;octantOnly:number;examples:Partial<Record<"sphereOnly"|"octantOnly",{step:number;ids:number[];a:Vec3;b:Vec3;r:number}>>;ids:number[];touches:number;platen:number;peak:number;witness:C5SiblingEvent|null;releaseWindow:C5SiblingEvent[]};
 transfer:{steps:number;tested:number;hits:number;maxError:number;records:C5StrikeEvent[]};
 pinned:{ids:number[];touches:number;corner:number;peak:number;witness:null|{step:number;age:number;pre:C5FragmentGeometry;post:C5FragmentGeometry}};
 mode:"baseline"|"wall"|FragmentLaw;reference:boolean;adapter:AdapterDetails;software:boolean;
 stateSha256:string;trace:C5CabinFrame[];
 control:{octantGap:number;supportJump:number;parentGap:number;childDepth:number;axialDepth:number;diagonalExtent:number};
}>;

/** Deliberately mix split-enabled even rows with intact odd rows. */
export function diagnoseC5Grid(options?:{mode?:GridMode;replicas?:2|4|8|16|32|64;reference?:boolean}):Promise<{
 mode:GridMode;replicas:number;reference:boolean;adapter:AdapterDetails;software:boolean;
 split:{stateSha256:string;trace:C5CabinFrame[]};
 intact:{stateSha256:string;trace:C5CabinFrame[]};
}>;

export type GridMode=`grid-${FragmentLaw}`|"grid"|"grid-fused"|"grid-mask"|"grid-dual"|"grid-clock"|"grid-fast";
export function profileC5Grid(options?:{mode?:GridMode;replicas?:1|2|4|8|16|32|64;split?:boolean;reference?:boolean}):Promise<Pick<CabinRecording,"adapter"|"software"|"reference"|"split"|"stages"|"stateSha256">&{mode:GridMode;replicas:number;trace:C5CabinFrame[]}>;

/** Separate direct debris fixture with clipped vehicle and ball contacts. */
export function verifyC5DebrisStrike(options?:StrikeOptions):Promise<Omit<Awaited<ReturnType<typeof diagnoseC5Fragments>>,"mode">&{mode:"debris-strike";response:"original"|"supported"|"clipped"}>;

export interface StrikeOptions {reference?:boolean;response?:"original"|"supported"|"clipped"}
export type StrikeAudit=Omit<Awaited<ReturnType<typeof verifyC5DebrisStrike>>,"trace">;
export function captureC5DebrisStrike(options?:StrikeOptions):Promise<Omit<CabinRecording,"mode">&{mode:"debris-strike";audit:StrikeAudit}>;
export function benchmarkC5DebrisStrike(options?:StrikeOptions&{onProgress?:(progress:BenchmarkProgress)=>void}):Promise<Omit<C5CabinBenchmark,"mode">&{mode:"debris-strike";audit:StrikeAudit}>;
export function verifyC5ClippedContacts():Promise<{impulses:{depth:number;x:number}[];pairs:number;hits:number;proxy:{sphereDepth:number;clippedDepth:number;clearance:number}}>;

/** Independent pre-step forecast, separate from the child-288 regression. */
export interface C5ClippedForecast {
 checks:number;sphereOnly:number;
 first:{step:number;secondary:C5OracleBody;candidates:{
  id:number;body:C5OracleBody;depth:number;normal:Vec3;rate:number;impulse:number;sphereDepth:number
 }[]};
}
export type ClippedStrikeAudit=Omit<StrikeAudit,"mode"|"response">&{mode:"clipped-strike";response:"clipped";forecast:C5ClippedForecast};
export function verifyC5ClippedStrike(options?:{reference?:boolean}):Promise<ClippedStrikeAudit&{trace:C5CabinFrame[]}>;
export function captureC5ClippedStrike(options?:{reference?:boolean}):Promise<Omit<CabinRecording,"mode">&{mode:"clipped-strike";audit:ClippedStrikeAudit}>;
export function benchmarkC5ClippedStrike(options?:{reference?:boolean;onProgress?:(progress:BenchmarkProgress)=>void}):Promise<Omit<C5CabinBenchmark,"mode">&{mode:"clipped-strike";audit:ClippedStrikeAudit}>;

export type C5WorldLayout="rack"|"dense";
export interface C5SharedOptions {layout?:C5WorldLayout;reference?:boolean}
export interface C5WorldPair {
 a:number;b:number;step:number;hits:number;total:number;peak:number;
 first:{position:Vec3;depth:number;rate:number;normal:Vec3;impulse:number};
}
export interface C5WorldReport {
 layout:C5WorldLayout;steps:number;pairs:C5WorldPair[];maxError:number;
 boundary?:number;biasBoundary?:number;
 spheres:number;bonds:number;capsules:number;slots:number;passengerNodes:number;wheels:number;
 firstRackFrame:number;fragmentPairs:number;firstFrame:number;relayFrame:number;rigidPairCount:number;rackPairCount:number;relay:number[];
}
export interface C5WorldFrame extends C5CabinFrame {
 rigidPairs:number;awakened:number;rigidDepth:number;
 activeCells:number;activeBonds:number;movingSpheres:number;
}
export type C5WorldAudit=Omit<ClippedStrikeAudit,"mode">&{mode:"shared-world";world:C5WorldReport};
export type C5WorldRecording=Omit<CabinRecording,"mode"|"bodies"|"frames">&{
 mode:"shared-world";audit:C5WorldAudit;
 platen?:SparkEvent[];
 bodies:(CabinRecording["bodies"][number]&{object:string;id:number})[];
 frames:{xyz:(Vec3|null)[];rotation:number[][];row:C5WorldFrame|null}[];
};
export function captureC5SharedWorld(options?:C5SharedOptions):Promise<C5WorldRecording>;
export function benchmarkC5SharedWorld(options?:C5SharedOptions&{onProgress?:(p:BenchmarkProgress)=>void}):Promise<Omit<C5CabinBenchmark,"mode"|"work"|"trace">&{mode:"shared-world";layout:C5WorldLayout;work:C5WorldFrame;trace:C5WorldFrame[];audit:C5WorldAudit}>;
export function verifyC5MissingContact():Promise<{step:number;body:number;other:number;expected:number;observed:number}>;

export interface SparkEvent {body:number;other?:number;frame:number;position:Vec3;normal:Vec3;impulse:number}
export interface SparkStats {live:number;invalid:number;hash:number;aged:number;moving:number;sample:number[]}
export interface SparkSummary {median:number;p95:number;max:number}
export interface ImpactSparks {
 adapter:AdapterDetails;capacity:number;events:SparkEvent[];
 next():Promise<{frame:number;births:number;contacts:number}>;
 inspect():Promise<SparkStats>; reset():void; close():void;
}
export function openImpactSparks(record:C5WorldRecording,options?:{canvas?:HTMLCanvasElement;capacity?:number;stress?:boolean}):Promise<ImpactSparks>;
export function verifyImpactSparks(record:C5WorldRecording):Promise<{adapter:AdapterDetails;expected:number[];measured:number[];disabledInvalid:number;initial:SparkStats;repeat:SparkStats;moved:SparkStats;recycled:number;expired:number;events:number}>;
export function benchmarkImpactSparks(record:C5WorldRecording,options?:{capacity?:0|1000|10000|100000;canvas?:HTMLCanvasElement}):Promise<{
 adapter:AdapterDetails;physical:boolean;timestampQuery:boolean;capacity:number;rendered:boolean;groups:number;lanes:number;dispatches:number;ticksPerFrame:2;frames:240;warmup:10;final:SparkStats|null;
 wall:SparkSummary|null;gpu:SparkSummary|null;renderGpu:SparkSummary|null;samples:{wallMs:number;gpuMs?:number|null;drawMs?:number|null}[];
}>;

export type YardSpeed = 1.5 | 6 | 12;
export interface MaterialYardRow {
 crush?:CrushSample;
 strikerHits?:number;strikerV?:number;strikerImpulse?:number;jointCracks?:number;worstDemand?:number;shattered?:number[];shatterCount?:number;rubbleHits?:number;rubbleCar?:number;rubbleCrate?:number;pressures?:number[];tileY?:number;tileReleased?:boolean;tileHits?:number;witnessVy?:number; frame:number; speed:YardSpeed|0|0.6; stability?:SupportSample; mass:number; momentum:number; energy:number;
 reaction: number[]; flex:number; deflection:number; broken:number; yielded:number;
 free:number; anchors:number; counts:Record<string,number>; hits:number; debris:number;
 deck:number; nodes:number; children:number; passengerWall:number; capsules:number;
 peak:number[]; normalImpulse:number; violation:number; escape:number;
}
export interface MaterialYardResult {
 timing:{wall:YardDistribution;gpu:YardDistribution|null;submit:YardDistribution}|null;
 adapter:AdapterDetails;
 model:{
  rateLimited?:boolean;barrier?:boolean;strikeTarget?:number;bricks?:number[];rubble?:number;overload?: boolean; speed:YardSpeed|0|0.6; support?:YardSupport;probe?:Exclude<YardTrial,"impact">;pulse?:number; deck:number; wall:number; props:number;
  parts:Array<{p:Vec3;r:number;m:number;box:boolean;kind:string}>;
  edges:Array<{a:number;b:number;kind:string;limit:number;k:number}>;
  cabin:{parent:number;first:number;wheels:number[];capsules:Vec3[]};
 };
 budgets?:YardBudget[];ledger?:WallBalance[];hist?:number[];rows:MaterialYardRow[];
 poses:Array<{xyz:number[];spin:number[];failed:number[];split:boolean}>;
 timings:Array<{frame:number;wall:number;submit:number;gpu:number|null}>;
 shaderSHA256:string;digest:string;summary:MaterialYardRow;dispatches:number;workgroups:number;
}
/** A bounded finite-structure capture or separately timed resident run. */
export function captureMaterialYard(options?:{
 rateLimited?:boolean;energyAudit?:boolean;barrier?:boolean;measureCrush?:boolean;ledger?:boolean;support?:YardSupport;trial?:YardTrial;speed?:YardSpeed;striped?:boolean;anyImpact?:boolean;striker?:boolean;masks?:boolean;masonry?:boolean;overload?:boolean;exhaustive?:boolean;benchmark?:boolean;
 control?:"normal"|"ghost"|"unbreakable"|"noShatter"|"elastic";
}):Promise<MaterialYardResult>;
interface YardDistribution {median:number;p95:number;max:number}
export function compareMaterialYard(a:MaterialYardResult,b:MaterialYardResult):true;
export function verifyYardRamp(results:MaterialYardResult[]):true;
export function verifyYardOpening(capture:MaterialYardResult):{frame:number;y:number;z:number;occupiedBefore:number;occupiedAfter:null;retainedPost:number;retainedZ:number};
export function verifyDeckOverload(capture:MaterialYardResult):{tile:number;impulse:number};
export function verifyMasonry(capture:MaterialYardResult):true;
export function verifyBrickStrike(capture:MaterialYardResult):{id:number;gap:number;receiver:number;pressure:number};

export type YardSupport = "original"|"seated"|"braced"|"truss"|"fold";
export type YardTrial = "impact"|"pulse"|"roll"|"rest";
export type SupportSample = Record<"postX"|"panel"|"chassis"|"passenger"|"mortar"|"wheel"|"deck"|"rig"|"clip"|"frame"|"damage"|"plastic"|"verticalSpeed"|"post"|"crate"|"kinetic"|"slip"|"mechanical",number>;
export interface SupportAudit {
 maximum:SupportSample;end:SupportSample;jitter:number;wallJitter:number;travel:number;
 lateVerticalSpeed:number;lateKinetic:number;energyGain:number;energyChange:number;irreversible:boolean;
}
export function assessSupport(capture:MaterialYardResult):SupportAudit;
export function verifySupport(capture:MaterialYardResult):SupportAudit;
export function assessApproach(capture:MaterialYardResult):{firstHit:number;peak:Record<"panel"|"chassis"|"passenger"|"wheel",number>;failed:number};
export interface WallBalance {frame:number;original:Vec3;rubble:Vec3;gravity:number;vehicle:Vec3;vehicleRubble:Vec3;deck:Vec3;crates:Vec3}
export function verifyWallLedger(capture:MaterialYardResult):{first:{step:number;normal:number};peakResidual:number;peakX:number;cumulative:number;final:WallBalance};
export function yardYawProbe(degrees?:number):{degrees:number;energy:number;peakForce:number;peakLengthError:number;broken:number};
export function verifyYardTruss(support?:"truss"|"fold",rateLimited?:boolean):Promise<{adapter:AdapterDetails;radial:Array<{direction:Vec3;speed:number;damping:number;a:Vec3;b:Vec3;power:number;off:Vec3[];rejected:boolean}>;samples:Array<{axis:Vec3;degrees:number;load:number;energy:number;strain:number;error:number;net:number;torque:number;peak:number}>}>;
export type CrushSample = Record<"nose"|"intrusion"|"vehicleJ"|"wallJ"|"rubbleJ"|"mass"|"x"|"v"|"plasticJ"|"yields"|"tears",number>&{railSet:number|null};
export type CrushAudit = Record<"mass"|"incidentJ"|"nose"|"peakCrush"|"endCrush"|"peakIntrusion"|"peakWallAndRubbleJ"|"peakRubbleJ"|"endVehicleJ"|"netMechanicalLossJ"|"peakDecel"|"exitSpeed"|"travelFromHit"|"yields"|"tears"|"normalImpulse",number>&{firstStop:number|null;plasticJ:number|null;permanentRailSet:number|null};
export function assessCrush(capture:MaterialYardResult):CrushAudit;
export function verifyCrush(ramp:MaterialYardResult[],baseline:MaterialYardResult):true;
export interface YardWitness {step:number;i:number;j:number;normal:Vec3;velocity:Vec3;depth:number;inv:number;impulse:number;spin:Vec3;applied:Vec3}
export interface YardBudget {
 kinetic:number;potential:number;elastic:number;work:number[];release:number;failure:number;
 witnesses:YardWitness[];slip:YardWitness[];
}
export interface YardWork {
 friction:{samples:number;capped:number;tyres:number;deck:number;maxError:number};
 loss:number;reported:number;channels:Record<string,number>;numerical:number;peakResidual:number;samples:number;maxContactError:number;peakForce:number;
 curve:Array<{frame:number;dampingWork:number;foldDampingWork:number;forward:number;force:number;crush:number;plasticJ:number;kinetic:number;wallJ:number}>;
}
export function verifyYardWork(capture:MaterialYardResult):YardWork;
export function assessYardMode(result:MaterialYardResult,frame:number):Record<"frame"|"node"|"degree"|"pair"|"lambda"|"stiffness"|"originalGain"|"refinedGain"|"originalIndex"|"refinedIndex",number>;
