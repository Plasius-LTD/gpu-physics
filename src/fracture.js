/** Portable settlement of already-authorised solid collision bond severance.
 * No damage/force decision, PVOX decoder, renderer or catalog writes.
 */
const LIMITS = Object.freeze({axis:256,cells:65536,bonds:196608,regions:256,changes:4096});
const identifier=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;
const digest=/^[0-9a-f]{64}$/u;
const GENESIS_HASH="0".repeat(64);

export class PvoxFractureSettlementError extends Error {
  constructor(code) {super(`PVOX fracture settlement rejected: ${code}`);this.name="PvoxFractureSettlementError";this.code=code;}
}
const fail=code=>{throw new PvoxFractureSettlementError(code);};
const uint=value=>Number.isSafeInteger(value)&&value>=0;
const id=value=>typeof value==="string"&&identifier.test(value);
const hash=value=>typeof value==="string"&&digest.test(value);
function dataRecord(value,keys) {
  if(!value||typeof value!=="object"||Array.isArray(value))fail("invalid-input");
  const own=Reflect.ownKeys(value);
  if(own.length!==keys.length||!keys.every(k=>Object.hasOwn(value,k)&&
    Object.hasOwn(Object.getOwnPropertyDescriptor(value,k)??{},"value")))fail("invalid-input");
}
function boundedArray(value,limit,nonempty=false){
  if(!Array.isArray(value)||(nonempty&&value.length===0))fail("invalid-input");
  if(value.length>limit)fail("limit-exceeded");
  for(let i=0;i<value.length;i++)
    if(!Object.hasOwn(Object.getOwnPropertyDescriptor(value,i)??{},"value"))fail("invalid-input");
}
function safeAdd(a,b){
  const n=a+b;
  if(!Number.isSafeInteger(n))fail("invalid-input");
  return n;
}
function abort(signal){
  if(signal!==undefined&&(!signal||typeof signal.aborted!=="boolean"||
    typeof signal.addEventListener!=="function"||typeof signal.removeEventListener!=="function"))fail("invalid-input");
  if(signal?.aborted)fail("aborted");
}
function point(i,dims){return [i%dims[0],Math.floor(i/dims[0])%dims[1],Math.floor(i/(dims[0]*dims[1]))];}
function include(bounds,index,dims){
  const p=point(index,dims);
  if(!bounds)return {min:p,max:p.map(v=>v+1)};
  for(let axis=0;axis<3;axis++){
    bounds.min[axis]=Math.min(bounds.min[axis],p[axis]);
    bounds.max[axis]=Math.max(bounds.max[axis],p[axis]+1);
  }
  return bounds;
}
function adjacent(a,b,dims){
  const p=point(a,dims),q=point(b,dims);
  return p.reduce((n,x,axis)=>n+Math.abs(x-q[axis]),0)===1;
}
const bondKey=(a,b)=>`${a}:${b}`;
const placementKeys=["baseContentHash","basePageSetHash","placementId","gridVersion","revision","rootHash","latestJournalHash"];
function copyPlacement(value){
  dataRecord(value,placementKeys);
  if(!id(value.placementId)||!id(value.gridVersion)||!uint(value.revision)||
    ![value.baseContentHash,value.basePageSetHash,value.rootHash,value.latestJournalHash].every(hash)||
    (value.revision===0)!==(value.latestJournalHash===GENESIS_HASH))fail("invalid-input");
  const {baseContentHash,basePageSetHash,placementId,gridVersion,revision,rootHash,latestJournalHash}=value;
  return {baseContentHash,basePageSetHash,placementId,gridVersion,revision,rootHash,latestJournalHash};
}
function copyEvidence(value,placement){
  dataRecord(value,["subjectContentHash","physicalInventoryHash","massPropertiesEvidenceHash","bondGraphEvidenceHash","interiorLayersEvidenceHash"]);
  const {subjectContentHash,physicalInventoryHash,massPropertiesEvidenceHash,bondGraphEvidenceHash,interiorLayersEvidenceHash}=value;
  if(subjectContentHash!==placement.baseContentHash||
    ![subjectContentHash,physicalInventoryHash,massPropertiesEvidenceHash,bondGraphEvidenceHash,interiorLayersEvidenceHash].every(hash))fail("invalid-input");
  return {subjectContentHash,physicalInventoryHash,massPropertiesEvidenceHash,bondGraphEvidenceHash,interiorLayersEvidenceHash};
}
function copyBonds(value,limit,nonempty){
  boundedArray(value,limit,nonempty);
  let previousA=-1,previousB=-1;
  return value.map(bond=>{
    dataRecord(bond,["a","b"]);
    const {a,b}=bond;
    if(!uint(a)||!uint(b)||a>=b||a<previousA||(a===previousA&&b<=previousB))fail("invalid-input");
    previousA=a;previousB=b;
    return {a,b};
  });
}
function addMaterial(ledger,cell){
  const item=ledger.get(cell.regionIndex)??{regionIndex:cell.regionIndex,occupiedCells:0,massMicroKg:0};
  item.occupiedCells++;item.massMicroKg=safeAdd(item.massMicroKg,cell.massMicroKg);
  ledger.set(cell.regionIndex,item);
}
const materialList=ledger=>[...ledger.values()].sort((a,b)=>a.regionIndex-b.regionIndex);

