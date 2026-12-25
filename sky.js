// 天空、日月、時段：h 是 0 到 24 的時刻。太陽方位依照片：下午在 -X（西），上午在 +X（東）。冬至前後的日出日落時間。
export const RISE = 6.6, SET = 17.2;
// [太陽高度(sin), 天頂, 地平線, 天光, 地面反光, 天光強度, 日光色, 日光強度]
const DAY = [[.22, '#86a9d0', '#d3dbe2', '#dbe8f6', '#a8a28a', 2.5, '#ffd9a8', 3], [.36, '#8bb0da', '#b9c9da', '#dbe8f6', '#a8a28a', 2.5, '#ffe6c2', 3], [.72, '#6b9fd8', '#c2d5e6', '#e2edf8', '#a8a28a', 2.5, '#fff3e0', 3.0]];
const NIGHT = [-.3, '#050a1a', '#1a2540', '#6078b8', '#252c40', 1.0, '#ff7a3a', 0];
const EVE = [NIGHT, [-.1, '#1b2452', '#84506a', '#8480ae', '#454052', 1.45, '#ff6a3a', 0], [-.02, '#3a4c86', '#e88055', '#b8aabc', '#6a5e5e', 2.0, '#ff6a30', .5], [.05, '#5f80b4', '#ffb274', '#d2c8cc', '#8e7e6e', 2.4, '#ff9c58', 3.1], [.11, '#7597c6', '#f7cf9f', '#d6d6da', '#9c907c', 2.45, '#ffbc80', 3.1], ...DAY];
const DAWN = [NIGHT, [-.1, '#232f63', '#8a6a92', '#8890bc', '#4a4a60', 1.45, '#ff8a6a', 0], [-.02, '#5468a4', '#f0a09a', '#bcb8ce', '#6c6672', 2.05, '#ff8a66', .5], [.05, '#86a0d0', '#ffcfae', '#d8d2da', '#968a7c', 2.5, '#ffb48a', 2.9], [.11, '#8fb0dc', '#fbe0c4', '#dadee6', '#a09684', 2.5, '#ffd0a4', 3.0], ...DAY];

