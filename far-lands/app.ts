import {start} from './ui.ts'
import {Renderer} from './renderer.ts'
import type {Mesh} from './mesh.ts'

declare const workerSource:string
const defaults={
  x:0,y:102,z:0,yaw:0,pitch:-15,roll:0,fov:72,seed:63,fixed:false,octaves:16,
  time:0,radius:8,width:1080,height:1920,
  terrain:1,texture:1,light:1,fog:1,water:1,flora:1,grid:0,dots:0
}
export type Camera=typeof defaults
export type Frame=Partial<Camera>
type Request={tag:string,seed:number,fixed:boolean,octaves:number,cx:number,cz:number,key:string,weight:number}
function config(input:Frame):Camera {
  const c={...defaults,...input}
  c.radius=Math.min(16,Math.max(3,Math.round(c.radius)))
  c.octaves=Math.min(16,Math.max(1,Math.round(c.octaves)))
  c.width=Math.max(1,Math.round(c.width));c.height=Math.max(1,Math.round(c.height))
  if(Object.values(c).some(v=>typeof v!=='boolean'&&!Number.isFinite(v))) throw Error('Неверные параметры камеры')
  return c
}

const isFilm = new URL(location.href).searchParams.has('film')
export class Film {
  private surface:Renderer
  private idle:Worker[]=[]
  private waiting:Request[]=[]
  private inFlight=new Set<string>()
  private wanted=new Set<string>()
  private busyKey=''
  private error:Error|undefined
  private notify:()=>void=()=>{}
  private previous:Camera|undefined
  private canvas:HTMLCanvasElement
  private reveal:HTMLCanvasElement|undefined
  private changedAt=0
  private completed=0
  private elapsed=0

  constructor(canvas:HTMLCanvasElement) {
    this.canvas=canvas
    this.surface=new Renderer(canvas,isFilm)
    const source=URL.createObjectURL(new Blob([workerSource],{type:'text/javascript'}))
    for(let i=0;i<Math.max(1,Math.min(isFilm?7:4,(navigator.hardwareConcurrency||4)-1));i++) {
      const w=new Worker(source)
      this.idle.push(w)
      w.onmessage=({data}:{data:Mesh & {tag:string}})=>{
        const key=data.tag+'|'+data.cx+'|'+data.cz
        this.inFlight.delete(key)
        this.completed++
        this.elapsed+=data.ms
        if(this.wanted.has(key)) this.surface.add(key,data)
        this.idle.push(w)
        this.kick()
        this.notify()
      }
      w.onerror=e=>{
        this.error=new Error(e.message||'Ошибка генератора')
        this.notify()
      }
    }
    URL.revokeObjectURL(source)
  }
  private kick(){
    while(this.idle.length&&this.waiting.length){
      const req=this.waiting.pop()!
      this.inFlight.add(req.key)
      this.idle.pop()!.postMessage(req)
    }
  }
  private prepare(c:Camera){
    if(this.error) throw this.error
    const {seed,fixed,octaves,radius}=c,tag=[seed,+fixed,octaves].join(',')
    const x=Math.floor(c.x/16),z=Math.floor(c.z/16)
    const k=tag+'@'+x+'|'+z+'|'+radius
    if(this.busyKey===k)return
    this.busyKey=k
    this.waiting=[]
    this.wanted.clear()
    const yaw=c.yaw*Math.PI/180
    for(let dx=-radius;dx<=radius;dx++)for(let dz=-radius;dz<=radius;dz++){
      const d=Math.hypot(dx,dz)
      if(d>radius+.65) continue
      const cx=x+dx,cz=z+dz,key=tag+'|'+cx+'|'+cz
      this.wanted.add(key)
      if(this.surface.chunks.has(key)||this.inFlight.has(key))continue
      const weight=d-.43*(dx*Math.sin(yaw)-dz*Math.cos(yaw))
      this.waiting.push({tag,seed,fixed,octaves,cx,cz,key,weight})
    }
    this.surface.prune(this.wanted)
    this.waiting.sort((a,b)=>b.weight-a.weight)
    this.kick()
  }
  private render(c:Camera){
    this.surface.render(c)
    return {loaded:this.surface.chunks.size,total:this.wanted.size,ms:this.elapsed/Math.max(1,this.completed)}
  }
  // Non-blocking, for interactive flight. Pending jobs stay in worker threads.
  draw(frame:Frame){
    const c=config(frame), p=this.previous
    const reset=p&&(p.seed!==c.seed || p.octaves!==c.octaves || p.fixed!==c.fixed ||
      Math.hypot(p.x-c.x,p.z-c.z)>p.radius*12)
    if(reset&&!isFilm) {
      // Keep the previous completed view while a fresh seed or location loads.
      // This overlay is never part of recorded frames or ordinary movement.
      if(!this.reveal) {
        const snapshot=this.reveal=document.createElement('canvas')
        snapshot.width=this.canvas.width
        snapshot.height=this.canvas.height
        snapshot.style.cssText='position:fixed;inset:0;width:100%;height:100%;pointer-events:none'
        snapshot.setAttribute('aria-hidden','true')
        snapshot.getContext('2d')!.drawImage(this.canvas,0,0)
        this.canvas.after(snapshot)
      }
      this.changedAt=performance.now()
    }
    this.previous=c
    this.prepare(c)
    const result=this.render(c)
    if(this.reveal&&(result.loaded===result.total||performance.now()-this.changedAt>900)) {
      const shot=this.reveal
      this.reveal=undefined
      if(matchMedia('(prefers-reduced-motion: reduce)').matches) shot.remove()
      else shot.animate([{clipPath:'inset(0 0 0 0)'},{clipPath:'inset(0 0 0 100%)'}],
        {duration:320,easing:'cubic-bezier(.36,0,.2,1)'}).onfinish=()=>shot.remove()
    }
    return result
  }
  // Serial capture. Never race this method against another frame() or draw().
  async frame(frame:Frame){
    const c=config(frame)
    this.prepare(c)
    while(this.surface.chunks.size<this.wanted.size) {
      if(this.error)throw this.error
      await new Promise<void>(resolve=>{this.notify=resolve})
    }
    return this.render(c)
  }
}

declare global { interface Window {film:Film} }
if(isFilm)document.documentElement.classList.add('film')
try {
  const film=window.film=new Film(document.querySelector<HTMLCanvasElement>('#gl')!)
  if(!isFilm) start(film)
} catch(e) {
  const error=document.createElement('pre')
  error.style.cssText='position:fixed;inset:12px;background:#120d14;color:#ffd9ac;white-space:pre-wrap;z-index:500;padding:24px;overflow:auto'
  error.textContent=String(e)
  document.body.append(error)
  throw e
}