function prepare(source){
  dataRecord(source,["schemaVersion","geometryMode","occupancyKind","placement","evidence","gridDimensions","cellSizeMetres","regions","cells","bonds"]);
  if(source.schemaVersion!==1||source.geometryMode!=="solid"||source.occupancyKind!=="verified-solid-collision")fail("invalid-input");
  const placement=copyPlacement(source.placement),evidence=copyEvidence(source.evidence,placement);
  boundedArray(source.gridDimensions,3,true);
  if(source.gridDimensions.length!==3||!source.gridDimensions.every(v=>uint(v)&&v>0)||!Number.isFinite(source.cellSizeMetres)||
    source.cellSizeMetres<2**-24||source.cellSizeMetres>1000)fail("invalid-input");
  const dims=[...source.gridDimensions],size=source.cellSizeMetres;
  if(dims.some(v=>v>LIMITS.axis))fail("limit-exceeded");
  const gridCount=dims[0]*dims[1]*dims[2];
  boundedArray(source.regions,LIMITS.regions,true);
  const pairs=new Set();
  const regions=source.regions.map((region,i)=>{
    dataRecord(region,["regionIndex","regionId","materialId"]);
    const {regionIndex,regionId,materialId}=region;
    if(regionIndex!==i||!id(regionId)||!id(materialId)||pairs.has(JSON.stringify([regionId,materialId])))fail("invalid-input");
    // An unambiguous tuple avoids collisions between colon-bearing IDs.
    pairs.add(JSON.stringify([regionId,materialId]));
    return {regionIndex,regionId,materialId};
  });
  boundedArray(source.cells,LIMITS.cells,true);
  const byIndex=new Map(),ledger=new Map();
  let prior=-1,totalMass=0;
  const cells=source.cells.map((cell,ordinal)=>{
    dataRecord(cell,["index","regionIndex","massMicroKg"]);
    const {index,regionIndex,massMicroKg}=cell;
    if(!uint(index)||index>=gridCount||index<=prior||!uint(regionIndex)||regionIndex>=regions.length||
      !uint(massMicroKg)||massMicroKg===0)fail("invalid-input");
    prior=index;totalMass=safeAdd(totalMass,massMicroKg);
    byIndex.set(index,ordinal);
    const copy={index,regionIndex,massMicroKg};addMaterial(ledger,copy);return copy;
  });
  const bonds=copyBonds(source.bonds,LIMITS.bonds,false);
  const byBond=new Map();
  const endpoints=bonds.map(({a,b},index)=>{
    if(!byIndex.has(a)||!byIndex.has(b)||!adjacent(a,b,dims))fail("invalid-input");
    byBond.set(bondKey(a,b),index);return [byIndex.get(a),byIndex.get(b)];
  });
  return {placement,evidence,dims,size,regions,cells,bonds,endpoints,byBond,totalMass,ledger:materialList(ledger)};
}

