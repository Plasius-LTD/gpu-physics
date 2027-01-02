import {
  createPvoxFractureSettlementV1,
  type PvoxFractureSourceV1,
  type PvoxFractureCommitV1,
  type PvoxFractureResultV1,
} from "@plasius/gpu-physics/fracture";
declare const source:PvoxFractureSourceV1;
declare const commit:PvoxFractureCommitV1;
const settlement=createPvoxFractureSettlementV1(source);
const result:PvoxFractureResultV1=settlement.apply(commit,{signal:new AbortController().signal});
const mass:number=result.snapshot.totalMassMicroKg;
const inertia:readonly [number,number,number,number,number,number]=result.snapshot.fragments[0]!.inertiaKgM2;
void mass;void inertia;
// @ts-expect-error a render shell is not authoritative solid fracture input.
createPvoxFractureSettlementV1({...source,geometryMode:"shell"});
// @ts-expect-error accepted severance uses explicit endpoint pairs, not a damage value.
settlement.apply({...commit,severedBonds:[{a:1,damage:10}]});
// @ts-expect-error journal identity and revision are required.
settlement.apply({schemaVersion:1,severedBonds:[{a:0,b:1}]});
