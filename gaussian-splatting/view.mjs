// Two triangles per anisotropic projected Gaussian. Coordinates are in camera space, Y down.
const vs=`#version 300 es
precision highp float;
precision highp int;
uniform highp usampler2D data;
uniform vec3 eye;
uniform mat3 cam;
uniform vec2 size;
uniform float f,shrink,wave;
uniform vec4 origin;
in uint idx;
vec4 bytesToVec(uint w){return vec4(uvec4(w,w>>8u,w>>16u,w>>24u)&255u)/255.;}
out vec2 uv;
flat out vec4 color;
void main(){
  ivec2 at=ivec2(int(idx & 1023u)*2,int(idx>>10u));
  uvec4 a=texelFetch(data,at,0),b=texelFetch(data,at+ivec2(1,0),0);
  vec3 world=uintBitsToFloat(a.xyz);
  vec3 p=cam*(world-eye);
  gl_Position=vec4(2.,2.,0.,1.);
  if(p.z<.04)return;
  vec3 s=uintBitsToFloat(uvec3(a.w,b.xy));
  vec2 pos=f*p.xy/p.z;
  if(any(greaterThan(abs(pos),size*.5+4.5*f*max(max(s.x,s.y),s.z)/p.z+6.)))return;
  vec4 q=normalize(bytesToVec(b.w)*255.-128.);
  float w=q.x,x=q.y,y=q.z,z=q.w;
  mat3 R=mat3(1.-2.*(y*y+z*z),2.*(x*y+w*z),2.*(x*z-w*y),
              2.*(x*y-w*z),1.-2.*(x*x+z*z),2.*(y*z+w*x),
              2.*(x*z+w*y),2.*(y*z-w*x),1.-2.*(x*x+y*y));
  // Bound the Jacobian for grazing splats near the eye. Their centers stay
  // on the true projection, but off-screen ellipses cannot cover the view.
  vec2 slope=clamp(pos,-.65*size,.65*size)/f;
  vec3 jx=vec3(1.,0.,-slope.x)*cam*R*s*f/p.z;
  vec3 jy=vec3(0.,1.,-slope.y)*cam*R*s*f/p.z;
  float A=dot(jx,jx)+.3,B=dot(jx,jy),C=dot(jy,jy)+.3;
  float avg=(A+C)*.5,h=length(vec2(A-avg,B));
  vec2 dir=abs(B)<1e-7?(A>=C?vec2(1,0):vec2(0,1)):normalize(vec2(B,avg+h-A));
  vec2 sigma=mix(sqrt(max(vec2(.26),vec2(avg+h,avg-h))),vec2(.65),shrink);
  sigma=min(sigma,vec2(.34*max(size.x,size.y)));
  uv=vec2((gl_VertexID&1)==0?-3.:3.,(gl_VertexID&2)==0?-3.:3.);
  color=bytesToVec(b.z);
  color.a=mix(color.a,.94,shrink);
  if(wave<1.){
    float age=wave*1.22-.045-min(1.,log2(1.+length(world-origin.xyz))/origin.w);
    uint seed=idx*747796405u+2891336453u;
    uint hsh=((seed>>((seed>>28u)+4u))^seed)*277803737u;
    float pick=float((hsh^(hsh>>22u))&65535u)/65536.;
    float swell=smoothstep(-.24,.015,age);
    float settle=smoothstep(-.018,.16,age);
    float count=.009+.04*swell;
    if(pick<count){
      float a=float((hsh>>19u)&255u)/255.;
      vec2 mark=vec2(4.+14.*a,1.8+2.*a)*min(size.x,size.y)/780.;
      sigma=mix(mark,sigma,settle);
      vec3 tint=a<.32?vec3(.29,.83,1.):vec3(1.,.62,.27);
      float fade=1.-smoothstep(.59,1.,pick/count);
      color=mix(vec4(mix(color.rgb,tint,.28+.56*swell),(.18+.46*swell)*fade),color,settle);
    }else{
      color.a*=smoothstep(pick*.07-.038,pick*.07+.038,age);
      if(color.a<.00392)return;
    }
  }
  vec2 delta=uv*sigma;
  pos+=dir*delta.x+vec2(-dir.y,dir.x)*delta.y;
  gl_Position=vec4((pos/size)*vec2(2.,-2.),0.,1.);
}`;
const fs=`#version 300 es
precision highp float;
in vec2 uv;
flat in vec4 color;
out vec4 outPixel;
void main(){
  float a=color.a*exp(-0.5*dot(uv,uv));
  if(dot(uv,uv)>9.0||a<1.0/255.0)discard;
  outPixel=vec4(color.rgb*a,a);
}`;
const unit=a=>a.map(v=>v/Math.hypot(...a)),cross=([a,b,c],[x,y,z])=>[b*z-c*y,c*x-a*z,a*y-b*x];
export function viewer(canvas){
 const g=canvas.getContext('webgl2',{alpha:false,antialias:false,preserveDrawingBuffer:true});
 if(!g)throw Error('Для просмотра сцен включите WebGL 2.');
 const pr=g.createProgram();
 for(const [kind,src] of [[g.VERTEX_SHADER,vs],[g.FRAGMENT_SHADER,fs]]){
  const s=g.createShader(kind);g.shaderSource(s,src);g.compileShader(s);
  if(!g.getShaderParameter(s,g.COMPILE_STATUS))throw Error(g.getShaderInfoLog(s));
  g.attachShader(pr,s);
 }
 g.linkProgram(pr);if(!g.getProgramParameter(pr,g.LINK_STATUS))throw Error(g.getProgramInfoLog(pr));g.useProgram(pr);
 const loc=name=>g.getUniformLocation(pr,name),attr=g.getAttribLocation(pr,'idx');
 const texture=g.createTexture();g.bindTexture(g.TEXTURE_2D,texture);
 for(let t of [g.TEXTURE_MIN_FILTER,g.TEXTURE_MAG_FILTER])g.texParameteri(g.TEXTURE_2D,t,g.NEAREST);
 g.bindBuffer(g.ARRAY_BUFFER,g.createBuffer());g.enableVertexAttribArray(attr);g.vertexAttribIPointer(attr,1,g.UNSIGNED_INT,4,0);g.vertexAttribDivisor(attr,1);
 g.enable(g.BLEND);g.blendFunc(g.ONE,g.ONE_MINUS_SRC_ALPHA);g.clearColor(.022,.035,.067,1);
 let n,P,order,bin,radii;const count=new Uint32Array(65536);
 function load(buffer){
  if(buffer.byteLength%32)throw Error('Повреждён файл .splat');
  n=buffer.byteLength/32;
  const h=Math.ceil(n/1024),packed=new Uint32Array(8192*h);packed.set(new Uint32Array(buffer));
  g.texImage2D(g.TEXTURE_2D,0,g.RGBA32UI,2048,h,0,g.RGBA_INTEGER,g.UNSIGNED_INT,packed);
  P=new Float32Array(buffer);order=new Uint32Array(n);bin=new Uint16Array(n);
  radii=new Float32Array(n);
  for(let i=0,j=0;i<n;++i,j+=8)radii[i]=Math.max(P[j+3],P[j+4],P[j+5])*5;
  return n;
 }
 function draw(eye,target,up,focus,shrink,wave=1,origin=[0,0,0,1]){
  if(!n)return;
  const F=unit(target.map((v,i)=>v-eye[i])),R=unit(cross(F,up)),D=cross(F,R);
  const fx=(canvas.width*.5+7)/focus,fy=(canvas.height*.5+7)/focus;
  count.fill(0);
  // Only sort and submit splats that can reach the viewport.
  for(let i=0,j=0;i<n;i++,j+=8){
   const x=P[j]-eye[0],y=P[j+1]-eye[1],w=P[j+2]-eye[2];
   const z=x*F[0]+y*F[1]+w*F[2],r=radii[i];
   if(z<.04||Math.abs(x*R[0]+w*R[2])>z*fx+r||
      Math.abs(x*D[0]+y*D[1]+w*D[2])>z*fy+r){bin[i]=65535;continue}
   const k=Math.floor(65534/(1+z*.35));bin[i]=k;count[k]++;
  }
  let end=0;
  for(let i=0;i<65535;i++){let len=count[i];count[i]=end;end+=len}
  for(let i=0;i<n;i++)if(bin[i]!==65535)order[count[bin[i]]++]=i;
  g.bufferData(g.ARRAY_BUFFER,order.subarray(0,end),g.DYNAMIC_DRAW);
  g.uniform3fv(loc('eye'),eye);
  g.uniformMatrix3fv(loc('cam'),false,[R[0],D[0],F[0],R[1],D[1],F[1],R[2],D[2],F[2]]);
  g.uniform2f(loc('size'),canvas.width,canvas.height);g.uniform1f(loc('f'),focus);
  g.uniform1f(loc('shrink'),shrink);g.uniform1f(loc('wave'),wave);g.uniform4fv(loc('origin'),origin);
  g.viewport(0,0,canvas.width,canvas.height);g.clear(g.COLOR_BUFFER_BIT);
  g.drawArraysInstanced(g.TRIANGLE_STRIP,0,4,end);
 }
 return {load,draw}
}
