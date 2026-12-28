import test from 'node:test';
import assert from 'node:assert/strict';
import { rigLayers } from '../src/scenes/crash-gpu.js';
test('independent rig operations share a layer while every shared endpoint stays ordered',()=>{
 const ids=[[0,1],[1,2],[3,4],[0,4,5],[5,6,7,6],[1,2,3,4]];
 assert.deepEqual(rigLayers(ids),[[0,2],[1,3],[4,5]]);
 assert.deepEqual(rigLayers([]),[]);
 assert.deepEqual(rigLayers(Array.from({length:18},(_,i)=>[2*i,2*i+1])).map(r=>r.length),[8,8,2]);
});

import { makeScene } from '../src/scenes/crash.js';
test('lower service cover has independent breakaway clips and finite reinforced cohesion',()=>{
  const scene=makeScene();
  const cover=(s,p)=>s.bonds.filter(e=>s.panels[p].includes(e.a)).map(e=>e.limit);
  assert.deepEqual(cover(scene,0),[.32,.32,.06,.06]);
  assert.deepEqual(cover(scene,1),[.10,.10,.11,.11]);
  assert.deepEqual(cover(makeScene(10,false,{mountScale:1.5,materialScale:.75}),0),[.24,.24,.09,.09]);
});
