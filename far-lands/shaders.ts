const common=`#version 300 es
precision highp float;
precision highp int;
precision highp sampler2DShadow;
precision highp sampler2DArray;
uniform mat3 cam;
uniform vec2 lens;
uniform vec3 offset;
uniform vec3 anchor;
uniform vec3 sunOffset;
uniform float span;
uniform float clock;
uniform float radius;
uniform vec4 stage;
uniform vec4 effects;
uniform float dots;
uniform int mirror;
uniform sampler2D randomField;
const vec3 sun=normalize(vec3(-.69,.75,-.4));
const vec3 side=normalize(cross(vec3(0,1,0),sun));
const vec3 vertical=cross(sun,side);
vec3 lightSpace(vec3 p){
  p+=sunOffset;
  return vec3(dot(p,side)/span,dot(p,vertical)/span,-dot(p,sun)/260.);
}
vec4 project(vec3 r){
  vec3 q=r*cam;
  return vec4(q.xy*lens,q.z*1.00018-.098,q.z);
}
float noise2(vec2 uv){return texture(randomField,uv*(1./256.)).r;}
`

const atmosphere=`
vec3 horizon(vec3 eye){
  float dawn=pow(max(0.,dot(eye,sun)),3.);
  return mix(vec3(.43,.673,.864),vec3(1.,.765,.51),.18+.82*dawn);
}
vec3 sky(vec3 eye,bool clouds){
  float sy=max(eye.y,0.);
  float a=pow(clamp(sy,0.,1.),.73);
  vec3 c=mix(horizon(eye),vec3(.012,.153,.466),smoothstep(.0,.59,a));
  float glow=clamp(dot(eye,sun),0.,1.);
  c+=vec3(1.,.68,.22)*(.6*pow(glow,18.)+.95*pow(glow,185.)+3.*smoothstep(.9976,.9981,glow));
  if(clouds&&sy>.009){
    vec2 uv=eye.xz*(12./(sy+.05))+vec2(.11,.87)+clock*vec2(.24,.09);
    float piles=noise2(uv*.2)*.57+noise2(uv*.49)*.26+noise2(uv*1.15)*.13+noise2(uv*2.7)*.04;
    float rim=noise2(uv*.2+.18)*.57+noise2(uv*.49+.24)*.26+noise2(uv*1.15+.34)*.17;
    vec3 cloud=mix(vec3(.52,.63,.79),vec3(1.35,1.22,1.),smoothstep(.18,.83,1.-rim+sy*.58));
    c=mix(c,cloud,smoothstep(.52,.68,piles)*smoothstep(.018,.19,sy));
  }
  return c;
}
float distanceFade(vec3 p){
  float d=length(p.xz)/radius;
  float edge=smoothstep(.665,.95,d);
  float veil=(1.-exp(-d*d*.73))*effects.x;
  return mix(veil,1.,edge);
}
vec3 finish(vec3 c,vec2 ndc){
  c=max(c,vec3(0.));
  c=pow(c,vec3(1.08,1.056,1.044))*vec3(1.07,1.047,1.045);
  c=mix(c,1.-exp(-1.6*c),smoothstep(.55,1.7,c));
  c*=1.025-.093*dot(ndc,ndc);
  c=mix(vec3(dot(c,vec3(.23,.66,.11))),c,1.075);
  return pow(max(vec3(.0),c),vec3(.46));
}
`

export const backdropVert=common+`
out vec2 uv;
void main(){
  uv=vec2((gl_VertexID<<1)&2,gl_VertexID&2)*2.-1.;
  gl_Position=vec4(uv,.999999,1.);
}`
export const backdropFrag=common+atmosphere+`
in vec2 uv;
out vec4 color;
void main(){
  vec3 eye=normalize(cam*vec3(uv/lens,1.));
  vec3 c=sky(eye,true);
  c=mix(vec3(.002,.006,.02)+vec3(.009,.027,.049)*(.5+eye.y*.5),c,smoothstep(.55,1.,stage.x));
  if(anchor.y<57.92)c*=vec3(.05,.4,.52);
  color=vec4(finish(c,uv),1.);
}`

