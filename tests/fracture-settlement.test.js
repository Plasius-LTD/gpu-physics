import test from "node:test";
import assert from "node:assert/strict";
import { createPvoxFractureSettlementV1, PvoxFractureSettlementError } from "../src/fracture.js";

const hash = digit => digit.repeat(64);
const placement = {baseContentHash:hash("a"),basePageSetHash:hash("b"),placementId:"stone-wall-1",gridVersion:"grid-v1",revision:0,rootHash:hash("c"),latestJournalHash:hash("0")};
const source = {
  schemaVersion:1,geometryMode:"solid",occupancyKind:"verified-solid-collision",placement,
  evidence:{subjectContentHash:placement.baseContentHash,physicalInventoryHash:hash("d"),massPropertiesEvidenceHash:hash("e"),
    bondGraphEvidenceHash:hash("f"),interiorLayersEvidenceHash:hash("1")},
  gridDimensions:[4,2,1],cellSizeMetres:1,
  regions:[{regionIndex:0,regionId:"stone",materialId:"masonry"},{regionIndex:1,regionId:"wood",materialId:"oak"}],
  cells:[{index:0,regionIndex:0,massMicroKg:1_000_000},{index:1,regionIndex:0,massMicroKg:1_000_000},
    {index:2,regionIndex:1,massMicroKg:500_001},{index:3,regionIndex:1,massMicroKg:500_002}],
  bonds:[{a:0,b:1},{a:1,b:2},{a:2,b:3}],
};
const journal=(current=placement,operationId="fracture-1",root="4",receipt="5")=>({
  baseContentHash:current.baseContentHash,basePageSetHash:current.basePageSetHash,placementId:current.placementId,
  gridVersion:current.gridVersion,operationId,expectedRevision:current.revision,resultingRevision:current.revision+1,
  previousJournalHash:current.latestJournalHash,expectedRootHash:current.rootHash,resultingRootHash:hash(root),journalHash:hash(receipt),
});
const commit=(severedBonds, link=journal())=>({schemaVersion:1,journal:link,severedBonds});
const reject=(fn,code)=>assert.throws(fn,e=>e instanceof PvoxFractureSettlementError&&e.code===code);
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);

test("accepted bond severance extracts stable material fragments with exact mass, cells and derived inertia",()=>{
  const settlement=createPvoxFractureSettlementV1(source);
  const initial=settlement.getSnapshot();
  assert.equal(initial.fragments.length,1);assert.equal(initial.totalMassMicroKg,3_000_003);
  const result=settlement.apply(commit([{a:1,b:2}]));
  assert.equal(result.status,"applied");assert.equal(result.snapshot.placement.revision,1);
  assert.equal(result.snapshot.placement.rootHash,hash("4"));
  assert.deepEqual(result.dirtyBondBounds,{min:[1,0,0],max:[3,1,1]});
  assert.equal(result.severedBondCount,1);
  const [stone,wood]=result.snapshot.fragments;
  assert.deepEqual([stone.anchorCellIndex,wood.anchorCellIndex],[0,2]);
  assert.deepEqual(stone.cellIndices,[0,1]);assert.deepEqual(wood.cellIndices,[2,3]);
  assert.deepEqual(stone.regions,[{regionIndex:0,occupiedCells:2,massMicroKg:2_000_000}]);
  assert.deepEqual(wood.regions,[{regionIndex:1,occupiedCells:2,massMicroKg:1_000_003}]);
  assert.equal(stone.massMicroKg+wood.massMicroKg,initial.totalMassMicroKg);
  assert.equal(stone.activeBondCount,1);assert.equal(wood.activeBondCount,1);
  assert.deepEqual(stone.activeBonds,[{a:0,b:1}]);assert.deepEqual(wood.activeBonds,[{a:2,b:3}]);
  assert.equal(result.operationId,"fracture-1");
  assert.deepEqual(stone.boundsCells,{min:[0,0,0],max:[2,1,1]});
  assert.deepEqual(stone.centerOfMassMetres,[1,.5,.5]);
  close(stone.inertiaKgM2[0],1/3);close(stone.inertiaKgM2[1],5/6);close(stone.inertiaKgM2[2],5/6);
  assert.deepEqual(stone.inertiaKgM2.slice(3),[0,0,0]);
  assert.equal(result.snapshot.totalMassMicroKg,initial.totalMassMicroKg);
  assert.deepEqual(result.snapshot.regions,initial.regions);
  assert.deepEqual(source.bonds,[{a:0,b:1},{a:1,b:2},{a:2,b:3}]);
});

