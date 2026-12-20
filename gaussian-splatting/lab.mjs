// Orthographic view of a 3D normal distribution. The same geometry drives the film and the live lab.
const TAU=2*Math.PI,C=Math.cos,S=Math.sin;
export function sample({radius=1.6,angle=-.55,x=0,alpha=.88,hue=0,yaw=0,baseRGB=[249,114,47],directional=1}={}){
 const a=C(angle),b=S(angle),u=C(yaw),v=S(yaw);
 const axis=[[a*u,b,-a*v],[-b*u,a,b*v],[v,0,u]];
 const radii=[radius*83,78,56],mu=[x*u,0,-x*v];
 const basis=axis.map((dir,i)=>dir.map(d=>radii[i]*d));
 const iso=(p,q,r)=>mu.map((m,i)=>m+(p*basis[0][i]+q*basis[1][i]+r*basis[2][i]));
 let xx=0,xy=0,yy=0;for(const [x,y] of basis){xx+=x*x;xy+=x*y;yy+=y*y}
 const t=.5*Math.atan2(2*xy,xx-yy),avg=.5*(xx+yy),delta=Math.hypot((xx-yy)*.5,xy);
 // Constant plus linear real spherical harmonic in the horizontal direction.
 const rgb=baseRGB.map((k,i)=>Math.round(Math.max(0,Math.min(255,
  k+([84,211,255][i]-k)*hue+directional*[143,-45,-84][i]*S(yaw)))));
 return {iso,mu,t,rx:Math.sqrt(avg+delta),ry:Math.sqrt(avg-delta),rgb,alpha}
}
export function haze(c,x,y,rx,ry,angle,rgb,opacity=1){
 c.save();c.translate(x,y);c.rotate(angle);c.scale(rx,ry);
 const g=c.createRadialGradient(0,0,0,0,0,3);
 for(let i=0;i<=24;i++)g.addColorStop(i/24,'rgba('+rgb.join(',')+','+opacity*Math.exp(-.5*(i/8)**2)+')');
 c.fillStyle=g;c.fillRect(-3,-3,6,6);c.restore();
}
export function lab(c,params,{wire=1,axes=1}={}){
 const {iso,mu,t,rx,ry,rgb,alpha}=sample(params),col=rgb.join(',');
 const draw=(pts,color,width=2)=>{c.beginPath();for(let i=0;i<pts.length;i++)c[i?'lineTo':'moveTo'](...pts[i].slice(0,2));c.strokeStyle=color;c.lineWidth=width;c.stroke()};
 c.save();
 c.save();c.globalAlpha*=wire;
 for(let i=-6;i<=6;i++){
  draw([[-535,65+32*i],[535,65+32*i]],'#476c802a');
  draw([[i*44,-115],[i*150,257]],'#476c802a')
 }
 c.restore();
 haze(c,mu[0],0,rx,ry,t,rgb,alpha);
 c.save();c.globalAlpha*=wire;
 for(let mode=0;mode<2;mode++)for(let j=0;j<(mode?12:9);j++){
   const h=mode?j*TAU/12:(j-4)*Math.PI/10;
   let last;
   for(let i=0;i<=64;i++){
    const a=mode?Math.PI*i/64-Math.PI/2:TAU*i/64;
    let p=mode?iso(1.87*C(a)*C(h),1.87*S(a),1.87*C(a)*S(h)):iso(1.87*C(h)*C(a),1.87*S(h),1.87*C(h)*S(a));
    if(last)draw([last,p],p[2]<mu[2]?'rgba('+col+',.92)':'rgba('+col+',.27)',p[2]<mu[2]?2.6:1.6);last=p;
   }
 }
 c.restore();c.globalAlpha*=axes;
 for(let j=0;j<3;j++){
  const p=iso(...[0,1,2].map(n=>n===j?2.16:0));
  const color=['#f8ffed','#a8f4e3','#ffeea4'][j];
  draw([mu,p],color,3);c.beginPath();c.arc(p[0],p[1],7,0,TAU);c.fillStyle=color;c.fill()
 }
 c.globalAlpha*=wire;
 c.beginPath();c.arc(mu[0],0,9,0,TAU);c.fillStyle='#fff';c.fill();c.restore();
}
