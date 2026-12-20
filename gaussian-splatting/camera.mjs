// Up is -Y for the London scan and the cat, +Y for the room.
// The yaw basis agrees with right = cross(forward, up) in the WebGL renderer.
const presets = {
  london: {eye:[2.82,-2.36,-32.8], up:-1, radius:1.35, yaw:-.047, pitch:0,
           tilt:[-.39,1.20], speed:3.4, origin:[2.36,-2.36,-27,5.63]},
  kyoto:  {eye:[-.47,1.4,-.43], up:1, radius:1.05, yaw:-.178, pitch:.062,
           tilt:[-.21,.87], speed:1.35, origin:[.1,1.2,-3.6,3.54]},
  kitty:  {pivot:[0,-.116,0], up:-1, radius:3.52, yaw:-.88, pitch:.542,
           tilt:[.207,1.50], origin:[.85,-.06,-.22,1.94]}
};
const bound=(x,low,high)=>Math.min(high,Math.max(low,x));
const along=(point,dir,d)=>point.map((x,i)=>x+d*dir[i]);

// The alley narrows after the intersection. Linear cross sections let the
// camera slide along the storefronts rather than jump back at a boundary.
const corridor=[
  [-34.4,1.98,5.6],[-33.15,1.97,5.82],[-32,-.4,6],[-30.15,-.66,6.12],
  [-28.46,1.05,5.92],[-27,2.13,5.58],[-25.55,2.16,4.68],[-24.82,2.13,3.73],
  [-24,2.1,3.68],[-21.45,2,3.6],[-19.8,1.98,3.18],[-16,1.85,3.21],
  [-12.9,1.79,3.27],[-9.65,1.64,3.17],[-6.3,1.62,3.26],[-2.8,1.68,3.21],
  [-.35,2.1,3.17],[2.25,2.1,3.13],[4.3,1.58,3.13],[8.18,1.24,3.12]
];
function navigable(scene,[x,y,z]){
  if(scene==='kyoto'){
    // Room coordinates projected onto its long wall and window axes.
    const a=bound(.932*x+.362*z,-2.32,1.75);
    const b=bound(-.362*x+.932*z,-3.26,.12);
    const k=.932**2+.362**2;
    return [(.932*a-.362*b)/k,bound(y,1.11,2.14),(.362*a+.932*b)/k];
  }
  z=bound(z,corridor[0][0],corridor.at(-1)[0]);
  let i=1;
  while(z>corridor[i][0])i++;
  const [z0,l,r]=corridor[i-1],[z1,left,right]=corridor[i],t=(z-z0)/(z1-z0);
  x=bound(x,l+(left-l)*t,r+(right-r)*t);
  // Leave clearance around the two street lamps in the middle of the route.
  for(const [cx,cz] of [[2.945,-24.405],[2.772,-13.777]]){
    const dx=x-cx,dz=z-cz,d=Math.hypot(dx,dz);
    if(d<.38){x=cx+(dx||-.001)*.38/(d||.001);z=cz+dz*.38/(d||.001)}
  }
  return [x,bound(y,-3.66,-1.84),z];
}

export function camera(scene){
  const cfg=presets[scene];
  if(!cfg)return null;
  const up=[0,cfg.up,0];
  let tilt=cfg.tilt;
  let yaw=cfg.yaw,pitch=cfg.pitch,radius=cfg.radius,walking=false;
  function heading(){return [-cfg.up*Math.sin(yaw),0,-cfg.up*Math.cos(yaw)]}
  function forward(){
    const [x,,z]=heading();
    return [x*Math.cos(pitch),-cfg.up*Math.sin(pitch),z*Math.cos(pitch)];
  }
  let pivot=cfg.pivot||along(cfg.eye,forward(),radius),position=null;
  function pose(){
    const f=forward(),eye=walking?position:along(pivot,f,-radius);
    return {eye,target:walking?along(eye,f,1):pivot,up,origin:cfg.origin};
  }
  function walk(on){
    if(!cfg.speed||on===walking)return;
    const {eye}=pose();
    if(on)position=eye;
    else{
      // Keep the frame on a mode change. Pick a smaller circle in tight spaces.
      const f=forward();
      const low=Math.min(pitch,cfg.tilt[0]),high=Math.max(pitch,cfg.tilt[1]);
      tilt=[low,high];
      radius=cfg.radius;
      for(;;){
        pivot=along(eye,f,radius);
        if(radius<.09)break;
        let inside=true;
        for(let i=0;i<16;i++){
          const a=i*Math.PI/8,p=along(pivot,[Math.sin(a),0,Math.cos(a)],radius);
          const q=navigable(scene,p);
          if(Math.hypot(q[0]-p[0],q[2]-p[2])>.015){inside=false;break}
        }
        if(inside)break;
        radius*=.72;
      }
    }
    walking=on;
  }
  function rotate(dx,dy){
    // Increasing world yaw turns toward screen right only for Y-down scans.
    // Use the same signed screen-space turn for orbit, walking and autoplay.
    yaw-=cfg.up*dx;
    pitch=walking?bound(pitch+dy,-1.47,1.47):bound(pitch+dy,...tilt);
  }
  function move(side,ahead,lift,dt,fast=false){
    if(!cfg.speed||!(side||ahead||lift))return false;
    walk(true);
    const step=cfg.speed*(fast?1.85:1)*dt/Math.max(1,Math.hypot(side,ahead,lift));
    const right=[Math.cos(yaw),0,-Math.sin(yaw)],h=heading();
    position=navigable(scene,position.map((v,i)=>v+step*(h[i]*ahead+right[i]*side+up[i]*lift*.58)));
    return true;
  }
  return {pose,rotate,move,walk,get walking(){return walking},canWalk:!!cfg.speed};
}
