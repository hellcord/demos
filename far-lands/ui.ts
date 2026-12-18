import type { Camera, Film } from './app.ts'
import { inspector } from './inspect.ts'

const el=(id:string)=>document.getElementById(id)!
const input=(id:string)=>el(id) as HTMLInputElement
const clamp=(x:number,lo:number,hi:number)=>Math.max(lo,Math.min(x,hi))
const pos=(x:number,y:number,z:number,yaw:number,pitch:number,fov=68)=>({x,y,z,yaw,pitch,fov})
const views=[
  {label:'Долина',path:'M2 19h20L15 7l-4 6-4-8L2 19m3-8h5', ...pos(16,74,-5,142,-9,66)},
  {label:'Стена',path:'M2 19h4V6h6v4h3V4h6v15h-4v-5h-5v5h-2', ...pos(12550771,83,28,69,-4,70)},
  {label:'Тоннель',path:'M2 19V9l4-4h12l4 4v10M7 19v-7l3-3h4l3 3v7M2 19h20', ...pos(12550761,64.5,-41.5,90,0)},
  {label:'Угол',path:'m2 7 10-5 10 5v10l-10 5-10-5zm10 5v10M2 7l10 5 10-5M2 12l10 5 10-5', ...pos(12550838,110,12550838,135,-4,78)},
  {label:'Вдали',path:'M2 17h20M4 13a8 8 0 0 1 16 0M6 20h12M12 2v3M2 7l2 1m16 0 2-1', ...pos(30000000,86,0,92,-8,76)}
]
type Place=typeof views[number]
const names:Record<string,string>={jump:'Координаты мира',diagnose:'Внутри генератора',layers:'Слои и полёт',help:'Как работает демка'}
const coord=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:0})
const controls=['KeyW','KeyS','KeyA','KeyD','KeyQ','KeyE','ShiftLeft','ShiftRight','ArrowLeft','ArrowUp','ArrowDown','ArrowRight']
const limit=2_000_000_000
export function start(film:Film){
  const gl=el('gl'),root=document.documentElement
  const touch=matchMedia('(pointer:coarse)').matches
  let speed=16,clock=0,previous=0,refresh=-1
  const camera:Camera={
    ...pos(12550771,83,28,69,-4,70),roll:0,seed:63,fixed:false,octaves:16,
    radius:touch?6:8,width:1,height:1,time:0,
    terrain:1,texture:1,light:1,water:1,flora:1,fog:1,grid:0,dots:0
  }
  const inspect=inspector()
  const keys=new Set<string>(),drag={x:0,y:0,id:-1,distance:0}
  const stick={x:0,z:0,id:-1}
  let notice=0
  function report(message:string){
    el('notice').textContent=message
    el('notice').hidden=false
    clearTimeout(notice)
    notice=window.setTimeout(()=>el('notice').hidden=true,1300)
  }
  const tools=Array.from(document.querySelectorAll<HTMLButtonElement>('[data-open]'))
  const drawer=el('drawer')
  let panel=''
  function toggle(target=''){
    const id=panel===target?'':target
    panel=id
    drawer.hidden=!id
    drawer.classList.toggle('left',id==='jump')
    tools.forEach(b=>{
      const active=b.dataset.open===id
      b.setAttribute('aria-expanded',String(active))
      b.setAttribute('aria-controls','drawer')
      el(b.dataset.open!).hidden=!active
    })
    el('heading').textContent=names[id]||''
    drawer.scrollTop=0
    if(id==='jump'){
      for(const field of ['x','y','z','seed'] as const)input(field).value=String(camera[field])
    }
    refresh=-1
  }
  tools.forEach(b=>b.onclick=()=>toggle(b.dataset.open))
  el('close').onclick=()=>toggle()
  const clean=()=>{
    toggle()
    root.classList.toggle('clean')
  }
  el('hide').onclick=clean
  function setMode(){
    camera.fixed=!camera.fixed
    el('bug').setAttribute('aria-pressed',String(!camera.fixed))
    el('bug').title=camera.fixed?'Сейчас алгоритм исправлен. Вернуть баг (F)':'Исправить баг (F)'
    report(camera.fixed?'Координаты свёрнуты по периоду':'Включено старое приведение к int')
    refresh=-1
  }
  el('bug').onclick=setMode
  function highlight(choice?:Place){
    Array.from(el('places').children).forEach((b,index)=>b.setAttribute('aria-pressed',String(views[index]===choice)))
    input('delta').value=camera.x<0?'-64':'64'
  }
  function visit(place:Place){
    const {x,y,z,yaw,pitch,fov}=place
    Object.assign(camera,{x,y,z,yaw,pitch,fov})
    highlight(place)
    if(panel!=='diagnose')toggle()
    refresh=-1
  }
  views.forEach((place,i)=>{
    const b=document.createElement('button')
    b.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+place.path+'"/></svg>'+place.label
    b.title='Перелететь к месту «'+place.label+'» ('+(i+1)+')'
    b.onclick=()=>visit(place)
    el('places').append(b)
  })
  el('teleport').onsubmit=e=>{
    e.preventDefault()
    for(const field of ['x','y','z','seed'] as const)camera[field]=Number(input(field).value)
    highlight();toggle()
  }
  el('seedRoll').onclick=()=>{input('seed').value=String(crypto.getRandomValues(new Int32Array(1))[0])}
  const layers={terrain:'Рельеф',texture:'Текстуры',light:'Свет',fog:'Туман',water:'Вода',flora:'Растения',grid:'Чанки',dots:'Плотность'}
  const targets={...camera}
  const ids=Object.keys(layers) as (keyof typeof layers)[]
  for(const key of ids){
    const label=document.createElement('label')
    const box=document.createElement('input')
    box.type='checkbox';box.checked=Boolean(camera[key]);box.id=key
    box.onchange=()=>targets[key]=Number(box.checked)
    label.append(box,layers[key]);el('switches').append(label)
  }
  function settings(){
    camera.octaves=Number(input('octaves').value)
    camera.radius=Number(input('radius').value)
    speed=Number(input('speed').value)
    el('ocVal').textContent=camera.octaves+' / 16'
    el('spVal').textContent=el('velocity').textContent=speed+' бл/с'
    el('raVal').textContent=camera.radius+' × 16 бл.'
    refresh=-1
  }
  input('radius').value=String(camera.radius)
  for(const key of ['speed','radius','octaves'])input(key).oninput=settings
  el('diagnose').addEventListener('input',()=>refresh=-1)
  el('diagnose').addEventListener('click',()=>refresh=-1)
  addEventListener('keydown',e=>{
    if(e.ctrlKey||e.metaKey||e.altKey)return
    if(e.code==='Escape'){
      toggle()
      root.classList.remove('clean')
      return
    }
    if(e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement)return
    if(controls.includes(e.code)){
      e.preventDefault();keys.add(e.code);return
    }
    if(e.repeat)return
    if(e.code==='KeyF')setMode()
    if(e.code==='KeyI')toggle('diagnose')
    if(e.code==='KeyH')clean()
    if(/^Digit[1-5]$/.test(e.code))visit(views[Number(e.code.at(-1))-1])
  })
  addEventListener('keyup',e=>keys.delete(e.code))
  addEventListener('blur',()=>{keys.clear();drag.id=-1;resetStick()})
  gl.addEventListener('pointerdown',e=>{
    if(drag.id!==-1||e.button!==0)return
    gl.setPointerCapture(e.pointerId)
    Object.assign(drag,{x:e.clientX,y:e.clientY,id:e.pointerId,distance:0})
    if(document.activeElement instanceof HTMLElement)document.activeElement.blur()
  })
  gl.addEventListener('pointermove',e=>{
    if(e.pointerId!==drag.id)return
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y
    Object.assign(drag,{x:e.clientX,y:e.clientY,distance:drag.distance+Math.abs(dx)+Math.abs(dy)})
    const ratio=touch?.22:.16
    camera.yaw-=dx*ratio
    camera.pitch=clamp(camera.pitch+dy*ratio,-89,89)
  })
  gl.addEventListener('lostpointercapture',e=>{
    if(e.pointerId!==drag.id)return
    if(drag.distance<5){toggle();root.classList.remove('clean')}
    drag.id=-1
  })
  gl.addEventListener('wheel',e=>{
    e.preventDefault()
    if(!e.deltaY)return
    input('speed').value=String(speed-Math.sign(e.deltaY)*(speed<10?1:3))
    settings();report(speed+' бл/с')
  },{passive:false})
  function resetStick(){
    Object.assign(stick,{x:0,z:0,id:-1})
    el('knob').style.transform=''
  }
  function moveStick(e:PointerEvent){
    if(e.pointerId!==stick.id)return
    const box=el('stick').getBoundingClientRect()
    const dx=e.clientX-box.left-box.width/2,dz=e.clientY-box.top-box.height/2
    const norm=Math.max(32,Math.hypot(dx,dz))
    stick.x=dx/norm
    stick.z=dz/norm
    el('knob').style.transform='translate('+stick.x*28+'px,'+stick.z*28+'px)'
  }
  el('stick').onpointerdown=e=>{
    if(stick.id!==-1)return
    stick.id=e.pointerId
    el('stick').setPointerCapture(e.pointerId)
    moveStick(e)
  }
  el('stick').onpointermove=moveStick
  el('stick').onlostpointercapture=resetStick
  for(const [id,key] of [['up','KeyE'],['down','KeyQ']]){
    el(id).onpointerdown=e=>{el(id).setPointerCapture(e.pointerId);keys.add(key)}
    el(id).onlostpointercapture=()=>keys.delete(key)
  }
  const on=(key:string)=>Number(keys.has(key))
  const motion=matchMedia('(prefers-reduced-motion: reduce)')
  function fly(dt:number){
    const v=speed*dt*((on('ShiftLeft')||on('ShiftRight'))?3:1)
    camera.yaw=(camera.yaw+70*dt*(on('ArrowRight')-on('ArrowLeft')))%360
    camera.pitch=clamp(camera.pitch+70*dt*(on('ArrowUp')-on('ArrowDown')),-89,89)
    const a=on('KeyW')-on('KeyS')-stick.z,b=on('KeyD')-on('KeyA')+stick.x,h=on('KeyE')-on('KeyQ')
    const yaw=camera.yaw*Math.PI/180,pitch=camera.pitch*Math.PI/180
    const forward=a*Math.cos(pitch),dy=h+a*Math.sin(pitch)
    const d=v/Math.max(1,Math.hypot(forward,b,dy))
    camera.x=clamp(camera.x+(forward*Math.sin(yaw)+b*Math.cos(yaw))*d,-limit,limit)
    camera.y=clamp(camera.y+dy*d,-20,350)
    camera.z=clamp(camera.z+(-forward*Math.cos(yaw)+b*Math.sin(yaw))*d,-limit,limit)
    const step=motion.matches?1:dt*2
    for(const key of ids)camera[key]+=clamp(targets[key]-camera[key],-step,step)
  }
  function resize(){
    const scale=Math.min(devicePixelRatio,touch?1.6:1.75,Math.sqrt((touch?1.2e6:3.5e6)/(innerWidth*innerHeight)))
    camera.width=Math.round(innerWidth*scale);camera.height=Math.round(innerHeight*scale)
  }
  addEventListener('resize',resize)
  gl.addEventListener('webglcontextlost',event=>event.preventDefault())
  gl.addEventListener('webglcontextrestored',()=>location.reload())
  function draw(ms:number){
    const dt=previous?Math.min(.08,(ms-previous)/1000):0
    previous=ms;clock+=dt;camera.time=clock;fly(dt)
    try{
      const data=film.draw(camera)
      if(!root.classList.contains('clean')&&(ms-refresh>100||refresh<0)){
        refresh=ms
        el('progress').style.width=data.loaded===data.total?'0px':(100*data.loaded/data.total)+'%'
        for(const letter of ['x','y','z'] as const)el('c'+letter).textContent=coord.format(Math.floor(camera[letter]))
        if(panel==='layers')el('perf').textContent='Чанки '+data.loaded+' / '+data.total+' · '+data.ms.toFixed(1)+' мс на чанк'
        if(panel==='diagnose')inspect(camera)
      }
    }catch(error){
      root.classList.remove('clean')
      el('notice').hidden=false;clearTimeout(notice)
      el('notice').textContent=String(error)
      throw error
    }
    requestAnimationFrame(draw)
  }
  resize();settings();visit(views[1]);requestAnimationFrame(draw)
}
