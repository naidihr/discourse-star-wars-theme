import * as THREE from "three";

export const NOISE = /* glsl */ `
float hash1(vec3 p){ p=fract(p*.3183099+vec3(.1,.17,.13)); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float hash2(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float noise(vec3 x){
  vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f);
  return mix(mix(mix(hash1(i),hash1(i+vec3(1,0,0)),f.x),mix(hash1(i+vec3(0,1,0)),hash1(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash1(i+vec3(0,0,1)),hash1(i+vec3(1,0,1)),f.x),mix(hash1(i+vec3(0,1,1)),hash1(i+vec3(1,1,1)),f.x),f.y),f.z);
}
float fbm(vec3 p){ float a=.5,s=0.; for(int i=0;i<5;i++){ s+=a*noise(p); p=p*2.03+7.1; a*=.5; } return s; }
`;

export const clamp01 = (x) => Math.min(1, Math.max(0, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const rand = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));

export function shader(options) {
  return new THREE.ShaderMaterial(options);
}

// A colour brighter than white, which the bloom pass turns into glow
export function hot(hex, power) {
  return new THREE.Color(hex).multiplyScalar(power);
}

let glowTexture;
export function glow(hex, size, power = 1) {
  if (!glowTexture) {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d");
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, "rgba(255,255,255,1)");
    r.addColorStop(0.18, "rgba(255,255,255,.55)");
    r.addColorStop(0.45, "rgba(255,255,255,.14)");
    r.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = r;
    g.fillRect(0, 0, 128, 128);
    glowTexture = new THREE.CanvasTexture(c);
  }
  const s = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture,
      color: hot(hex, power),
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      fog: false,
    })
  );
  s.scale.setScalar(size);
  return s;
}

