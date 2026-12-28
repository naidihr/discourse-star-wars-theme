import * as THREE from "three";
import { NOISE, beam, burst, glow, hot, panelFighter, rand, shader, smooth, starfield } from "../common.js";

const SUN = new THREE.Vector3(0.75, 0.42, 0.62).normalize();
const DISH = 0.36; // half-angle of the dish

const STATION = /* glsl */ `
${NOISE}
uniform vec3 uSun,uDish; uniform float uCos,uIsDish,uCharge; varying vec3 vO; varying vec3 vN;
float edge(float x,float w){ float f=fract(x); float d=min(f,1.-f); return smoothstep(w,w*.3,d); }
// one layer of panelling: tone from a random cell, plus dark joints
vec2 plates(float lat,float lon,float rows,float seed){
  float r=floor(lat*rows); float cols=max(4.,floor(cos((r+.5)/rows)*rows*(3.2+2.*hash2(vec2(r,seed+9.)))));
  float x=(lon/6.28318+.5)*cols; float h=hash2(vec2(floor(x)+seed*7.,r+seed*31.));
  float wide=max(fwidth(x),fwidth(lat*rows)); float ok=1.-smoothstep(.25,.8,wide);
  return vec2((h-.5)*ok, max(edge(x,.06+wide),edge(lat*rows,.06+wide))*ok);
}
void main(){
  vec3 p=normalize(vO), n=normalize(vN);
  if(uIsDish<.5 && dot(p,uDish)>uCos) discard;
  float lat=asin(clamp(p.y,-1.,1.)), lon=atan(p.z,p.x);
  float tone=.40, lights=0.;
  if(uIsDish<.5){
    vec2 a=plates(lat,lon,7.,1.), b=plates(lat,lon,23.,2.), c=plates(lat,lon,70.,3.), d=plates(lat,lon,190.,4.);
    tone+=a.x*.09+b.x*.10+c.x*.10+d.x*.12;
    tone*=1.-.16*a.y-.10*b.y-.12*c.y-.12*d.y;
    tone*=.82+.36*fbm(p*3.);
    float eq=abs(lat); float w=fwidth(lat);
    float trench=1.-smoothstep(.013,.013+w*1.5,eq);
    tone=mix(tone,.07,trench);
    tone*=1.+.5*(smoothstep(.02+w,.02,eq)-trench);
    vec2 lc=vec2(floor(lon*150.),floor(lat*210.)); float lf=max(fwidth(lon*150.),fwidth(lat*210.));
    vec2 q=fract(vec2(lon*150.,lat*210.))-.5;
    float on=step(.90,hash2(lc))*step(.45,noise(p*9.));
    lights=on*mix(smoothstep(.34,.1,length(q)),.12,smoothstep(.4,1.4,lf));
    lights+=trench*step(.55,hash2(vec2(floor(lon*110.),1.)))*.5;
  } else {
    float ang=acos(clamp(dot(p,uDish),-1.,1.))/acos(uCos);
    vec3 u=normalize(cross(uDish,vec3(0,1,0))), v=cross(uDish,u);
    float th=atan(dot(p,v),dot(p,u));
    tone=.36*(1.-.35*edge(ang*7.,.05+fwidth(ang*7.)))*(1.-.3*edge(th/6.28318*16.,.02/max(ang,.15)));
    tone*=.9+.2*hash2(vec2(floor(ang*7.),floor(th/6.28318*16.)));
    tone=mix(tone,.1,smoothstep(.13,.1,ang));
  }
  if(uIsDish>.5) n=normalize(n+(n-uDish)*1.6); // deepen the bowl
  float day=dot(n,uSun);
  float lit=smoothstep(-.04,.35,day)*max(day,0.);
  vec3 col=vec3(.86,.93,1.)*tone*tone*(lit*3.0+.03);
  col+=lights*vec3(1.,.82,.5)*(1.-smoothstep(-.02,.22,day))*1.5;
  if(uIsDish>.5) col+=vec3(.12,1.,.3)*uCharge*.12;
  gl_FragColor=vec4(col,1.);
}`;