/** Compute exact component mass/region membership and physical cube inertia. */
function extract(prepared,active,placement){
  const {cells,bonds,endpoints,dims,size,totalMass,ledger,regions,evidence}=prepared;
  const parent=Int32Array.from({length:cells.length},(_,i)=>i);
  const rank=new Uint8Array(cells.length);
  const find=i=>{
    while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i];}
    return i;
  };
  let activeBondCount=0;
  for(let i=0;i<endpoints.length;i++){
    if(!active[i])continue;
    activeBondCount++;
    let [a,b]=endpoints[i];a=find(a);b=find(b);
    if(a===b)continue;
    if(rank[a]<rank[b])[a,b]=[b,a];
    parent[b]=a;if(rank[a]===rank[b])rank[a]++;
  }
  // Cells are canonical index-ordered: first cell is each component's stable
  // anchor, independent of union-find tree shape or scheduling.
  const groups=new Map();
  for(let i=0;i<cells.length;i++){
    const root=find(i),list=groups.get(root)??[];
    list.push(cells[i]);groups.set(root,list);
  }
  const componentBonds=new Map();
  for(let i=0;i<endpoints.length;i++)if(active[i]){
    const root=find(endpoints[i][0]),list=componentBonds.get(root)??[];
    list.push({...bonds[i]});componentBonds.set(root,list);
  }
  let settledMass=0,settledCells=0;
  const settledLedger=new Map();
  const fragments=[];
  for(const [root,members] of groups){
    let massMicroKg=0,boundsCells=null;
    const material=new Map(),moments=[0n,0n,0n];
    const cellIndices=[];
    for(const cell of members){
      massMicroKg=safeAdd(massMicroKg,cell.massMicroKg);addMaterial(material,cell);addMaterial(settledLedger,cell);
      cellIndices.push(cell.index);boundsCells=include(boundsCells,cell.index,dims);
      const p=point(cell.index,dims);
      for(let axis=0;axis<3;axis++)moments[axis]+=BigInt(cell.massMicroKg)*BigInt(2*p[axis]+1);
    }
    // Exact integer mass-weighted half-cell moments, converted to metric
    // floating point only for COM and inertia—not for the mass ledger.
    const centerOfMassMetres=moments.map(m=>Number(m)/Number(2n*BigInt(massMicroKg))*size);
    const inertiaKgM2=[0,0,0,0,0,0];
    for(const cell of members){
      const p=point(cell.index,dims),m=cell.massMicroKg/1e6;
      const [x,y,z]=p.map((c,k)=>(c+.5)*size-centerOfMassMetres[k]);
      const intrinsic=m*size*size/6;
      inertiaKgM2[0]+=intrinsic+m*(y*y+z*z);
      inertiaKgM2[1]+=intrinsic+m*(x*x+z*z);
      inertiaKgM2[2]+=intrinsic+m*(x*x+y*y);
      inertiaKgM2[3]-=m*x*y;inertiaKgM2[4]-=m*x*z;inertiaKgM2[5]-=m*y*z;
    }
    settledMass=safeAdd(settledMass,massMicroKg);settledCells+=members.length;
    const activeBonds=componentBonds.get(root)??[];
    fragments.push({anchorCellIndex:cellIndices[0],cellIndices,massMicroKg,regions:materialList(material),boundsCells,
      centerOfMassMetres,inertiaKgM2,activeBonds,activeBondCount:activeBonds.length});
  }
  const combined=materialList(settledLedger);
  if(settledMass!==totalMass||settledCells!==cells.length||JSON.stringify(combined)!==JSON.stringify(ledger))
    fail("conservation-failure");
  return {schemaVersion:1,placement:{...placement},evidence:{...evidence},gridDimensions:[...dims],cellSizeMetres:size,
    materialRegions:regions.map(r=>({...r})),totalMassMicroKg:totalMass,occupiedCells:settledCells,
    regions:combined,activeBondCount,fragments};
}