// Distant stars on a sphere around the camera
export function starfield(count = 2600, radius = 400, size = 2) {
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  const v = new THREE.Vector3();
  const tints = [0xffffff, 0xcfe0ff, 0xaec8ff, 0xfff0d8, 0xffd2ae].map((h) => new THREE.Color(h));
  for (let i = 0; i < count; i++) {
    v.randomDirection().multiplyScalar(radius).toArray(pos, i * 3);
    const c = tints[(Math.random() * tints.length) | 0];
    const b = 0.18 + Math.pow(Math.random(), 7) * 2.6;
    col.set([c.r * b, c.g * b, c.b * b], i * 3);
    seed[i] = Math.random();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.setAttribute("seed", new THREE.BufferAttribute(seed, 1));
  const m = shader({
    uniforms: { uTime: { value: 0 }, uSize: { value: size }, uFade: { value: 1 } },
    vertexShader: `attribute vec3 color; attribute float seed; uniform float uTime,uSize; varying vec3 vC;
      void main(){ vC=color*(.8+.2*sin(uTime*(1.+seed*3.)+seed*40.));
        gl_PointSize=uSize*(1.+min(dot(color,vec3(.4)),1.6)); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `uniform float uFade; varying vec3 vC;
      void main(){ float d=length(gl_PointCoord-.5); gl_FragColor=vec4(vC*uFade*smoothstep(.5,.05,d),1.); }`,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    transparent: true,
  });
  const p = new THREE.Points(g, m);
  p.frustumCulled = false;
  return p;
}

// A glowing bar between two points
const UP = new THREE.Vector3(0, 1, 0);
const beamGeometry = new THREE.CylinderGeometry(1, 1, 1, 12, 1, true);
export function beam(hex, power = 5) {
  const m = new THREE.Mesh(
    beamGeometry,
    new THREE.MeshBasicMaterial({
      color: hot(hex, power),
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      fog: false,
    })
  );
  const d = new THREE.Vector3();
  m.between = (a, b, radius) => {
    d.subVectors(b, a);
    const len = d.length() || 1e-4;
    m.position.addVectors(a, b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(UP, d.divideScalar(len));
    m.scale.set(radius, len, radius);
    return m;
  };
  return m;
}

// A burst of glowing particles, reused for sparks and explosions
export function burst(count, { size = 4, gravity = 0, drag = 1.5 } = {}) {
  const g = new THREE.BufferGeometry();
  const vel = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  g.setAttribute("position", new THREE.BufferAttribute(vel, 3));
  g.setAttribute("seed", new THREE.BufferAttribute(seed, 1));
  const u = {
    uAge: { value: 99 },
    uLife: { value: 1 },
    uSize: { value: size },
    uGravity: { value: gravity },
    uDrag: { value: drag },
    uA: { value: new THREE.Color() },
    uB: { value: new THREE.Color() },
  };
  const m = shader({
    uniforms: u,
    vertexShader: `attribute float seed; uniform float uAge,uLife,uSize,uGravity,uDrag; varying float vL;
      void main(){ float life=uLife*(.35+.65*seed); vL=clamp(1.-uAge/life,0.,1.);
        vec3 p=position*(1.-exp(-uAge*uDrag))/uDrag; p.y-=uGravity*uAge*uAge*.5;
        vec4 mv=modelViewMatrix*vec4(p,1.); gl_Position=projectionMatrix*mv;
        gl_PointSize=vL>0.?uSize*(.4+vL)*(.5+seed):0.; }`,
    fragmentShader: `uniform vec3 uA,uB; varying float vL;
      void main(){ if(vL<=0.) discard; float d=length(gl_PointCoord-.5);
        gl_FragColor=vec4(mix(uB,uA,vL*vL)*smoothstep(.5,0.,d)*vL,1.); }`,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    transparent: true,
  });
  const p = new THREE.Points(g, m);
  p.frustumCulled = false;
  p.visible = false;
  const v = new THREE.Vector3();
  p.fire = ({ speed = 1, life = 1, a, b, bias } = {}) => {
    for (let i = 0; i < count; i++) {
      seed[i] = Math.random();
      v.randomDirection().multiplyScalar(speed * (0.15 + Math.pow(Math.random(), 1.6)));
      if (bias) {
        v.add(bias);
      }
      v.toArray(vel, i * 3);
    }
    g.attributes.position.needsUpdate = g.attributes.seed.needsUpdate = true;
    u.uA.value.copy(a);
    u.uB.value.copy(b);
    u.uLife.value = life;
    u.uAge.value = 0;
    p.visible = true;
  };
  p.step = (dt) => {
    u.uAge.value += dt;
    p.visible = u.uAge.value < u.uLife.value;
  };
  return p;
}

// Merge simple boxes/cylinders into one craft
export function part(group, geometry, material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  group.add(m);
  return m;
}

const hull = () => new THREE.MeshStandardMaterial({ color: 0x8b929c, roughness: 0.6, metalness: 0.3 });

// Twin-panel patrol fighter, facing -z
export function panelFighter() {
  const g = new THREE.Group();
  const h = hull();
  const dark = new THREE.MeshStandardMaterial({ color: 0x14161b, roughness: 0.45, metalness: 0.5 });
  part(g, new THREE.SphereGeometry(0.5, 20, 14), h);
  part(g, new THREE.CylinderGeometry(0.28, 0.28, 0.12, 8), dark, 0, 0, -0.46, Math.PI / 2);
  part(g, new THREE.CylinderGeometry(0.1, 0.2, 2.1, 8), h, 0, 0, 0, 0, 0, Math.PI / 2);
  for (const s of [-1, 1]) {
    part(g, new THREE.CylinderGeometry(1.25, 1.25, 0.05, 6), dark, s * 1.08, 0, 0, 0, 0, Math.PI / 2).scale.z = 0.82;
    part(g, new THREE.TorusGeometry(1.24, 0.045, 4, 6), h, s * 1.08, 0, 0, 0, Math.PI / 2, 0).scale.x = 0.82;
    part(g, new THREE.CylinderGeometry(0.3, 0.3, 0.12, 6), h, s * 1.08, 0, 0, 0, 0, Math.PI / 2);
    for (let i = 0; i < 3; i++) {
      part(g, new THREE.BoxGeometry(0.07, 2.2, 0.04), h, s * 1.08, 0, 0, (i * Math.PI) / 3);
    }
  }
  for (const s of [-0.16, 0.16]) {
    const e = glow(0xff5a3c, 0.5, 2);
    e.position.set(s, -0.05, 0.52);
    g.add(e);
  }
  return g;
}

// Cross-winged fighter, facing -z
export function crossFighter() {
  const g = new THREE.Group();
  const h = new THREE.MeshStandardMaterial({ color: 0xc9c6bd, roughness: 0.65, metalness: 0.15 });
  const grey = hull();
  const red = new THREE.MeshStandardMaterial({ color: 0xa3281c, roughness: 0.7 });
  part(g, new THREE.CylinderGeometry(0.1, 0.3, 2.6, 8), h, 0, 0, -1.5, -Math.PI / 2);
  part(g, new THREE.BoxGeometry(0.62, 0.52, 1.7), h, 0, 0, 0.55);
  part(g, new THREE.BoxGeometry(0.34, 0.24, 0.8), new THREE.MeshStandardMaterial({ color: 0x11151c, roughness: 0.2, metalness: 0.6 }), 0, 0.3, 0);
  part(g, new THREE.SphereGeometry(0.15, 12, 8), new THREE.MeshStandardMaterial({ color: 0x3f6fc4, roughness: 0.4 }), 0, 0.3, 0.65);
  g.tips = [];
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const w = new THREE.Group();
      w.rotation.z = sx * sy * 0.27;
      part(w, new THREE.BoxGeometry(2.3, 0.06, 0.9), h, sx * 1.4, sy * 0.1, 0.75);
      part(w, new THREE.BoxGeometry(0.5, 0.075, 0.92), red, sx * 1.55, sy * 0.1, 0.75);
      part(w, new THREE.CylinderGeometry(0.2, 0.17, 1.4, 12), grey, sx * 0.6, sy * 0.3, 0.9, Math.PI / 2);
      part(w, new THREE.CylinderGeometry(0.045, 0.06, 2.3, 6), grey, sx * 2.55, sy * 0.1, -0.1, Math.PI / 2);
      const core = new THREE.Mesh(new THREE.CircleGeometry(0.14, 16), new THREE.MeshBasicMaterial({ color: hot(0xff5a7a, 5), fog: false }));
      core.position.set(sx * 0.6, sy * 0.3, 1.61);
      w.add(core);
      const e = glow(0xff3d62, 0.95, 1.1);
      e.position.set(sx * 0.6, sy * 0.3, 1.7);
      w.add(e);
      const tip = new THREE.Object3D();
      tip.position.set(sx * 2.55, sy * 0.1, -1.4);
      w.add(tip);
      g.tips.push(tip);
      g.add(w);
    }
  }
  return g;
}