const decode=`
layout(location=0) in uint data;
const vec3 normals[8]=vec3[8](vec3(1,0,0),vec3(-1,0,0),vec3(0,1,0),vec3(0,-1,0),vec3(0,0,1),vec3(0,0,-1),vec3(0,1,0),vec3(0,1,0));
const vec2 corners[4]=vec2[4](vec2(0,0),vec2(1,0),vec2(1,1),vec2(0,1));
vec3 vertex(out int id, out int face, out vec2 texcoord){
  vec3 block=vec3(data&31u,(data>>10u)&255u,(data>>5u)&31u);
  id=int(data>>21u)&15; face=int(data>>18u)&7;
  texcoord=corners[gl_VertexID&3];
  if(id==6) block.y-=.08;
  vec3 p=block+offset;
  if(stage.x<1.){
    float h=block.y/128.;
    float d=length(p.xz)/radius;
    float amount=stage.x*1.25-d*.37;
    p.y-=block.y*(1.-smoothstep(.0,.75,amount-.095*h));

  }
  if(id>=7){
    float d=length(p.xz)/radius;
    float grow=smoothstep(.0,.52,effects.z-.39*d);
    if(effects.z==0.)p.y=-2000.;
    else p.y-=(1.-grow)*((id==9||id==10)?1.:10.);
  }
  return p;
}`
export const terrainVert=common+decode+`
out vec3 local;
flat out vec3 normal;
flat out int tile;
out vec2 uv;
out vec2 occ;
out vec4 shadowCoord;
out vec2 corner;
void main(){
  int id,face;
  local=vertex(id,face,uv);
  normal=normals[face];tile=id;
  if(id==1||id==5){
    if(face<2||face>3) tile=id==1?13:14;
    if(face==3)tile=id==1?2:3;
  }
  if(id==7&&abs(normal.y)>.9) tile=15;
  occ=vec2(float((data>>25u)&3u)/3.,float((data>>27u)&15u)/15.);
  shadowCoord=vec4(lightSpace(local+normal*.078)*.5+.5,1.);
  vec3 p=local;
  if(mirror==1)p.y=2.*(57.92-anchor.y)-p.y;
  gl_Position=project(p);
  corner=gl_Position.xy;
}`
export const depthVert=common+decode+`
void main(){
  int id,face;vec2 uv;
  vec3 p=vertex(id,face,uv);
  if(face>=6)p.y=-2000.;
  gl_Position=vec4(lightSpace(p),1.);
}`
export const depthFrag=common+`
void main(){}`