test("explicit bonds alone determine connectivity; adjacent cells without reviewed bond are not welded",()=>{
  const settlement=createPvoxFractureSettlementV1({...source,bonds:[{a:0,b:1}]});
  assert.deepEqual(settlement.getSnapshot().fragments.map(f=>f.cellIndices),[[0,1],[2],[3]]);
  const result=settlement.apply(commit([{a:0,b:1}]));
  assert.deepEqual(result.snapshot.fragments.map(f=>f.cellIndices),[[0],[1],[2],[3]]);
  assert.equal(result.snapshot.activeBondCount,0);
  const inertia=result.snapshot.fragments[0].inertiaKgM2;
  close(inertia[0],1/6);close(inertia[1],1/6);close(inertia[2],1/6);
});

test("cycle severance alone cannot invent a disconnected fragment; subsequent accepted severance does",()=>{
  const square={...source,gridDimensions:[2,2,1],bonds:[{a:0,b:1},{a:0,b:2},{a:1,b:3},{a:2,b:3}]};
  const settlement=createPvoxFractureSettlementV1(square);
  const initial=settlement.getSnapshot();
  const one=settlement.apply(commit([{a:0,b:1}]));
  assert.equal(one.snapshot.fragments.length,1);
  assert.deepEqual(one.snapshot.fragments[0].inertiaKgM2,initial.fragments[0].inertiaKgM2);
  const two=settlement.apply(commit([{a:0,b:2}],journal(one.snapshot.placement,"fracture-2","6","7")));
  assert.deepEqual(two.snapshot.fragments.map(f=>f.cellIndices),[[0],[1,2,3]]);
  assert.ok(Math.abs(two.snapshot.fragments[1].inertiaKgM2[3])>0); // off-diagonal inertia retained
  assert.equal(two.snapshot.totalMassMicroKg,initial.totalMassMicroKg);
});

test("exact replay idempotent; foreign, stale, conflicting or already-severed journals leave state unchanged",()=>{
  const settlement=createPvoxFractureSettlementV1(source);
  const request=commit([{a:1,b:2}]);
  const first=settlement.apply(request);
  const replay=settlement.apply(request);
  assert.equal(replay.status,"replayed");assert.equal(replay.severedBondCount,0);assert.equal(replay.dirtyBondBounds,null);
  assert.deepEqual(replay.snapshot,first.snapshot);
  reject(()=>settlement.apply(commit([{a:0,b:1}])), "conflicting-operation");
  reject(()=>settlement.apply(commit([{a:0,b:1}],journal(first.snapshot.placement,"fracture-1","6","7"))),"conflicting-operation");
  reject(()=>settlement.apply(commit([{a:0,b:1}],{...journal(first.snapshot.placement,"other","6","7"),placementId:"other"})),"identity-mismatch");
  reject(()=>settlement.apply(commit([{a:0,b:1}],{...journal(first.snapshot.placement,"other","6","7"),expectedRootHash:hash("9")})),"stale-journal");
  reject(()=>settlement.apply(commit([{a:0,b:1}],{...journal(first.snapshot.placement,"other","6","7"),previousJournalHash:hash("9")})),"stale-journal");
  reject(()=>settlement.apply(commit([{a:1,b:2}],journal(first.snapshot.placement,"other","6","7"))),"bond-conflict");
  reject(()=>settlement.apply(commit([{a:0,b:2}],journal(first.snapshot.placement,"other","6","7"))),"bond-conflict");
  assert.deepEqual(settlement.getSnapshot(),first.snapshot);
  const second=settlement.apply(commit([{a:0,b:1}],journal(first.snapshot.placement,"next","6","7")));
  reject(()=>settlement.apply(request),"stale-journal");
  assert.deepEqual(second.snapshot.fragments.map(f=>f.cellIndices),[[0],[1],[2,3]]);
});

