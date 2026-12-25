export const VERTEX = `#version 300 es
in vec2 a; void main(){ gl_Position = vec4(a,0.,1.); }`;

// A raymarched body wrapped in moving bands. Rays that miss it draw rings at a
// fixed distance from the body, so the ripples always take the shape of the pose.
export const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 size; uniform vec3 view; uniform float time, yaw;
uniform vec2 edges; uniform vec3 j[17];
out vec4 color;

float cap(vec3 p, vec3 a, vec3 b, float ra, float rb){
  vec3 pa=p-a, ba=b-a; float h=clamp(dot(pa,ba)/dot(ba,ba),0.,1.);
  return length(pa-ba*h)-mix(ra,rb,h);
}
float join(float a,float b,float k){ float h=max(k-abs(a-b),0.)/k; return min(a,b)-h*h*k*.25; }

float body(vec3 p){
  float d=cap(p,j[0],j[1],.125,.15);
  d=join(d,cap(p,j[3],j[4],.085,.085),.1);
  d=join(d,cap(p,j[1],mix(j[1],j[2],.6),.07,.055),.07);
  d=join(d,length(p-j[2])-.135,.035);
  d=join(d,cap(p,j[9],j[11],.11,.078),.07);
  d=join(d,cap(p,j[10],j[12],.11,.078),.07);
  d=min(d,cap(p,j[11],j[13],.08,.05));
  d=min(d,cap(p,j[12],j[14],.08,.05));
  d=join(d,cap(p,j[13],j[15],.052,.045),.04);
  d=join(d,cap(p,j[14],j[16],.052,.045),.04);
  float l=join(cap(p,j[3],j[5],.076,.056),cap(p,j[5],j[7],.056,.048),.03);
  float r=join(cap(p,j[4],j[6],.076,.056),cap(p,j[6],j[8],.056,.048),.03);
  return join(d,min(l,r),.05);
}
vec3 bands(float v, vec3 a, vec3 b, vec3 c){
  float w=max(fwidth(v),.0005)*1.2; float f=fract(v)*3.;
  w*=3.;
  vec3 k=mix(a,b,smoothstep(1.-w,1.,f));
  k=mix(k,c,smoothstep(2.-w,2.,f));
  return mix(k,a,smoothstep(3.-w,3.,f));
}
void main(){
  float fromTop=size.y-gl_FragCoord.y;
  int fold=fromTop<edges.x?0:(fromTop<edges.y?1:2);
  vec2 uv=(gl_FragCoord.xy-size*vec2(view.x,view.y))/(size.y*view.z);
  float c=cos(yaw), s=sin(yaw);
  mat3 turn=mat3(c,0.,-s, 0.,1.,0., s,0.,c);
  vec3 ro=turn*vec3(0.,.12,5.2)+vec3(0.,.92,0.);
  vec3 rd=turn*normalize(vec3(uv*2.3,-5.2));
  float t=3.2, near=9., d=0.; bool hit=false;
  for(int i=0;i<46;i++){
    d=body(ro+rd*t); near=min(near,d);
    if(d<.0025){hit=true;break;}
    t+=d*.96; if(t>7.4)break;
  }
  vec3 a=vec3(.169,.031,.188), b=vec3(.933,.122,.42), e=vec3(1.,.89,.84);
  if(fold==1){ a=vec3(.30,.12,.34); b=vec3(.43,.20,.46); e=vec3(1.,.70,0.); }
  if(fold==2){ a=vec3(1.,.70,0.); b=vec3(.169,.031,.188); e=vec3(1.,.89,.84); }
  // Bands are computed for every pixel so their edges can be antialiased.
  vec3 p=ro+rd*t; vec2 q=vec2(.0015,-.0015);
  vec3 n=normalize(q.xyy*body(p+q.xyy)+q.yyx*body(p+q.yyx)+q.yxy*body(p+q.yxy)+q.xxx*body(p+q.xxx));
  vec3 facing=transpose(turn)*n;
  float speed=fold==1?.05:.28;
  float v=facing.y*.95+facing.x*.5+p.y*1.15-time*speed;
  vec3 skin=bands(v,a,b,e);
  skin=mix(skin,a,1.-smoothstep(.16,.36,facing.z));
  if(hit){ color=vec4(skin,1.); return; }
  float reach=fold==1?.0:(fold==0?.62:1.5);
  float phase=near*(fold==2?5.:6.5)-time*.55;
  float w=fwidth(phase);
  float ring=1.-smoothstep(.10,.10+w,abs(fract(phase)-.5));
  float fade=reach>0.?(1.-smoothstep(.03,reach,near))*smoothstep(.0,.05,near):0.;
  vec3 ink=fold==0?vec3(.169,.031,.188):vec3(1.,.70,0.);
  float alpha=ring*fade*(fold==0?.55:.8);
  vec4 rings=vec4(ink*alpha,alpha);
  float edge=1.-smoothstep(0.,3.4/(size.y*view.z),near);
  color=mix(rings,vec4(a,1.),edge);
}`;
