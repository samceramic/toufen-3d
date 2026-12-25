// 表面材質：依顏色與方向加上磁磚、水泥汙漬、柏油顆粒、草地與泥土變化，以及玻璃和車漆的天空反光
export const NOISE = `
float sh2(vec2 p){p=mod(p,739.);vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float sn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(sh2(i),sh2(i+vec2(1,0)),f.x),mix(sh2(i+vec2(0,1)),sh2(i+vec2(1,1)),f.x),f.y);}
float sf(vec2 p){return sn(p)*.55+sn(p*2.13+3.1)*.28+sn(p*4.7+9.2)*.17;}`;
const SKY = `vec3 skyAt(vec3 d,vec3 T,vec3 H){return d.y>0.?mix(H,T,pow(min(d.y*1.35,1.),.55)):mix(H*.55,vec3(dot(H,vec3(.33)))*vec3(.3,.33,.26),min(1.,-d.y*3.));}`;
export function dress(base, env, kind) { // kind：'static' 靜物、'paint' 車漆
  return sh => { base(sh); Object.assign(sh.uniforms, { eT: env.top, eH: env.hor, uQ: env.q });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;').replace('#include <project_vertex>', '#include <project_vertex>\nvec4 wq=vec4(transformed,1.);\n#ifdef USE_INSTANCING\nwq=instanceMatrix*wq;\n#endif\nvWP=(modelMatrix*wq).xyz;');
    let f = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;uniform vec3 eT,eH;uniform float uQ;float dH=0.,gGlass=0.;vec3 gN=vec3(0.,1.,0.);vec2 gP=vec2(0.);' + NOISE + SKY);
    if (kind === 'static') f = f.replace('#include <color_fragment>', `#include <color_fragment>
{gN=normalize(cross(dFdx(vWP),dFdy(vWP)));if(dot(gN,cameraPosition-vWP)<0.)gN=-gN;vec3 c=diffuseColor.rgb;float mx=max(c.r,max(c.g,c.b)),mn=min(c.r,min(c.g,c.b)),ds=length(vWP-cameraPosition),nr=(1.-smoothstep(45.,190.,ds))*uQ,md=1.-smoothstep(300.,1100.,ds);bool up=abs(gN.y)>.55;vec2 tg=normalize(vec2(-gN.z,gN.x)+1e-5),p=up?vWP.xz:vec2(dot(vWP.xz,tg),vWP.y);
if(mx<.24&&c.b>c.r*1.38&&c.b<c.r*2.6&&mx>.012&&!up)gGlass=1.;
else if(c.g>c.r*1.03&&c.g>c.b*1.3){float a=sf(p*.3),b=sn(p*2.1),d=sn(p*9.7);c*=.8+.42*a;c=mix(c,c*vec3(1.28,1.08,.62),smoothstep(.5,.85,sn(p*.085+7.))*.45);c*=1.+(b-.5)*.34*md;if(nr>.01){float e=sn(p*31.);c*=1.+((d-.5)*.55+(e-.5)*.4)*nr;dH=(d*.03+e*.01)*nr;}}
else if(up){float a=sf(p*.22);c*=.9+.2*a;if(nr>.01){float d=sn(p*12.),e=sn(p*46.);c*=1.+((d-.5)*.16+(e-.5)*.3)*nr;float cr=abs(sf(p*.21+4.)-.5);c*=1.-.22*smoothstep(.0025,0.,cr)*nr*step(mx,.35)*step(.55,sn(p*.06+3.));dH=e*.002*nr;}}
else{c*=.9+.17*sf(vec2(p.x*1.1,p.y*.2));if(mx>.3&&mx-mn<.2){vec2 g=p*vec2(4.2,8.4),w=fwidth(g);float k=1.-smoothstep(.22,.6,max(w.x,w.y));if(k>0.){vec2 l=smoothstep(vec2(.44)-w,vec2(.5),abs(fract(g)-.5));c*=1.-(.17*max(l.x,l.y)-.05*(sh2(floor(g))-.5))*k;}}else if(nr>.01){float e=sn(p*21.);c*=1.+(e-.5)*.12*nr;dH=e*.002*nr;}}
diffuseColor.rgb=c;gP=p;}`).replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
if(uQ>0.){vec3 sx=dFdx(-vViewPosition),sy=dFdy(-vViewPosition),r1=cross(sy,normal),r2=cross(normal,sx);float dt=dot(sx,r1)*faceDirection;vec3 gr=sign(dt)*(dFdx(dH)*r1+dFdy(dH)*r2);normal=normalize(abs(dt)*normal-gr);}`).replace('#include <opaque_fragment>', `if(gGlass>.5){vec3 vd=normalize(vWP-cameraPosition),n2=normalize(gN+(vec3(sh2(floor(gP*.31)),sh2(floor(gP*.31)+7.3),sh2(floor(gP*.31)+19.1))-.5)*.07),rd=reflect(vd,n2);float fr=.26+.7*pow(1.-max(0.,dot(-vd,n2)),3.);outgoingLight=mix(outgoingLight,skyAt(rd,eT,eH)*.92,fr);}
#include <opaque_fragment>`);
    else f = f.replace('#include <opaque_fragment>', `{vec3 n2=inverseTransformDirection(normal,viewMatrix),vd=normalize(vWP-cameraPosition),rd=reflect(vd,n2);float mx=max(vColor.r,max(vColor.g,vColor.b)),gl=mx<.06&&vColor.b>vColor.r*1.1?1.:0.,fr=mix(.07,.24,gl)+.62*pow(1.-max(0.,dot(-vd,n2)),4.);if(mx>.018)outgoingLight=mix(outgoingLight,skyAt(rd,eT,eH),fr*mix(.75,1.,gl));}
#include <opaque_fragment>`);
    sh.fragmentShader = f; };
}
// 水面：依視角反射天空
export const waterReflect = (f, k) => f.replace('#include <opaque_fragment>', `{vec3 n2=normalize(inverseTransformDirection(normal,viewMatrix)*vec3(1.,1.6,1.)),vd=normalize(vWP-cameraPosition),rd=reflect(vd,n2);rd.y=abs(rd.y);float fr=.1+.8*pow(1.-max(0.,dot(-vd,n2)),3.);outgoingLight=mix(outgoingLight,mix(eH,eT,pow(min(rd.y*1.35,1.),.55)),fr*${k});}
#include <opaque_fragment>`);
