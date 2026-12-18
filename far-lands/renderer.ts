import {materials} from './materials.ts'
import type {Mesh} from './mesh.ts'
import type {Camera} from './app.ts'
import * as S from './shaders.ts'

type GL=WebGL2RenderingContext
type Chunk={
  x:number,z:number,vao:WebGLVertexArrayObject,vbo:WebGLBuffer,solid:number,
  water:number,dots:WebGLBuffer,points:WebGLVertexArrayObject
}
const radians=Math.PI/180
function program(gl:GL,vert:string,frag:string){
  const prog=gl.createProgram()!
  for(const [kind,src] of [[gl.VERTEX_SHADER,vert],[gl.FRAGMENT_SHADER,frag]] as const) {
    const shader=gl.createShader(kind)!
    gl.shaderSource(shader,src)
    gl.compileShader(shader)
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader)||'GLSL')
    gl.attachShader(prog,shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(prog)
  if(!gl.getProgramParameter(prog,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(prog)||'Link')
  const locations:Record<string,WebGLUniformLocation|null>={}
  for(const name of ['cam','lens','offset','anchor','sunOffset','clock','span','radius','stage','effects','dots','randomField','atlas','shadowMap','mirror','reflection']) {
    locations[name]=gl.getUniformLocation(prog,name)
  }
  gl.useProgram(prog)
  gl.uniform1i(locations.atlas,0)
  gl.uniform1i(locations.randomField,1)
  gl.uniform1i(locations.shadowMap,2)
  gl.uniform1i(locations.reflection,3)
  return {prog,loc:locations}
}

function basis(c:Camera) {
  const pitch=c.pitch*radians,yaw=c.yaw*radians,roll=c.roll*radians
  const p=Math.cos(pitch),s=Math.sin(pitch),y=Math.cos(yaw),x=Math.sin(yaw)
  const a=Math.cos(roll),b=Math.sin(roll)
  return [
    y*a-x*s*b, p*b, x*a+y*s*b,
    -x*s*a-y*b,p*a,y*s*a-x*b,
    x*p,s,-y*p
  ]
}

export class Renderer {
  private gl:GL
  private sky:ReturnType<typeof program>
  private blocks:ReturnType<typeof program>
  private depth:ReturnType<typeof program>
  private grid:ReturnType<typeof program>
  private dots:ReturnType<typeof program>
  private gridArray:WebGLVertexArrayObject
  private gridCount=0
  private indices:WebGLBuffer
  private shadow:WebGLFramebuffer
  private pool:WebGLFramebuffer
  private reflected:WebGLTexture
  private depthPool:WebGLRenderbuffer
  private poolSize=''
  private shadowSize:number
  private shadowKey=''
  private canvas:HTMLCanvasElement
  chunks=new Map<string,Chunk>()
  constructor(canvas:HTMLCanvasElement,film:boolean){
    const gl=canvas.getContext('webgl2',{alpha:false,antialias:true,preserveDrawingBuffer:true,powerPreference:'high-performance'})
    if(!gl) throw Error('Для этой сцены нужен WebGL 2. Проверьте аппаратное ускорение браузера.')
    this.canvas=canvas
    this.gl=gl
    this.sky=program(gl,S.backdropVert,S.backdropFrag)
    this.blocks=program(gl,S.terrainVert,S.terrainFrag)
    this.depth=program(gl,S.depthVert,S.depthFrag)
    this.grid=program(gl,S.gridVert,S.gridFrag)
    this.dots=program(gl,S.dotsVert,S.dotsFrag)
    this.indices=gl.createBuffer()!
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,this.indices)
    const idx=new Uint32Array(196608*6)
    for(let i=0,j=0;i<idx.length;i+=6,j+=4) {
      idx[i]=j;idx[i+1]=j+1;idx[i+2]=j+2
      idx[i+3]=j+2;idx[i+4]=j+3;idx[i+5]=j
    }
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,idx,gl.STATIC_DRAW)
    const lines:number[]=[]
    for(let y=0;y<=128;y+=16)lines.push(0,y,0,16,y,0,0,y,0,0,y,16)
    lines.push(0,0,0,0,128,0)
    this.gridCount=lines.length/3
    this.gridArray=gl.createVertexArray()!
    gl.bindVertexArray(this.gridArray)
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(lines),gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0,3,gl.FLOAT,false,0,0)
    gl.bindVertexArray(null)
    materials(gl)
    const size=this.shadowSize=film?2048:1536
    gl.activeTexture(gl.TEXTURE2)
    const tex=gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D,tex)
    gl.texImage2D(gl.TEXTURE_2D,0,gl.DEPTH_COMPONENT24,size,size,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
    this.shadow=gl.createFramebuffer()!
    gl.bindFramebuffer(gl.FRAMEBUFFER,this.shadow)
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,tex,0)
    gl.drawBuffers([gl.NONE]);gl.readBuffer(gl.NONE)
    if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE) throw Error('Нет буфера теней')
    gl.bindFramebuffer(gl.FRAMEBUFFER,null)
    this.pool=gl.createFramebuffer()!
    this.reflected=gl.createTexture()!
    this.depthPool=gl.createRenderbuffer()!
    gl.activeTexture(gl.TEXTURE3)
    gl.bindTexture(gl.TEXTURE_2D,this.reflected)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
    gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA)
  }
  add(key:string,m:Mesh){
    const gl=this.gl,vao=gl.createVertexArray()!,vbo=gl.createBuffer()!
    gl.bindVertexArray(vao)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,this.indices)
    gl.bindBuffer(gl.ARRAY_BUFFER,vbo)
    gl.bufferData(gl.ARRAY_BUFFER,m.vertices,gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribIPointer(0,1,gl.UNSIGNED_INT,4,0)
    const dots=gl.createBuffer()!,points=gl.createVertexArray()!
    gl.bindVertexArray(points)
    gl.bindBuffer(gl.ARRAY_BUFFER,dots)
    gl.bufferData(gl.ARRAY_BUFFER,m.grid,gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0,1,gl.FLOAT,false,0,0)
    gl.bindVertexArray(null)
    this.chunks.set(key,{x:m.cx*16,z:m.cz*16,vao,vbo,solid:m.water*1.5,water:(m.vertices.length-m.water)*1.5,dots,points})
    this.shadowKey=''
  }
  prune(wanted:Set<string>){
    const gl=this.gl
    for(const [key,c] of this.chunks){
      if(wanted.has(key))continue
      gl.deleteVertexArray(c.vao)
      gl.deleteVertexArray(c.points)
      gl.deleteBuffer(c.vbo)
      gl.deleteBuffer(c.dots)
      this.chunks.delete(key)
      this.shadowKey=''
    }
  }
  render(c:Camera){
    const gl=this.gl
    if(gl.isContextLost())throw Error('Потерян контекст WebGL')
    if(this.canvas.width!==c.width)this.canvas.width=c.width
    if(this.canvas.height!==c.height)this.canvas.height=c.height
    const cam=basis(c)
    const sy=1/Math.tan(c.fov*radians*.5),sx=sy*c.height/c.width
    // Keep absolute coordinates in JS doubles. GPU positions are local; pattern
    // coordinates repeat at a common multiple of the texture wavelengths.
    const ax=Math.round(c.x/16)*16,az=Math.round(c.z/16)*16
    const span=Math.min(142,c.radius*11.5+16)
    // A translated light-space tile stays on the same texel grid. A chunk
    // change should not shift the shadow on a stationary blade of grass.
    const tx=-.4/Math.hypot(.69,.4),tz=.69/Math.hypot(.69,.4)
    const vx=.75*tz/Math.hypot(.69,.75,.4),vz=-.75*tx/Math.hypot(.69,.75,.4)
    const vy=Math.hypot(.69,.4)/Math.hypot(.69,.75,.4)
    const spacing=2*span/this.shadowSize
    const snap=(n:number)=>n-Math.round(n/spacing)*spacing
    const du=snap(ax*tx+az*tz),dv=snap(ax*vx+66*vy+az*vz)
    const set=(p:ReturnType<typeof program>)=>{
      gl.useProgram(p.prog)
      const u=p.loc
      gl.uniformMatrix3fv(u.cam,false,cam)
      gl.uniform2f(u.lens,sx,sy)
      gl.uniform3f(u.anchor,c.x-Math.round(c.x/16384)*16384,c.y,c.z-Math.round(c.z/16384)*16384)
      gl.uniform3f(u.sunOffset,c.x-ax+tx*du+vx*dv,c.y-66+vy*dv,c.z-az+tz*du+vz*dv)
      gl.uniform1f(u.span,span)
      gl.uniform1f(u.radius,c.radius*16)
      gl.uniform1f(u.clock,c.time)
      gl.uniform4f(u.stage,c.terrain,c.texture,c.light,c.height/960)
      gl.uniform1i(u.mirror,0)
      gl.uniform4f(u.effects,c.fog,c.water,c.flora,c.grid)
      gl.uniform1f(u.dots,c.dots)
      return u.offset
    }
    const planes=[[0,sx],[0,-sx],[3,sy],[3,-sy]].map(([i,k])=>{
      const a=cam[6]+cam[i]*k,b=cam[7]+cam[i+1]*k,d=cam[8]+cam[i+2]*k
      return [a,d,b*(64-c.y)+8*(Math.abs(a)+Math.abs(d))+65*Math.abs(b),b]
    })
    const all=[...this.chunks.values()].sort((a,b)=>(a.x-b.x)||(a.z-b.z))
    const visible=all.filter(chunk=>planes.every(([a,d,e])=>a*(chunk.x+8-c.x)+d*(chunk.z+8-c.z)+e>0))
    const offset=(u:WebGLUniformLocation|null,m:Chunk)=>gl.uniform3f(u,m.x-c.x,-c.y,m.z-c.z)
    const growing=c.terrain<1||(c.flora>0&&c.flora<1)
    const key=[ax,az,c.flora,c.terrain,span,growing?c.x:0,growing?c.z:0].join('/')
    gl.enable(gl.DEPTH_TEST)
    gl.enable(gl.CULL_FACE)
    gl.disable(gl.BLEND)
    gl.depthMask(true)
    if(c.terrain>0&&this.shadowKey!==key){
      gl.bindFramebuffer(gl.FRAMEBUFFER,this.shadow)
      gl.viewport(0,0,this.shadowSize,this.shadowSize)
      gl.clear(gl.DEPTH_BUFFER_BIT)
      const u=set(this.depth)
      for(const m of all){
        offset(u,m)
        gl.bindVertexArray(m.vao)
        gl.drawElements(gl.TRIANGLES,m.solid,gl.UNSIGNED_INT,0)
      }
      this.shadowKey=key
    }
    if(c.terrain>0&&c.water>0&&visible.some(v=>v.water)){
      // Reflect the sky analytically and the actual cliffs in a lower-resolution
      // planar pass. Samples remain camera-relative even at extreme distances.
      const w=Math.ceil(c.width*.46),h=Math.ceil(c.height*.46)
      gl.activeTexture(gl.TEXTURE3)
      gl.bindFramebuffer(gl.FRAMEBUFFER,this.pool)
      if(this.poolSize!==w+'/'+h) {
        this.poolSize=w+'/'+h
        gl.bindTexture(gl.TEXTURE_2D,this.reflected)
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
        gl.bindRenderbuffer(gl.RENDERBUFFER,this.depthPool)
        gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,w,h)
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,this.depthPool)
        gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,this.reflected,0)
      }
      gl.bindTexture(gl.TEXTURE_2D,null)
      gl.viewport(0,0,w,h)
      gl.clearColor(0,0,0,0)
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)
      gl.cullFace(gl.FRONT)
      const u=set(this.blocks)
      gl.uniform1i(this.blocks.loc.mirror,1)
      if(c.y>57.92&&c.terrain>.77) for(const m of all) {
        if(!planes.every(([a,d,e,b])=>a*(m.x+8-c.x)+d*(m.z+8-c.z)+e-b*12.16>0))continue
        offset(u,m)
        gl.bindVertexArray(m.vao)
        gl.drawElements(gl.TRIANGLES,m.solid,gl.UNSIGNED_INT,0)
      }
      gl.cullFace(gl.BACK)
      gl.bindTexture(gl.TEXTURE_2D,this.reflected)
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,null)
    gl.viewport(0,0,c.width,c.height)
    gl.clear(gl.DEPTH_BUFFER_BIT)
    gl.disable(gl.DEPTH_TEST)
    set(this.sky)
    gl.bindVertexArray(null)
    gl.drawArrays(gl.TRIANGLES,0,3)
    gl.enable(gl.DEPTH_TEST)
    if(c.terrain>0){
      const u=set(this.blocks)
      for(const m of visible){
        offset(u,m)
        gl.bindVertexArray(m.vao)
        gl.drawElements(gl.TRIANGLES,m.solid,gl.UNSIGNED_INT,0)
      }
      if(c.water>0){
        gl.enable(gl.BLEND)
        gl.disable(gl.CULL_FACE)
        for(const m of visible)if(m.water){
          offset(u,m)
          gl.bindVertexArray(m.vao)
          gl.drawElements(gl.TRIANGLES,m.water,gl.UNSIGNED_INT,m.solid*4)
        }
      }
    }
    if(c.grid||c.dots){
      gl.enable(gl.BLEND)
      gl.depthMask(false)
      if(c.grid){
        const u=set(this.grid)
        gl.bindVertexArray(this.gridArray)
        for(const m of visible){
          offset(u,m)
          gl.drawArrays(gl.LINES,0,this.gridCount)
        }
      }
      if(c.dots){
        const u=set(this.dots)
        for(const m of visible){
          offset(u,m)
          gl.bindVertexArray(m.points)
          gl.drawArrays(gl.POINTS,0,256)
        }
      }
      gl.depthMask(true)
    }
    gl.bindVertexArray(null)
  }
}
