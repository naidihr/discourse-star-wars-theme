import * as THREE from "three";
import { NOISE, clamp01, lerp, part, shader, smooth, starfield } from "../common.js";

// Two suns going down over a dune sea. Action: bring on nightfall.
export default function suns({ scene, camera, autoplay }) {
  camera.fov = 42;
  const uniforms = {
    uTime: { value: 0 },
    uA: { value: new THREE.Vector3() },
    uB: { value: new THREE.Vector3() },
    uNight: { value: 0 },
  };
  const SKY = /* glsl */ `
    uniform vec3 uA,uB; uniform float uTime,uNight;
    vec3 sky(vec3 d){
      float h=max(d.y,0.);
      vec3 day=mix(vec3(1.,.42,.13),vec3(.72,.27,.20),smoothstep(0.,.13,h));
      day=mix(day,vec3(.24,.17,.33),smoothstep(.08,.36,h));
      day=mix(day,vec3(.045,.07,.20),smoothstep(.28,.8,h));
      vec3 night=mix(vec3(.085,.055,.13),vec3(.006,.010,.03),smoothstep(0.,.4,h));
      vec3 c=mix(day*.78,night,uNight);
      float up=1.-uNight*.92;
      float a=max(dot(d,uA),0.), b=max(dot(d,uB),0.);
      c+=(vec3(1.,.55,.2)*(pow(a,24.)*.28+pow(a,420.)*.5)+vec3(1.,.28,.12)*(pow(b,40.)*.2+pow(b,700.)*.45))*up;
      return c;
    }`;

  scene.add(
    new THREE.Mesh(
      new THREE.SphereGeometry(900, 48, 32),
      shader({
        uniforms,
        vertexShader: `varying vec3 vD; void main(){ vD=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
        fragmentShader: `${NOISE}${SKY} varying vec3 vD;
          void main(){ vec3 d=normalize(vD); vec3 c=sky(d);
            // heat shimmer makes the edges of the suns waver near the ground
            float w=(noise(vec3(d.x*30.,d.y*260.-uTime*1.4,uTime*.4))-.5)*.0032*smoothstep(.22,0.,d.y);
            vec3 q=normalize(d+vec3(w,0,0));
            float e=.0011;
            float ra=acos(min(dot(q,uA),1.)), rb=acos(min(dot(q,uB),1.));
            float haze=smoothstep(-.02,.10,d.y);
            c=mix(c,mix(vec3(1.35,.62,.18),vec3(1.7,1.3,.72),haze),smoothstep(.052+e,.052-e,ra));
            c=mix(c,mix(vec3(.95,.13,.03),vec3(1.0,.17,.035),haze),smoothstep(.037+e,.037-e,rb));
            // thin bands of cloud, lit from below
            float cl=smoothstep(.52,.78,fbm(vec3(d.x*3.+uTime*.004,d.y*34.,1.5)))*smoothstep(.015,.07,d.y)*smoothstep(.36,.12,d.y);
            c=mix(c,mix(vec3(.62,.19,.16),vec3(.05,.04,.09),uNight)+c*.25,cl*.62);
            gl_FragColor=vec4(c,1.); }`,
        side: THREE.BackSide,
        depthWrite: false,
      })
    )
  );
  const stars = starfield(2200, 700);
  scene.add(stars);

  // Dunes, displaced on the graphics card
  const DUNE = /* glsl */ `
    float ridge(float x){ x=fract(x); return x<.72?smoothstep(0.,1.,x/.72):1.-smoothstep(0.,1.,(x-.72)/.28); }
    float dune(vec2 p){
      float w=noise(vec3(p*.018,1.))*5.+noise(vec3(p*.055,4.))*.9;
      float big=ridge(p.x*.012+p.y*.017+w*.55)*7.*noise(vec3(p*.011,8.));
      float mid=ridge(p.x*.05-p.y*.028+w)*1.15*noise(vec3(p*.03,3.));
      float flat_=smoothstep(8.,46.,length(p-vec2(0.,-6.)));
      return (big+mid)*flat_+noise(vec3(p*.09,2.))*.25;
    }`;
  const ground = new THREE.PlaneGeometry(1, 1, 260, 260).rotateX(-Math.PI / 2);
  scene.add(
    new THREE.Mesh(
      ground,
      shader({
        uniforms,
        vertexShader: `${NOISE}${DUNE} varying vec3 vW;
          void main(){ // finer triangles near the viewer
            vec2 g=position.xz*2.; vec2 p=vec2(sign(g.x)*pow(abs(g.x),1.8)*420., 26.-pow(.5-position.z,2.1)*620.);
            vW=vec3(p.x,dune(p),p.y); gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.); }`,
        fragmentShader: `${NOISE}${DUNE}${SKY} varying vec3 vW;
          void main(){ vec2 p=vW.xz; float dist=length(vW-cameraPosition); float e=.12+dist*.006;
            float h=dune(p);
            vec3 n=normalize(vec3(h-dune(p+vec2(e,0)),e,h-dune(p+vec2(0,e))));
            float near=smoothstep(70.,8.,dist);
            float w=noise(vec3(p*.22,6.))*5.;
            float rip=cos(p.y*5.+p.x*1.7+w*3.4+noise(vec3(p*.7,3.))*2.5)*near*.065*noise(vec3(p*.35,9.))*1.7; n=normalize(n+vec3(rip*.35,0.,rip));
            vec3 V=normalize(cameraPosition-vW);
            float la=max(dot(n,normalize(uA+vec3(0,.10,0))),0.), lb=max(dot(n,normalize(uB+vec3(0,.10,0))),0.);
            float up=1.-uNight;
            vec3 sand=vec3(.60,.33,.17)*(.9+.2*noise(vec3(p*3.,1.)));
            vec3 c=sand*(vec3(1.,.55,.26)*la*1.7+vec3(1.,.30,.16)*lb*.9)*up;
            c+=sand*mix(vec3(.20,.13,.25),vec3(.035,.045,.10),uNight)*(.55+.45*n.y);
            // glancing light catches the crests
            c+=vec3(1.,.5,.2)*pow(max(dot(reflect(-V,n),uA),0.),14.)*.35*up;
            float glint=step(.9991,hash2(floor(p*38.)))*near*max(dot(reflect(-V,n),uA),0.); c+=vec3(1.,.8,.5)*glint*up;
            vec3 dir=normalize(vW-cameraPosition);
            c=mix(c,sky(normalize(vec3(dir.x,.012,dir.z)))*.92,1.-exp(-pow(dist/230.,1.6)));
            gl_FragColor=vec4(c,1.); }`,
      })
    )
  );
  scene.children.at(-1).frustumCulled = false;

  // Homestead, moisture masts and a lone figure, all seen against the light
  const dark = new THREE.MeshStandardMaterial({ color: 0x4d3326, roughness: 1 });
  const cloth = new THREE.MeshStandardMaterial({ color: 0x8f7355, roughness: 1 });
  const light = new THREE.DirectionalLight(0xff9a50, 2.6);
  const fill = new THREE.HemisphereLight(0x8a6a90, 0x6a3c28, 1.9);
  scene.add(light, fill);

  const home = new THREE.Group();
  part(home, new THREE.SphereGeometry(2.5, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), dark).scale.y = 0.95;
  part(home, new THREE.BoxGeometry(1.3, 1.7, 1.6), dark, 0, 0.8, 2.0);
  part(home, new THREE.CylinderGeometry(0.65, 0.65, 1.6, 20, 1, false, 0, Math.PI), dark, 0, 1.65, 2.0, Math.PI / 2, 0, Math.PI / 2);
  part(home, new THREE.CylinderGeometry(0.16, 0.2, 0.9, 8), dark, -1, 2, 0);
  const door = part(home, new THREE.PlaneGeometry(0.7, 1.2), new THREE.MeshBasicMaterial({ color: 0xffb45c }), 0, 0.62, 2.815);
  home.position.set(9.5, 0, -22);
  scene.add(home);

  function mast(x, z, s) {
    const m = new THREE.Group();
    part(m, new THREE.CylinderGeometry(0.07, 0.16, 5, 8), dark, 0, 2.5, 0);
    part(m, new THREE.CylinderGeometry(0.3, 0.3, 0.9, 10), dark, 0, 1.3, 0);
    part(m, new THREE.CylinderGeometry(0.22, 0.3, 0.7, 10), dark, 0, 2.6, 0);
    for (const y of [3.4, 3.8, 4.2]) {
      part(m, new THREE.CylinderGeometry(0.34, 0.34, 0.09, 12), dark, 0, y, 0);
    }
    part(m, new THREE.BoxGeometry(1.1, 0.07, 0.07), dark, 0, 4.6, 0);
    part(m, new THREE.CylinderGeometry(0.02, 0.03, 1.4, 5), dark, 0, 5.6, 0);
    m.position.set(x, -0.1, z);
    m.scale.setScalar(s);
    scene.add(m);
  }
  mast(-9, -38, 1);
  mast(-15, -44, 1.05);
  mast(16.5, -30, 0.95);
  mast(-27, -62, 1.1);

  const person = new THREE.Group();
  // boots, a wind-blown tunic, sash, arms, neck and a mop of hair
  part(person, new THREE.CapsuleGeometry(0.062, 0.5, 4, 10), dark, -0.09, 0.32, 0, 0, 0, -0.04);
  part(person, new THREE.CapsuleGeometry(0.062, 0.5, 4, 10), dark, 0.12, 0.32, 0.05, -0.08, 0, 0.1);
  const tunic = [[0.2, 0.56], [0.205, 0.66], [0.165, 0.9], [0.14, 1.03], [0.165, 1.2], [0.195, 1.36], [0.17, 1.43], [0.07, 1.48], [0, 1.49]];
  part(person, new THREE.LatheGeometry(tunic.map(([x, y]) => new THREE.Vector2(x, y)), 24), cloth).scale.z = 0.72;
  part(person, new THREE.CylinderGeometry(0.148, 0.152, 0.07, 20), dark, 0, 1.02, 0).scale.z = 0.76;
  part(person, new THREE.CapsuleGeometry(0.048, 0.5, 4, 8), cloth, -0.215, 1.12, 0.02, 0.05, 0, -0.1);
  part(person, new THREE.CapsuleGeometry(0.05, 0.24, 4, 8), cloth, 0.225, 1.24, 0, 0, 0, 0.18);
  part(person, new THREE.CapsuleGeometry(0.044, 0.22, 4, 8), cloth, 0.215, 1.02, -0.05, 0.35, 0, -0.28);
  part(person, new THREE.CylinderGeometry(0.05, 0.06, 0.12, 10), cloth, 0, 1.51, 0);
  part(person, new THREE.SphereGeometry(0.1, 18, 14), cloth, 0, 1.63, 0).scale.y = 1.2;
  part(person, new THREE.SphereGeometry(0.122, 18, 14), dark, 0.005, 1.665, 0.025).scale.set(1, 1.02, 1.05);
  person.position.set(-2.1, 0.08, -4.5);
  scene.add(person);

  // Wind-blown dust
  const N = 420;
  const seeds = new Float32Array(N * 3).map(() => Math.random());
  const dg = new THREE.BufferGeometry();
  dg.setAttribute("position", new THREE.BufferAttribute(seeds, 3));
  const dust = new THREE.Points(
    dg,
    shader({
      uniforms,
      vertexShader: `uniform float uTime; varying float vA; void main(){ vec3 s=position;
        vec3 p=vec3(mod(s.x*50.+uTime*(1.6+s.z*2.4),50.)-25.,.1+s.y*s.y*3.4+sin(uTime+s.x*20.)*.15,3.-s.z*32.);
        vec4 mv=modelViewMatrix*vec4(p,1.); gl_Position=projectionMatrix*mv; gl_PointSize=clamp(26./-mv.z,1.,5.); vA=.10+.3*s.x; }`,
      fragmentShader: `uniform float uNight; varying float vA; void main(){ float d=length(gl_PointCoord-.5);
        gl_FragColor=vec4(vec3(1.,.55,.28)*smoothstep(.5,0.,d)*vA*(1.-uNight*.9),1.); }`,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    })
  );
  dust.frustumCulled = false;
  scene.add(dust);

  let dusk = 0;
  let goal = 0;
  let clock = 0;
  return {
    label: "Nightfall",
    bloom: [0.3, 0.6, 1.0],
    action() {
      goal = goal ? 0 : 1;
      clock = 0;
    },
    update(dt, t, pointer, aspect) {
      clock += dt;
      if (autoplay && clock > (goal ? 16 : 9)) {
        this.action();
      }
      dusk = clamp01(dusk + Math.sign(goal - dusk) * Math.min(dt / 9, Math.abs(goal - dusk)));
      const s = smooth(0, 1, dusk);
      const shift = aspect < 1 ? 0.11 : 0;
      uniforms.uTime.value = t;
      uniforms.uA.value.set(-0.03 - shift - s * 0.03, lerp(0.125, -0.1, s), -1).normalize();
      uniforms.uB.value.set(0.128 - shift - s * 0.03, lerp(0.1, -0.14, s), -1).normalize();
      const night = smooth(0.35, 1, dusk);
      uniforms.uNight.value = night;
      stars.material.uniforms.uTime.value = t;
      stars.material.uniforms.uFade.value = night;
      light.position.copy(uniforms.uA.value).setY(0.25);
      light.intensity = 2.6 * (1 - night);
      fill.intensity = lerp(1.9, 0.5, night);
      door.material.color.setHex(0xffb45c).multiplyScalar(0.7 + night * 1.6);
      camera.position.set(Math.sin(t * 0.05) * 0.7 + pointer.x * 0.5, 1.75 + pointer.y * 0.2, aspect < 1 ? 7 : 4.5);
      camera.lookAt(camera.position.x * 0.4 + (aspect < 1 ? -0.8 : 0), 2.5, -14);
    },
  };
}