// The battle station over a small world. Action: fire.
export default function station({ scene, camera, autoplay }) {
  camera.fov = 40;
  const stars = starfield();
  scene.add(stars);

  const target = new THREE.Vector3(7.6, 1.15, -7);
  const root = new THREE.Group();
  root.position.set(-0.9, 0, 0);
  scene.add(root);
  const R = 2;
  const dishDir = new THREE.Vector3(0.62, 0.42, 0.66).normalize();

  const base = { uSun: { value: SUN }, uDish: { value: dishDir }, uCos: { value: Math.cos(DISH) }, uCharge: { value: 0 } };
  const vertexShader = `varying vec3 vO; varying vec3 vN; void main(){ vO=position; vN=normal; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`;
  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(R, 128, 96),
    shader({ uniforms: { ...base, uIsDish: { value: 0 } }, vertexShader, fragmentShader: STATION })
  );
  root.add(ball);

  // The dish: a cap of the sphere, mirrored inwards
  const cap = new THREE.SphereGeometry(R, 72, 20, 0, Math.PI * 2, 0, DISH + 0.004);
  cap.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dishDir));
  const v = new THREE.Vector3();
  for (let i = 0; i < cap.attributes.position.count; i++) {
    v.fromBufferAttribute(cap.attributes.position, i);
    v.addScaledVector(dishDir, -2 * (v.dot(dishDir) - Math.cos(DISH) * R));
    cap.attributes.position.setXYZ(i, v.x, v.y, v.z);
    v.fromBufferAttribute(cap.attributes.normal, i);
    v.addScaledVector(dishDir, -2 * v.dot(dishDir)).negate();
    cap.attributes.normal.setXYZ(i, v.x, v.y, v.z);
  }
  root.add(
    new THREE.Mesh(cap, shader({ uniforms: { ...base, uIsDish: { value: 1 } }, vertexShader, fragmentShader: STATION, side: THREE.DoubleSide }))
  );

  // The world it threatens
  const world = new THREE.Group();
  world.position.copy(target);
  scene.add(world);
  const wu = { uSun: { value: SUN }, uTime: { value: 0 }, uHeat: { value: 0 } };
  const wv = `varying vec3 vO,vW; void main(){ vO=normalize(position); vW=(modelMatrix*vec4(position,1.)).xyz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`;
  world.add(
    new THREE.Mesh(
      new THREE.SphereGeometry(1.15, 64, 48),
      shader({
        uniforms: wu,
        vertexShader: wv,
        fragmentShader: `${NOISE} uniform vec3 uSun; uniform float uTime,uHeat; varying vec3 vO,vW;
          void main(){ float h=fbm(vO*2.4+4.); float cl=smoothstep(.48,.72,fbm(vO*vec3(3.,6.,3.)+vec3(uTime*.012,0,2.)));
            vec3 land=mix(vec3(.10,.17,.06),vec3(.32,.26,.15),fbm(vO*7.));
            vec3 c=mix(vec3(.012,.06,.17),land,smoothstep(.49,.53,h)); c=mix(c,vec3(.85),cl*.85);
            float d=max(dot(vO,uSun),0.); c*=d*1.5+.01;
            float rim=pow(1.-max(dot(normalize(cameraPosition-vW),vO),0.),3.); c+=vec3(.2,.5,1.)*rim*d*1.5;
            c+=vec3(3.,1.,.25)*uHeat*smoothstep(.35,.7,fbm(vO*5.+uTime));
            gl_FragColor=vec4(c,1.); }`,
      })
    )
  );

  const fighters = new THREE.Group();
  for (let i = 0; i < 5; i++) {
    const f = panelFighter();
    f.scale.setScalar(0.075);
    const k = Math.ceil(i / 2) * 0.34;
    f.position.set(i % 2 ? k : -k, -k * 0.25, k * 1.1);
    fighters.add(f);
  }
  scene.add(fighters);
  const sun = new THREE.DirectionalLight(0xfff4e4, 3.4);
  sun.position.copy(SUN);
  scene.add(sun, new THREE.HemisphereLight(0x5677aa, 0x0a0c12, 0.35));

  const apex = dishDir.clone().multiplyScalar(R * 1.24).add(root.position);
  const side = new THREE.Vector3().crossVectors(dishDir, new THREE.Vector3(0, 1, 0)).normalize();
  const upish = new THREE.Vector3().crossVectors(side, dishDir);
  const feeders = Array.from({ length: 8 }, (_, i) => {
    const a = (i / 8) * Math.PI * 2;
    const from = dishDir
      .clone()
      .multiplyScalar(Math.cos(DISH) * R)
      .addScaledVector(side, Math.cos(a) * Math.sin(DISH) * R * 0.96)
      .addScaledVector(upish, Math.sin(a) * Math.sin(DISH) * R * 0.96)
      .add(root.position);
    const b = beam(0x1fff50, 1.6);
    b.from = from;
    scene.add(b);
    return b;
  });
  const main = beam(0x4dff78, 2.2);
  const node = glow(0x59ff80, 1, 1.6);
  node.position.copy(apex);
  const flash = glow(0xffdca8, 1, 2);
  flash.position.copy(target);
  scene.add(main, node, flash);

  const debris = burst(3800, { size: 4, drag: 0.55 });
  const embers = burst(1400, { size: 8, drag: 1.3 });
  debris.position.copy(target);
  embers.position.copy(target);
  scene.add(debris, embers);
  const ru = { uAge: { value: 9 } };
  const ring = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    shader({
      uniforms: ru,
      vertexShader: `varying vec2 vU; void main(){ vU=uv*2.-1.; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `${NOISE} uniform float uAge; varying vec2 vU;
        void main(){ float r=length(vU); float R=1.-exp(-uAge*.9); float d=r-R*.94;
          float a=exp(-d*d*(d>0.?6000.:260.))*exp(-uAge*.85);
          a*=.6+.8*noise(vec3(normalize(vU+1e-4)*9.,uAge));
          gl_FragColor=vec4(mix(vec3(1.,.35,.1),vec3(.75,.9,1.),smoothstep(.0,-.08,-abs(d)+.03))*a*3.,1.); }`,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      side: THREE.DoubleSide,
    })
  );
  ring.position.copy(target);
  ring.scale.setScalar(9);
  ring.rotation.set(-1.25, 0.25, 0);
  scene.add(ring);

  let shot = -1; // seconds since the order was given
  let wait = 0;
  let hit = false;
  const tip = new THREE.Vector3();

  return {
    label: "Fire",
    bloom: [0.3, 0.45, 0.9],
    action() {
      if (shot < 0) {
        shot = 0;
        hit = false;
      }
    },
    update(dt, t, pointer, aspect) {
      stars.material.uniforms.uTime.value = wu.uTime.value = t;
      wait += dt;
      if (autoplay && shot < 0 && wait > 3.5) {
        this.action();
      }
      if (shot >= 0) {
        shot += dt;
      }
      const s = shot;
      const on = s >= 0;
      const fade = 1 - smooth(4.0, 4.4, s);
      base.uCharge.value = on ? smooth(0, 1.6, s) * fade : 0;
      feeders.forEach((b, i) => {
        const k = on ? smooth(0.7 + i * 0.07, 1.25 + i * 0.07, s) : 0;
        b.visible = k > 0 && fade > 0;
        b.between(b.from, tip.lerpVectors(b.from, apex, k), 0.011 * fade + 1e-4);
      });
      node.visible = on && s > 1.5 && fade > 0;
      node.scale.setScalar((0.5 + smooth(1.6, 2.2, s) * 0.7 + rand(0.12)) * Math.max(fade, 0.01));
      const reach = on ? smooth(2.2, 2.55, s) : 0;
      main.visible = reach > 0 && fade > 0;
      main.between(apex, tip.lerpVectors(apex, target, reach), 0.03 * fade * rand(0.85, 1.1) + 1e-4);
      wu.uHeat.value = smooth(2.5, 3.2, s);
      if (s > 3.25 && !hit) {
        hit = true;
        ru.uAge.value = 0;
        debris.fire({ speed: 3.6, life: 5.5, a: hot(0xffc878, 0.9), b: hot(0xff4a12, 0.5) });
        embers.fire({ speed: 2.2, life: 3, a: hot(0xffe9b8, 0.8), b: hot(0xff6a14, 0.5) });
      }
      const after = s - 3.25;
      flash.visible = hit && after < 2.5;
      flash.scale.setScalar(hit ? 2 + 7 * Math.exp(-after * 2.2) : 1);
      flash.material.opacity = hit ? Math.exp(-after * 2) : 0;
      // the world is gone for a while, then the scene resets
      const back = smooth(10, 11.5, s);
      world.visible = !hit || back > 0;
      world.scale.setScalar(hit ? Math.max(back, 0.01) : 1);
      if (hit && back > 0) {
        wu.uHeat.value = 0;
      }
      ru.uAge.value += dt;
      ring.visible = ru.uAge.value < 7;
      debris.step(dt);
      embers.step(dt);
      if (s > 11.6) {
        shot = -1;
        wait = -3;
      }

      const lap = (t * 0.045) % 1;
      fighters.position.set(-5.5 + lap * 13, -1.35 + Math.sin(lap * 5) * 0.4, 5.2 - lap * 6);
      fighters.rotation.set(0, -1.2, Math.sin(lap * 9) * 0.25);

      const far = aspect < 1 ? 15 : 9.2;
      const a = 0.08 + Math.sin(t * 0.06) * 0.12 + pointer.x * 0.12;
      const jolt = hit && after < 0.8 ? (0.8 - after) * 0.05 : 0;
      camera.position.set(1 + Math.sin(a) * far + rand(-jolt, jolt), 0.5 + pointer.y * 0.6 + rand(-jolt, jolt), Math.cos(a) * far);
      camera.lookAt(aspect < 1 ? 0.6 : 1.5, 0.1, 0);
    },
  };
}