export const terrainFrag=common+atmosphere+`
in vec3 local;
flat in vec3 normal;
flat in int tile;
in vec2 uv;
in vec2 occ;
in vec4 shadowCoord;
in vec2 corner;
out vec4 color;
uniform sampler2DArray atlas;
uniform sampler2DShadow shadowMap;
uniform sampler2D reflection;
void main(){
  vec3 eye=normalize(local);
  vec3 wp=local+anchor;
  if(mirror==1&&wp.y<57.92)discard;
  vec2 texcoord=uv;
  if(tile==3||tile==1||tile==2||tile==4||tile==5||tile==8||tile==11||tile==12){
    vec3 block=floor(wp-normal*.35);
    vec2 shift=mod(vec2(block.x*3.+block.y*7.+block.z*13.,block.y*3.+block.z*5.+block.x*11.),16.)/16.;
    texcoord+=shift;
  }
  vec4 texel=textureGrad(atlas,vec3(texcoord,float(tile)),dFdx(uv),dFdy(uv));
  bool tuft=tile==9||tile==10;
  if(tuft&&texel.a<.47)discard;
  vec3 base=texel.rgb;
  float grain=noise2(floor(wp.xz-normal.xz*.25)+floor(wp.y-normal.y*.25)*3.);
  float region=noise2(wp.xz*.0625);
  base*=.798+grain*.29+region*.11;
  if(tile==3){
    float layer=floor(wp.y-normal.y*.25);
    float rock=noise2(vec2((wp.x+wp.z)*.03125,layer*.32));
    float ledge=noise2(vec2((wp.x-wp.z)*.078125,layer*1.74));
    base*=mix(vec3(.38,.57,.79),vec3(1.04,1.08,1.12),rock*.69+ledge*.31);
    base*=.96+.12*step(.18,fract(uv.y+.02));
  }
  if(tile==1||tile==8||tile==11)base*=mix(vec3(.60,.82,1.18),vec3(1.12,1.,.61),region);
  base=mix(vec3(.57,.665,.763),base,stage.y);
  float edge=max(abs(shadowCoord.x-.5),abs(shadowCoord.y-.5))*2.;
  float lit=mix(texture(shadowMap,shadowCoord.xyz-vec3(0,0,.00013)),1.,smoothstep(.86,.99,edge));
  float ndl=max(0.,dot(normal,sun));
  float ao=1.-occ.x*.595;
  float exposed=mix(.49,1.,occ.y);
  vec3 ambient=vec3(.235,.376,.705)*(.8+normal.y*.21)*exposed;
  ambient+=vec3(.095,.071,.068)*(1.-max(0.,normal.y))+vec3(.041,.062,.1)*(1.-occ.y);
  vec3 direct=vec3(1.51,1.097,.61)*lit*(.067+ndl*.95);
  if(tile==8||tile==11||tile==12||tuft) direct+=vec3(.26,.26,.067)*max(0.,dot(sun,eye));
  vec3 c=base*mix(vec3(.62+.26*normal.y-.11*normal.z),ambient+direct,stage.z)*ao;
  if(wp.y<58.&&tile!=6) {
    c=mix(c,c*vec3(.28,.66,.73)+vec3(.009,.17,.24),effects.y*smoothstep(0.,4.,58.-wp.y));
  }
  float alpha=1.;
  if(tile==6){
    vec2 w=wp.xz;
    float wave=noise2(w*1.25+clock*.59)*.38+noise2(w*.59375-clock*.4)*.62;
    vec3 n=normalize(vec3((wave-.5)*.24,1.,(noise2(w*1.3125-clock*.3)-.5)*.17));
    vec3 ref=reflect(eye,n);
    float fresnel=pow(1.-clamp(-dot(eye,n),0.,1.),3.);
    vec3 shallow=mix(vec3(.004,.34,.45),vec3(.016,.217,.34),wave);
    vec2 at=clamp(corner*gl_FragCoord.w*.5+.5+n.xz*vec2(.064,.135),vec2(.001),vec2(.999));
    vec4 scene=texture(reflection,at);
    vec3 reflected=mix(sky(ref,false),pow(scene.rgb,vec3(2.17)),scene.a);
    c=mix(shallow*(.52+lit*.58),reflected,.28+.59*fresnel);
    c+=vec3(2.,1.8,1.4)*pow(max(0.,dot(ref,sun)),180.)*lit;
    c+=vec3(.23,.49,.5)*smoothstep(.76,.88,wave)*lit;
    alpha=(.75+.25*fresnel)*effects.y;
  }
  float fog=distanceFade(local);
  vec3 mist=horizon(eye);
  if(length(local.xz)/radius>.82&&mirror==0)mist=mix(mist,sky(eye,true),smoothstep(.82,.95,length(local.xz)/radius));
  mist=mix(vec3(.007,.017,.041),mist,smoothstep(.55,1.,stage.x));
  float edgeFog=smoothstep(.66,.95,length(local.xz)/radius);
  vec3 air=mix(vec3(.134,.29,.48),mist,edgeFog);
  c=mix(c,air,fog);
  if(anchor.y<57.92)c=mix(c,vec3(.014,.205,.28),1.-exp(-length(local)*.06));
  color=vec4(finish(c,corner*gl_FragCoord.w),mirror==1?1.-edgeFog:alpha);
}`

export const gridVert=common+`
layout(location=0) in vec3 xyz;
out vec3 p;
void main(){
  p=xyz+offset;gl_Position=project(p);
}`
export const gridFrag=common+atmosphere+`
in vec3 p;out vec4 color;
void main(){
  float a=(1.-distanceFade(p))*effects.w*(1.-smoothstep(.36,.88,length(p)/radius));
  color=vec4(.27,.79,1.,a*.77);
}`
export const dotsVert=common+`
layout(location=0) in float value;
out vec3 p;out float d;
void main(){
  p=vec3((gl_VertexID/64)*4,(gl_VertexID&15)*8,((gl_VertexID/16)&3)*4)+offset;
  d=value;
  gl_Position=project(p);
  gl_PointSize=clamp(450./gl_Position.w,1.55,32.)*stage.w;
}`
export const dotsFrag=common+atmosphere+`
in vec3 p;in float d;out vec4 color;
void main(){
  float s=length(gl_PointCoord-.5)*2.;
  if(s>1.)discard;
  vec3 ink=d>0.?vec3(1.,.62,.24):vec3(.25,.79,1.);
  float alpha=(1.-distanceFade(p))*(1.-smoothstep(.26,1.,s))*dots;
  alpha*=smoothstep(3.,16.,length(p))*(d>0.?1.:.34)*(1.-smoothstep(.4,.96,length(p)/radius));
  color=vec4(ink,alpha*(.53+.47*min(abs(d)*.05,1.)));
}`
