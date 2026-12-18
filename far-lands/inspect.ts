import { Terrain } from './terrain.ts'
import { fade, SCALE } from './noise.ts'
import type { Camera } from './app.ts'

const el = (id:string)=>document.getElementById(id)!
const val = (id:string)=>Number((el(id) as HTMLInputElement).value)
const canvas = (id:string)=>(el(id) as HTMLCanvasElement).getContext('2d')!
const fmt = new Intl.NumberFormat('ru-RU',{maximumFractionDigits:6})
const format=(n:number)=>Math.abs(n)>=1e13 || (n!==0 && Math.abs(n)<.00001)
  ? n.toExponential(4).replace('.',',') : fmt.format(n)
function put(id:string,v:string,warning=false){
  const node=el(id)
  if(node.textContent!==v)node.textContent=v
  node.classList.toggle('flag',warning)
}

// Each viewport uses linear scales calculated from the actual endpoints.
// Two plots are needed outside [0, 1] because extending to 10^9 would make
// the entire unit cell smaller than a pixel.
function plot(t:number) {
  const ctx=canvas('plot'),broken=t<0||t>=1
  ctx.clearRect(0,0,620,236)
  const one=(left:number,right:number,a:number,b:number,active:boolean)=>{
    const x=(s:number)=>left+(s-a)/(b-a)*(right-left)
    const lo=fade(a), hi=fade(b)
    const y=(s:number)=>185-149*((fade(s)-lo)/(hi-lo))
    const color=active && broken ? '#ff806d':'#ffb31a'
    ctx.strokeStyle='#344153';ctx.lineWidth=2
    for(let i=0;i<5;i++){
      const q=left+(right-left)*i/4,k=36+149*i/4
      ctx.beginPath();ctx.moveTo(q,36);ctx.lineTo(q,185)
      ctx.moveTo(left,k);ctx.lineTo(right,k);ctx.stroke()
    }
    ctx.lineWidth=4;ctx.strokeStyle=color;ctx.beginPath()
    for(let i=0;i<=200;i++){const u=a+(b-a)*i/200;ctx.lineTo(x(u),y(u))}
    ctx.stroke()
    ctx.fillStyle='#ced6e3';ctx.font='23px Menlo, monospace';ctx.textAlign='left'
    ctx.fillText(broken&&active?'За ячейкой':'fade(t)',left,26)
    ctx.fillText(a===t&&active?'t':String(a),left-4,219)
    ctx.textAlign='right';ctx.fillText(b===t&&active?'t':String(b),right+4,219)
    if(active) {
      ctx.lineWidth=2;ctx.strokeStyle='#ffc9bd'
      ctx.beginPath();ctx.moveTo(x(t),y(t));ctx.lineTo(x(t),185);ctx.stroke()
      ctx.fillStyle='#ff515d';ctx.beginPath();ctx.arc(x(t),y(t),10,0,Math.PI*2);ctx.fill()
    }
  }
  one(29,broken?280:590,0,1,!broken)
  if(broken)one(329,590,Math.min(t,0),Math.max(t,1),true)
}

function probe(cam:Camera, terrain:Terrain, band:number){
  const axis=(el('axis') as HTMLSelectElement).value as 'x'|'z'
  const delta=val('delta')
  const x=Math.round(cam[axis]/4)*4+delta
  const p=terrain.probe(x,band,axis)
  const outside=p.t<0||p.t>=1
  put('bandVal',String(band))
  put('deltaVal',(delta>0?'+':'')+format(delta)+' бл.')
  put('nodeCoord',axis.toUpperCase()+' = '+format(x))
  put('scale','× '+format(SCALE/4/2**band))
  for(const key of ['offset','scaled','used','cell','t','fade'] as const){
    put(key,format(p[key]),outside && (key==='cell'||key==='t'||key==='fade'))
  }
  plot(p.t)
  const verdict=outside
    ? p.t<0 ? 'Переход ниже минимума int. При коррекции индекса после насыщения он переполнился. Остаток отрицательный.'
      : 'Номер ячейки упёрся в предел int. Точка вышла за пределы ячейки. Справа кривая до самой точки в другом масштабе.'
    : cam.fixed
      ? 'Перед добавлением сдвига отбрасываем полные периоды по 256 единиц. Остаток внутри ячейки.'
      : 'Остаток лежит в ячейке от 0 до 1. Передвинь точку за стену или смени локацию.'
  put('finding',verdict,outside)
}

function cut(cam:Camera,terrain:Terrain,band:number){
  const ctx=canvas('sliceImage'),pixels=ctx.createImageData(256,128)
  const noise=(el('slice') as HTMLSelectElement).value==='octave'
  const start=Math.floor(cam.x)-128,z=Math.floor(cam.z)
  const y=Math.max(0,Math.min(127,cam.y))
  for(let j=0;j<128;j++) for(let i=0;i<256;i++){
    const v=noise?terrain.sample(start+i,127-j,z,band):terrain.density(start+i,127-j,z)
    const k=4*(i+256*j)
    const mag=Math.min(1,Math.abs(v)/(noise?.6:40))
    pixels.data[k]=v>0?107+148*mag:14+39*mag
    pixels.data[k+1]=v>0?68+112*mag:48+94*mag
    pixels.data[k+2]=v>0?38+22*mag:86+145*mag
    pixels.data[k+3]=255
  }
  ctx.putImageData(pixels,0,0)
  ctx.strokeStyle='white';ctx.lineWidth=1.3
  ctx.beginPath();ctx.arc(128.5,127.5-y,3,0,Math.PI*2);ctx.stroke()
  put('sliceLabels',noise?'Шум, октава '+band:'Воздух / порода')
  put('sliceText','X от '+format(start)+' до '+format(start+255)+', Z = '+format(z)+
    '. Белая точка на Y = '+format(y)+'. '+(noise?'Непрерывный срез октавы, отсчёты через один блок.':'Показано поле до воды и растений.'))
}
export function inspector(){
  let terrain:Terrain,tag='',lastSlice=''
  const band=el('band') as HTMLInputElement
  const select=(noise:boolean)=>{
    el('probe').hidden=!noise;el('cut').hidden=noise
    el('noiseTab').setAttribute('aria-pressed',String(noise))
    el('fieldTab').setAttribute('aria-pressed',String(!noise))
  }
  el('noiseTab').onclick=()=>select(true)
  el('fieldTab').onclick=()=>select(false)
  return (cam:Camera)=>{
    if(el('diagnose').hidden||el('drawer').hidden)return
    const next=[cam.seed,+cam.fixed,cam.octaves].join(':')
    if(next!==tag){
      terrain=new Terrain(cam.seed,cam.fixed,cam.octaves)
      tag=next;band.min=String(16-cam.octaves);band.disabled=cam.octaves===1
    }
    if(!el('probe').hidden)return probe(cam,terrain,val('band'))
    const stamp=[tag,Math.floor(cam.x),Math.floor(cam.y),Math.floor(cam.z),val('band'),(el('slice') as HTMLSelectElement).value].join(':')
    if(stamp!==lastSlice){cut(cam,terrain,val('band'));lastSlice=stamp}
    const u=val('interp')/100
    const x=4*Math.floor(cam.x/4),y=Math.max(0,Math.min(128,cam.y)),z=cam.z
    put('uVal',format(u))
    put('low',format(terrain.density(x,y,z)))
    put('high',format(terrain.density(x+4,y,z)))
    put('result',format(terrain.density(x+u*4,y,z)))
  }
}
