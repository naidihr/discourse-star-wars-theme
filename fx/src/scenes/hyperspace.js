import * as THREE from "three";
import { NOISE, clamp01, glow, rand, shader, smooth } from "../common.js";

// Stars stretch into streaks, a flash, then the swirling blue tunnel.
// Follows `jump` (true / false); with autoplay it cycles by itself.
export default function hyperspace({ scene, camera, autoplay }) {
  const LENGTH = 220;
  const COUNT = 2000;
  camera.fov = 75;

  const strip = new THREE.PlaneGeometry(1, 1, 1, 1);
  const g = new THREE.InstancedBufferGeometry();
  g.index = strip.index;
  g.setAttribute("position", strip.attributes.position);
  const place = new Float32Array(COUNT * 4);
  const tint = new Float32Array(COUNT * 3);
  const c = new THREE.Color();
  for (let i = 0; i < COUNT; i++) {
    place.set([rand(Math.PI * 2), 2.5 + Math.pow(Math.random(), 0.62) * 150, Math.random(), rand(0.5, 1.4)], i * 4);
    c.setHSL(rand(0.55, 0.64), rand(0.2, 0.9), rand(0.62, 0.95)).toArray(tint, i * 3);
  }
  g.setAttribute("place", new THREE.InstancedBufferAttribute(place, 4));
  g.setAttribute("tint", new THREE.InstancedBufferAttribute(tint, 3));
  g.instanceCount = COUNT;

  const su = { uTravel: { value: 0 }, uTail: { value: 0 }, uFade: { value: 1 }, uLength: { value: LENGTH } };
  const streaks = new THREE.Mesh(
    g,
    shader({
      uniforms: su,
      vertexShader: `attribute vec4 place; attribute vec3 tint; uniform float uTravel,uTail,uLength;
        varying vec3 vC; varying vec2 vP; varying float vFar;
        void main(){ float w=.1*place.w; float head=mod(place.z*uLength+uTravel,uLength)-uLength;
          vec2 dir=vec2(cos(place.x),sin(place.x));
          float t=position.y+.5; float z=min(head-(1.-t)*(uTail*(.6+place.w*.5)),-.2);
          w*=max(1.,-z*.05); // distant stars never get thinner than a pixel or two
          vec2 xy=dir*place.y+vec2(-dir.y,dir.x)*position.x*w;
          vec4 mv=modelViewMatrix*vec4(xy,z,1.);
          // while still, stars are small round dots facing the viewer
          mv.xy+=dir*(position.y)*w*(1.-smoothstep(0.,2.,uTail));
          vC=tint; vP=vec2(position.x*2.,t); vFar=smoothstep(-uLength,-uLength*.55,z);
          gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `uniform float uTail,uFade; varying vec3 vC; varying vec2 vP; varying float vFar;
        void main(){ float side=1.-vP.x*vP.x; float s=smoothstep(0.,2.,uTail);
          float dotA=smoothstep(1.,.1,length(vec2(vP.x,vP.y*2.-1.)));
          float a=mix(dotA,side*pow(vP.y,1.6),s);
          gl_FragColor=vec4(mix(vC*mix(vec3(1.),vec3(.35,.6,1.),s),vec3(1.),s*vP.y*vP.y*.55)*a*mix(1.,vFar,s)*uFade*mix(1.3,.95,s),1.); }`,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      side: THREE.DoubleSide,
    })
  );
  streaks.frustumCulled = false;
  scene.add(streaks);

  const tu = { uTime: { value: 0 }, uOn: { value: 0 } };
  const tunnel = new THREE.Mesh(
    new THREE.CylinderGeometry(9, 9, 260, 96, 1, true).rotateX(Math.PI / 2).translate(0, 0, -128),
    shader({
      uniforms: tu,
      vertexShader: `varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `${NOISE} varying vec3 vP; uniform float uTime,uOn;
        void main(){ float depth=-vP.z; float a=atan(vP.y,vP.x)+depth*.012+uTime*.22;
          vec2 r=vec2(cos(a),sin(a));
          float z=depth*.035+uTime*2.6;
          float n=fbm(vec3(r*2.6,z*.8));
          float wisps=fbm(vec3(r*7.+n*1.6,z*1.5+n));
          float fine=noise(vec3(r*26.,z*1.1));
          float b=smoothstep(.40,.86,wisps*.72+n*.40);
          vec3 col=mix(vec3(.004,.02,.10),vec3(.03,.22,.85),b);
          col+=vec3(.35,.66,1.)*pow(b,3.)*.55;
          col+=vec3(.5,.75,1.)*pow(fine,6.)*b*.9;
          float far=smoothstep(40.,235.,depth);
          col=mix(col,vec3(.5,.76,1.)*1.05,far*far*far);
          col*=.55+.45*smoothstep(0.,26.,depth);
          gl_FragColor=vec4(col*uOn,uOn); }`,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
    })
  );
  scene.add(tunnel);

  const end = new THREE.Mesh(
    new THREE.CircleGeometry(9.2, 48).translate(0, 0, -257),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 0.76, 1).multiplyScalar(1.05), transparent: true, depthWrite: false })
  );
  scene.add(end);
  const core = glow(0xbfe0ff, 60, 0.7);
  core.position.z = -200;
  scene.add(core);
  const flash = glow(0xdcecff, 60, 2);
  flash.position.z = -8;
  scene.add(flash);

  let jump = false;
  let phase = 0; // 0 = still, 1 = in the tunnel
  let clock = 0;
  let boom = 0;

  return {
    label: "Jump to lightspeed",
    bloom: [0.28, 0.5, 0.75],
    setJump(on) {
      jump = on;
      clock = 0;
    },
    action() {
      this.setJump(!jump);
    },
    get jumping() {
      return jump;
    },
    update(dt, t, pointer) {
      clock += dt;
      if (autoplay && clock > (jump ? 9 : 2.6)) {
        this.setJump(!jump);
      }
      const before = phase;
      phase = clamp01(phase + (jump ? dt / 2.1 : -dt / 0.8));
      if ((before < 0.86 && phase >= 0.86) || (before > 0.5 && phase <= 0.5 && !jump)) {
        boom = 1;
      }
      boom = Math.max(0, boom - dt * 1.9);
      const pull = Math.pow(smooth(0, 0.9, phase), 3);
      su.uTravel.value += dt * (0.8 + pull * 150);
      su.uTail.value = pull * 95;
      su.uFade.value = 1 - smooth(0.86, 1, phase) * 0.86;
      const inside = smooth(0.84, 1, phase);
      tu.uOn.value = inside;
      tunnel.visible = inside > 0;
      tu.uTime.value = t;
      end.material.opacity = inside;
      end.visible = inside > 0;
      core.material.opacity = pull * 0.35 + inside * 0.5;
      flash.material.opacity = boom * boom;
      const shake = pull * (1 - inside) * 0.05 + inside * 0.012;
      camera.position.set(rand(-shake, shake), rand(-shake, shake), 0);
      camera.rotation.set(pointer.y * 0.06 + Math.sin(t * 0.7) * 0.02 * inside, -pointer.x * 0.08, Math.sin(t * 0.35) * 0.09 * inside);
    },
  };
}
