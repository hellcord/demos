import { Terrain } from './terrain.ts'
import { generate } from './mesh.ts'

let key='', world:Terrain
self.onmessage = ({data:{seed,fixed,octaves,cx,cz,tag}}) => {
  if(key!==tag) {
    world=new Terrain(seed,fixed,octaves)
    key=tag
  }
  const mesh=generate(world,cx,cz)
  ;(self as unknown as Worker).postMessage({tag,...mesh},[mesh.vertices.buffer,mesh.grid.buffer])
}
