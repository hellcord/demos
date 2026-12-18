import {Terrain, WATER, TUFT, FLOWER, WOOD} from './terrain.ts'

// Each vertex is one uint32. Quads share a static index buffer on the GPU.
// Y = up, +x east. Faces are ordered counterclockwise as seen from outside.
const faces = [
  [ 1,   18,324, 1,0,1, 0,0,-1, 0,1,0],
  [-1,   18,324, 0,0,0, 0,0,1,  0,1,0],
  [ 324,  1,18,  0,1,1, 1,0,0,  0,0,-1],
  [-324,  1,18,  0,0,0, 1,0,0,  0,0,1],
  [ 18,   1,324, 0,0,1, 1,0,0,  0,1,0],
  [-18,   1,324, 1,0,0,-1,0,0,  0,1,0],
  [0,0,0, 0,0,0, 1,0,1, 0,1,0],
  [0,0,0, 1,0,0,-1,0,1, 0,1,0]
]
const corners = [0,0,1,0,1,1,0,1]
const solid = new Uint8Array(16).fill(1)
solid[0] = solid[TUFT] = solid[FLOWER] = solid[WATER] = 0

export type Mesh = {cx:number,cz:number,vertices:Uint32Array,water:number,grid:Float32Array,ms:number}
export function generate(t:Terrain,cx:number,cz:number): Mesh {
  const started = performance.now()
  const vox = t.chunk(cx,cz)
  const heights = new Uint8Array(324)
  for(let col=0;col<324;col++) {
    for(let i=col+127*324;i>=0;i-=324) if(solid[vox[i]]) {
      heights[col] = (i/324)|0
      break
    }
  }
  let out = new Uint32Array(16384), n=0
  const waves:number[]=[]
  for(let z=0;z<16;z++) for(let x=0;x<16;x++) {
    const col = x+1+(z+1)*18
    for(let y=0,i=col;y<128;y++,i+=324) {
      const id=vox[i]
      if(!id) continue
      const tuft = id===TUFT||id===FLOWER, water = id===WATER
      for(let f=tuft?6:0;f<(tuft?8:6);f++) {
        const a=faces[f], base=i+a[0], adj=vox[base]
        if(!tuft && (y===0&&f===3 || solid[adj] && !(id<WOOD && adj>=WOOD) || water && (adj===WATER||f!==2))) continue
        if(n+4>out.length) {
          const bigger = new Uint32Array(out.length*2)
          bigger.set(out);out=bigger
        }
        const above=heights[(base+324)%324]
        const sun = Math.max(0,15 - Math.max(0,above-y))
        const packed = (id<<21)|(f<<18)|(sun<<27)
        for(let v=0;v<4;v++) {
          const s=corners[v*2],t=corners[v*2+1]
          const dx=a[3]+a[6]*s+a[9]*t, dy=a[4]+a[7]*s+a[10]*t,dz=a[5]+a[8]*s+a[11]*t
          const du= f<2?(dz?18:-18):(dx?1:-1),dv=f===2||f===3?(dz?18:-18):(dy?324:-324)
          let occlusion = 0
          if(!tuft&&!water) {
            const b=solid[vox[base+du]]||0, c=solid[vox[base+dv]]||0
            occlusion = (b&&c)?3:b+c+(solid[vox[base+du+dv]]||0)
          }
          const vertex = packed | (x+dx) | ((z+dz)<<5) | ((y+dy)<<10) | (occlusion<<25)
          if(water) waves.push(vertex)
          else out[n++]=vertex
        }
      }
    }
  }
  const vertices=new Uint32Array(n+waves.length)
  vertices.set(out.subarray(0,n))
  vertices.set(waves,n)
  return {cx,cz,vertices,water:n,grid:t.grid(cx,cz),ms:performance.now()-started}
}
