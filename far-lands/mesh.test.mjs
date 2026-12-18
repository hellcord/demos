import {test} from 'node:test'
import assert from 'node:assert/strict'
import {generate} from './mesh.ts'
import {Terrain, STONE, WATER, GRASS, LEAVES, TUFT, FLOWER} from './terrain.ts'

const raw=(x,y,z)=>x+1+(z+1)*18+y*324
function sample(blocks){
  const vox = new Uint8Array(324*128)
  for(const [x,y,z,id] of blocks)vox[raw(x,y,z)]=id
  return generate({chunk:()=>vox,grid:()=>new Float32Array(256)},0,0)
}
const face=v=>v>>>18&7, tile=v=>v>>>21&15, x=v=>v&31, y=v=>v>>>10&255,z=v=>v>>>5&31
const has=(mesh,id,f)=>mesh.vertices.some(v=>face(v)===f&&tile(v)===id)
test('one packed uint32 per vertex, outward winding and visible faces only',()=>{
  const solo=sample([[1,127,3,STONE]])
  assert.equal(solo.vertices.length,24)
  assert.equal(solo.water,24)
  assert.equal(Math.max(...solo.vertices.map(y)),128)
  for(let f=0;f<6;f++){
    const [a,b,c]=solo.vertices.subarray(f*4,f*4+3)
    const [i,j,k]=[x,y,z].map(axis=>axis(b)-axis(a))
    const [u,v,w]=[x,y,z].map(axis=>axis(c)-axis(a))
    const n=[j*w-k*v,k*u-i*w,i*v-j*u]
    assert.equal(n[f>>1],f%2?-1:1)
  }
  const adjacent=sample([[1,1,1,STONE],[2,1,1,STONE]])
  assert.equal(adjacent.vertices.length,40)
  const hidden=sample([[15,1,0,STONE],[16,1,0,STONE],[15,1,-1,STONE]])
  assert.equal(hidden.vertices.length,16)
  assert.ok(!has(hidden,STONE,0)&&!has(hidden,STONE,5))
})
test('water has one surface, plants use crossed planes, reveal ground below wood',()=>{
  const m=sample([[2,56,1,WATER],[2,57,1,WATER],[2,58,4,GRASS],[2,59,4,LEAVES],[3,58,4,TUFT],[3,58,5,FLOWER]])
  assert.equal(m.vertices.length-m.water,4)
  assert.ok(has(m,WATER,2)&&has(m,GRASS,2))
  for(const plant of [TUFT,FLOWER])for(const axis of [6,7])assert.ok(has(m,plant,axis))
})
test('packed ambient occlusion uses both side neighbours of a corner',()=>{
  const m=sample([[3,4,3,STONE],[2,5,3,STONE],[3,5,4,STONE]])
  assert.ok(m.vertices.some(v=>face(v)===2&&x(v)===3&&z(v)===4&&y(v)===5&&((v>>>25)&3)===3))
})
test('near origin, crossing both boundaries and at a corner the mesh is deterministic and chunk-local',()=>{
  const t=new Terrain(63,false)
  for(const [cx,cz] of [[0,0],[784426,-1],[-784427,0],[784432,784435],[62500000,-62500000]]){
    const a=generate(t,cx,cz)
    const b=generate(new Terrain(63,false),cx,cz)
    assert.deepEqual(a.vertices,b.vertices)
    assert.deepEqual(a.grid,b.grid)
    assert.ok(a.vertices.length>0&&a.vertices.length%4===0)
    assert.ok(a.vertices.every(v=>x(v)<=16&&y(v)<=128&&z(v)<=16))
  }
})