test("malformed evidence, source geometry, mass, bounds and bonds fail closed",()=>{
  for(const invalid of [
    {...source,geometryMode:"shell"},{...source,occupancyKind:"render"},
    {...source,evidence:{...source.evidence,bondGraphEvidenceHash:""}},{...source,evidence:{...source.evidence,subjectContentHash:hash("2")}},
    {...source,evidence:undefined},{...source,placement:{...placement,revision:-1}},
    {...source,gridDimensions:[0,2,1]},{...source,cellSizeMetres:NaN},
    {...source,regions:[{regionIndex:1,regionId:"stone",materialId:"stone"}]},
    {...source,regions:[source.regions[0],{...source.regions[0],regionIndex:1}]},
    {...source,cells:[{...source.cells[0],massMicroKg:0}]},
    {...source,cells:[{...source.cells[0],massMicroKg:.5}]},
    {...source,cells:[{...source.cells[0],regionIndex:3}]},
    {...source,cells:[{...source.cells[0],index:8}]},
    {...source,cells:[source.cells[1],source.cells[0]]},
    {...source,cells:[source.cells[0],source.cells[0]]},
    {...source,cells:[{...source.cells[0],massMicroKg:Number.MAX_SAFE_INTEGER},source.cells[1]]},
    {...source,bonds:[{a:0,b:0}]},{...source,bonds:[{a:0,b:4}]},{...source,bonds:[{a:0,b:2}]},
    {...source,bonds:[{a:1,b:2},{a:0,b:1}]},{...source,bonds:[{a:0,b:1},{a:0,b:1}]},
  ]) reject(()=>createPvoxFractureSettlementV1(invalid), "invalid-input");
  reject(()=>createPvoxFractureSettlementV1({...source,gridDimensions:[257,2,1]}),"limit-exceeded");
  reject(()=>createPvoxFractureSettlementV1({...source,cells:Array(65537).fill(source.cells[0])}),"limit-exceeded");
});

test("invalid journal operation and cancellation never advance revision or expose mutable settlement state",()=>{
  const settlement=createPvoxFractureSettlementV1(source);
  const before=settlement.getSnapshot();
  for(const bad of [
    {schemaVersion:2,journal:journal(),severedBonds:[{a:0,b:1}]},
    commit([]),commit([{a:1,b:0}]),commit([{a:0,b:1},{a:0,b:1}]),
    commit([{a:2,b:3},{a:0,b:1}]),
    commit([{a:0,b:1}],{...journal(),resultingRevision:3}),
    commit([{a:0,b:1}],{...journal(),resultingRootHash:placement.rootHash}),
    commit([{a:0,b:1}],{...journal(),journalHash:placement.latestJournalHash}),
    commit([{a:0,b:1}],{...journal(),journalHash:"A".repeat(64)}),
    commit([{a:0,b:1}],{...journal(),attestationToken:"secret-do-not-retain"}),
    {...commit([{a:0,b:1}]),get journal(){throw new Error("accessor must not be called")}},
  ]) reject(()=>settlement.apply(bad),"invalid-input");
  reject(()=>settlement.apply(commit(Array(4097).fill({a:0,b:1}))),"limit-exceeded");
  const controller=new AbortController();controller.abort();
  reject(()=>settlement.apply(commit([{a:0,b:1}]),{signal:controller.signal}),"aborted");
  reject(()=>settlement.apply(commit([{a:0,b:1}]),{signal:{}}),"invalid-input");
  assert.deepEqual(settlement.getSnapshot(),before);
  before.fragments[0].cellIndices.push(99);before.placement.rootHash=hash("9");
  assert.equal(settlement.getSnapshot().placement.rootHash,placement.rootHash);
  assert.deepEqual(settlement.getSnapshot().fragments[0].cellIndices,[0,1,2,3]);
});

