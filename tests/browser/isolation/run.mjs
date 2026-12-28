import {compare,stringify,canonical} from "./compare.mjs";
const archived={
 K:"5ff14ad6790e1b94139c5b46e09e209a94927ae97e32e04ba25cc851fcb58586",
 D:"b3a8292c65175ad5882021d87b754b813c384f86eb323cd0c4b1fce1f29db4be",
 G:"84d534cddee0a59acbdeb725bc4b06bf8ef7cc264975a80f8639b30912acab78",
 H:"0909777160393ccc61163804ef3604d570fbfb1010dbaf0e14444df057292355",
 PSC:"cd92c77787d849c949c93da06df05bea7a536fdb00515ec0db024227b3a2e92f"
};
export const matrix=["D","G","base","S","P","C","PSC","S-direct","P-single","C-direct","PS","PC","SC","H","D"];
async function digest(text){
 const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(text));
 return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
}
async function load(id,manifest) {
 if(id!=="K"&&!matrix.includes(id)) throw Error("Unknown variant");
 const bundle=await (await fetch("./api/"+id+".js")).text();
 const hash=await digest(bundle);
 if(hash!==(archived[id]??manifest.variants[id].bundle))throw Error("Wrong build "+id);
 window.api=undefined;
 const url=URL.createObjectURL(new Blob([bundle],{type:"text/javascript"}));
 try {await import(url);} finally {URL.revokeObjectURL(url);}
 return {api:window.api,hash};
}
export async function isolate({ids=matrix,mode="full",onRow=()=>{},onStart=()=>{}}={}){
 if(ids[0]!=="D"||!["full","early","smoke"].includes(mode)) throw Error("Start with D and choose a supported mode");
 const manifest=await (await fetch("./manifest.json")).json();
 const rows=[];
 let baseline;
 for(const id of ids){
  onStart(id);
  const {api,hash}=await load(id,manifest);
  const frames=[];
  let adapter,checks;
  if(mode==="full"){
   const result=await api.verifyPhysicsScenes({full:true,onFrame:f=>frames.push(f)});
   checks=result.tests.filter(t=>t.pass).length;
   adapter=result.adapter;
   if(checks!==29||frames.length!==97||frames.some((f,k)=>f.ticks!==k*5))throw Error("Incomplete verification "+id);
  }else{
   const session=await api.openPhysicsScene("crash");
   try {
    adapter=session.adapter;
    frames.push(session.initial,...await session.capture(mode==="early"?5:1,1));
   }finally{session.dispose();}
  }
  baseline??=frames;
  const row={id,mode,adapter,checks,hash,dispatches:frames.at(-1).dispatches,
   raw:await digest(stringify(frames)),
   normalized:await digest("["+frames.map(canonical).join(",")+"]"),
   ...compare(baseline,frames)};
  rows.push(row);
  onRow(row);
 }
 return rows;
}

// Run timing outside the correctness readbacks and do not render during a sample.
export async function bracket({scene="crash",onStart=()=>{},onRow=()=>{}}={}) {
 if(!["closed","crash"].includes(scene))throw Error("Unsupported benchmark scene");
 const rows=[];
 for(const id of ["D","K","D"]){
  onStart(id);
  const {api,hash}=await load(id,{});
  const report=await api.benchmarkPhysicsScene(scene);
  if(!report.stateMatch||report.frames!==240||report.warmupFrames!==10||report.ticksPerFrame!==2)
   throw Error("Incompatible workload or resident mismatch");
  const row={id,hash,report};
  rows.push(row);
  onRow(row);
 }
 return rows;
}