export function setupSky({ THREE, scene, r, hemi, sun, sunDir, night, lamps }) {
  const C = x => new THREE.Color(x), U = { top: { value: C('#8bb0da') }, hor: { value: C('#b9c9da') }, opp: { value: C('#b9c9da') }, sc: { value: C('#fff') }, sd: { value: new THREE.Vector3(0, 1, 0) }, md: { value: new THREE.Vector3(.38, .5, -.78).normalize() }, n: { value: 0 }, g: { value: 0 } };
  const dome = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 24), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false, uniforms: U,
    vertexShader: 'varying vec3 vD;void main(){vD=position;vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);gl_Position=p.xyww;}',
    fragmentShader: `uniform vec3 top,hor,opp,sc,sd,md;uniform float n,g;varying vec3 vD;
float h3(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.x+p.y)*p.z);}
float h2(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}
float fb(vec2 p){return vn(p)*.5+vn(p*2.1+3.)*.27+vn(p*4.3+9.)*.15+vn(p*8.7+1.)*.08;}
void main(){vec3 d=normalize(vD);float y=max(d.y,0.),az=.5+.5*dot(normalize(d.xz+1e-5),normalize(sd.xz+1e-5));
vec3 base=mix(opp,hor,mix(1.,az*az,g)),c=mix(base,top,pow(min(y*1.35,1.),.55));
float s=max(dot(d,sd),0.);c+=sc*(pow(s,6.)*.16+pow(s,40.)*.3)*g+sc*pow(s,220.)*.35*(1.-n);
if(d.y>.015){vec2 q=d.xz/(d.y+.16);float k=smoothstep(.5,.78,fb(q*vec2(1.1,1.9)+2.))*smoothstep(.015,.16,d.y);vec3 cc=mix(mix(vec3(1.),top,.25),sc*1.05,g*(.35+.65*az));cc=mix(cc,top*1.9+.008,n);c=mix(c,cc,k*mix(.5,.35,n));
float cl=1.-k*.8;vec3 p=d*120.,ip=floor(p);float st=h3(ip);if(st>.9925){float m=length(fract(p)-.5);c+=vec3(.8,.88,1.)*smoothstep(.34,0.,m)*(st-.9925)*150.*n*cl*smoothstep(.02,.2,d.y);}
float mo=dot(d,md);float disc=smoothstep(.99945,.9996,mo);c=mix(c,vec3(.93,.92,.84)*(.82+.18*vn(d.xy*160.)),disc*n);c+=vec3(.35,.42,.6)*pow(max(mo,0.),260.)*.5*n;}
c+=sc*smoothstep(.9998,.99988,dot(d,sd))*2.*(1.-n)*step(0.,d.y);
gl_FragColor=vec4(c,1.);
#include <colorspace_fragment>
}` }));
  dome.frustumCulled = false; dome.renderOrder = -10; dome.name = 'sky'; scene.add(dome);
  // 離鏡頭最近的四盞路燈用真的光源，其餘用光暈與地面光圈
  const pts = Array.from({ length: 4 }, () => { const l = new THREE.PointLight('#ffd09a', 0, 26, 1.7); l.visible = false; scene.add(l); return l; });
  const a = new THREE.Color(), b = new THREE.Color(), st = { h: 15.5, fogK: 1, n: 0 };
  const mixc = (t, x, y, k) => t.copy(a.set(x)).lerp(b.set(y), k);
  const apply = h => { h = ((h % 24) + 24) % 24; st.h = h; const t = (h - RISE) / (SET - RISE), raw = h < 1.3 || h > 22.5 ? -.72 : Math.sin(Math.PI * t) * .72, K = t < .5 ? DAWN : EVE; let i = 0; while (i < K.length - 2 && raw > K[i + 1][0]) i++; const p = K[i], q = K[i + 1], k = Math.max(0, Math.min(1, (raw - p[0]) / (q[0] - p[0]))), L = (x, y) => x + (y - x) * k;
    mixc(U.top.value, p[1], q[1], k); mixc(U.hor.value, p[2], q[2], k); mixc(hemi.color, p[3], q[3], k); mixc(hemi.groundColor, p[4], q[4], k); hemi.intensity = L(p[5], q[5]); mixc(U.sc.value, p[6], q[6], k);
    const n = 1 - Math.max(0, Math.min(1, (raw + .13) / .15)), low = Math.max(0, 1 - Math.abs(raw - .01) / .2); st.n = n; U.n.value = n * n; U.g.value = low; U.opp.value.copy(U.hor.value).lerp(U.top.value, .62); const c = Math.cos(Math.PI * t), si = L(p[7], q[7]);
    U.sd.value.set(c, raw * 1.05, .5 * (1 - low * .75)).normalize(); if (raw > -.05) { sunDir.set(c, Math.max(.1, raw), .5 * (1 - low * .5)).normalize(); sun.color.copy(U.sc.value); sun.intensity = si * Math.min(1, (raw + .05) / .06); } else { sunDir.copy(U.md.value); sunDir.set(.5, .62, .6).normalize(); sun.color.set('#9fb6ee'); sun.intensity = 1.05 * Math.min(1, (-.05 - raw) / .1); }
    scene.fog.color.copy(U.hor.value).lerp(U.opp.value, low * .45); scene.background = scene.fog.color; st.fogK = t < .5 ? 1 - .35 * low : 1 - .1 * low; night.value = Math.max(0, Math.min(1, (.06 - raw) / .12)); st.dark = raw < .1; for (const l of pts) l.visible = night.value > .02; };
  const v = new THREE.Vector3(); const near = at => { if (night.value <= .02) return; const s = lamps.map(p => [v.set(...p).distanceToSquared(at), p]).sort((x, y) => x[0] - y[0]); pts.forEach((l, i) => { l.position.set(s[i][1][0], s[i][1][1] - .35, s[i][1][2]); l.intensity = 75 * night.value; }); };
  return { apply, near, st, U };
}