test("dense solid projection deterministically splits a two-layer material slab and preserves mass and inertia",()=>{
  const sx=32,sy=32,sz=2,count=sx*sy*sz;
  const cells=Array.from({length:count},(_,i)=>({index:i,regionIndex:i%sx<sx/2?0:1,massMicroKg:i%7+1}));
  const bonds=[];
  const severed=[];
  for(let i=0;i<count;i++){
    const x=i%sx,y=Math.floor(i/sx)%sy,z=Math.floor(i/(sx*sy));
    if(x+1<sx){const edge={a:i,b:i+1};bonds.push(edge);if(x===sx/2-1)severed.push(edge);}
    if(y+1<sy)bonds.push({a:i,b:i+sx});
    if(z+1<sz)bonds.push({a:i,b:i+sx*sy});
  }
  const projection={...source,gridDimensions:[sx,sy,sz],cellSizeMetres:.125,cells,bonds};
  const a=createPvoxFractureSettlementV1(projection),b=createPvoxFractureSettlementV1(projection);
  const before=a.getSnapshot().fragments[0];
  const result=a.apply(commit(severed));
  assert.deepEqual(result,b.apply(commit(severed)));
  const frags=result.snapshot.fragments;
  assert.equal(frags.length,2);assert.deepEqual(frags.map(f=>f.cellIndices.length),[1024,1024]);
  assert.equal(result.snapshot.totalMassMicroKg,cells.reduce((sum,c)=>sum+c.massMicroKg,0));
  assert.equal(new Set(frags.flatMap(f=>f.cellIndices)).size,count);
  assert.equal(result.severedBondCount,64);
  assert.equal(frags.reduce((n,f)=>n+f.activeBonds.length,0),bonds.length-severed.length);
  assert.ok(frags.every(f=>f.activeBonds.every(edge=>f.cellIndices.includes(edge.a)&&f.cellIndices.includes(edge.b))));
  // Parallel-axis reconstruction using fragment tensor and COM must match
  // the parent tensor within floating-point roundoff.
  const reconstructed=[0,0,0,0,0,0];
  for(const f of frags){
    const [x,y,z]=f.centerOfMassMetres.map((c,k)=>c-before.centerOfMassMetres[k]);
    const m=f.massMicroKg/1e6;
    const offset=[m*(y*y+z*z),m*(x*x+z*z),m*(x*x+y*y),-m*x*y,-m*x*z,-m*y*z];
    for(let k=0;k<6;k++)reconstructed[k]+=f.inertiaKgM2[k]+offset[k];
  }
  for(let k=0;k<6;k++)close(reconstructed[k],before.inertiaKgM2[k]);
});

test("safe integer mass ledger remains exact at its boundary and source/journal sparse data or genesis misuse fails closed",()=>{
  const big={...source,gridDimensions:[2,1,1],
    cells:[{index:0,regionIndex:0,massMicroKg:Number.MAX_SAFE_INTEGER-1},{index:1,regionIndex:1,massMicroKg:1}],
    bonds:[{a:0,b:1}]};
  const editor=createPvoxFractureSettlementV1(big);
  const split=editor.apply(commit([{a:0,b:1}]));
  assert.equal(split.snapshot.totalMassMicroKg,Number.MAX_SAFE_INTEGER);
  assert.equal(split.snapshot.fragments[0].massMicroKg,Number.MAX_SAFE_INTEGER-1);
  assert.equal(split.snapshot.fragments[1].massMicroKg,1);
  for(const bad of [
    {...source,cells:new Array(2)},{...source,bonds:new Array(2)},
    {...source,regions:new Array(2)},{...source,gridDimensions:new Array(3)},
    {...source,placement:{...placement,latestJournalHash:hash("9")}},
    {...source,placement:{...placement,revision:1}},
    {...source,cellSizeMetres:2**-25},
    {...source,regions:[{regionIndex:0,regionId:"a:b",materialId:"c"},{regionIndex:1,regionId:"a:b",materialId:"c"}]},
  ])reject(()=>createPvoxFractureSettlementV1(bad),"invalid-input");
  const good=createPvoxFractureSettlementV1({...source,regions:[{regionIndex:0,regionId:"a:b",materialId:"c"},{regionIndex:1,regionId:"a",materialId:"b:c"}]});
  reject(()=>good.apply(commit(new Array(1))),"invalid-input");
  reject(()=>good.apply(commit([{a:0,b:1}],{...journal(),previousJournalHash:hash("8")})),"invalid-input");
  reject(()=>good.apply(commit([{a:0,b:1}],{...journal(),journalHash:hash("0")})),"invalid-input");
  assert.equal(good.getSnapshot().placement.revision,0);
});

test("a late conflicting bond rolls back the entire multi-severance and source aliases cannot rewrite authority",()=>{
  const mutable=structuredClone(source);
  const settlement=createPvoxFractureSettlementV1(mutable);
  const before=settlement.getSnapshot();
  mutable.cells[0].massMicroKg=900;mutable.bonds[0].a=3;mutable.placement.rootHash=hash("8");
  assert.deepEqual(settlement.getSnapshot(),before);
  // First pair is active; second is non-existent. Neither may be committed.
  reject(()=>settlement.apply(commit([{a:0,b:1},{a:0,b:2}])),"bond-conflict");
  assert.deepEqual(settlement.getSnapshot(),before);
  const valid=settlement.apply(commit([{a:0,b:1}]));
  assert.equal(valid.snapshot.fragments[0].massMicroKg,1_000_000);
  reject(()=>createPvoxFractureSettlementV1({...source,regions:Array(257).fill(source.regions[0])}),"limit-exceeded");
  reject(()=>createPvoxFractureSettlementV1({...source,bonds:Array(196609).fill(source.bonds[0])}),"limit-exceeded");
});