function normalizeCommit(request){
  dataRecord(request,["schemaVersion","journal","severedBonds"]);
  if(request.schemaVersion!==1)fail("invalid-input");
  const j=request.journal;
  dataRecord(j,["baseContentHash","basePageSetHash","placementId","gridVersion","operationId","expectedRevision","resultingRevision",
    "previousJournalHash","expectedRootHash","resultingRootHash","journalHash"]);
  if(!id(j.placementId)||!id(j.gridVersion)||!id(j.operationId)||!uint(j.expectedRevision)||!uint(j.resultingRevision)||
    j.resultingRevision!==j.expectedRevision+1||
    ![j.baseContentHash,j.basePageSetHash,j.previousJournalHash,j.expectedRootHash,j.resultingRootHash,j.journalHash].every(hash)||
    j.expectedRootHash===j.resultingRootHash||j.previousJournalHash===j.journalHash||j.journalHash===GENESIS_HASH||
    (j.expectedRevision===0)!==(j.previousJournalHash===GENESIS_HASH))fail("invalid-input");
  const {baseContentHash,basePageSetHash,placementId,gridVersion,operationId,expectedRevision,resultingRevision,
    previousJournalHash,expectedRootHash,resultingRootHash,journalHash}=j;
  const journal={baseContentHash,basePageSetHash,placementId,gridVersion,operationId,expectedRevision,resultingRevision,
    previousJournalHash,expectedRootHash,resultingRootHash,journalHash};
  const severedBonds=copyBonds(request.severedBonds,LIMITS.changes,true);
  return {journal,severedBonds,receipt:JSON.stringify([journal,severedBonds])};
}

/**
 * Accept a verified host projection of solid collision cells, reviewed material
 * masses and face-neighbour bonds. The trusted host validates the real asset,
 * force/damage authorization and canonical journal/attestation before calling.
 * This function never reconstructs physical interiors from shell/render data.
 * @param {import("./fracture.js").PvoxFractureSourceV1} source
 * @returns {import("./fracture.js").PvoxFractureSettlementV1}
 */
export function createPvoxFractureSettlementV1(source){
  const prepared=prepare(source);
  let placement=prepared.placement;
  let active=new Uint8Array(prepared.bonds.length).fill(1);
  let snapshot=extract(prepared,active,placement);
  let previous=null;
  return {
    getSnapshot:()=>structuredClone(snapshot),
    apply(request,{signal}={}){
      abort(signal);
      const {journal:j,severedBonds,receipt}=normalizeCommit(request);
      if(j.baseContentHash!==placement.baseContentHash||j.basePageSetHash!==placement.basePageSetHash||
        j.placementId!==placement.placementId||j.gridVersion!==placement.gridVersion)fail("identity-mismatch");
      if(previous?.operationId===j.operationId){
        if(previous.receipt!==receipt)fail("conflicting-operation");
        return {status:"replayed",operationId:j.operationId,snapshot:structuredClone(snapshot),severedBondCount:0,dirtyBondBounds:null};
      }
      if(j.expectedRevision!==placement.revision||j.expectedRootHash!==placement.rootHash||
        j.previousJournalHash!==placement.latestJournalHash)fail("stale-journal");
      const nextActive=active.slice();
      let dirtyBondBounds=null;
      for(const {a,b} of severedBonds){
        const ordinal=prepared.byBond.get(bondKey(a,b));
        if(ordinal===undefined||!nextActive[ordinal])fail("bond-conflict");
        nextActive[ordinal]=0;
        dirtyBondBounds=include(dirtyBondBounds,a,prepared.dims);
        dirtyBondBounds=include(dirtyBondBounds,b,prepared.dims);
      }
      const nextPlacement={...placement,revision:j.resultingRevision,rootHash:j.resultingRootHash,latestJournalHash:j.journalHash};
      const nextSnapshot=extract(prepared,nextActive,nextPlacement);
      const result={status:"applied",operationId:j.operationId,snapshot:structuredClone(nextSnapshot),severedBondCount:severedBonds.length,dirtyBondBounds};
      abort(signal);
      placement=nextPlacement;active=nextActive;snapshot=nextSnapshot;
      previous={operationId:j.operationId,receipt};
      return result;
    },
  };
}
