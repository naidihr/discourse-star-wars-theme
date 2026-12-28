import * as THREE from "three";
import { NOISE, beam, burst, clamp01, glow, hot, lerp, part, rand, shader, smooth } from "../common.js";

const BLADE = 2.5;

function saber(hex) {
  const g = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: 0xc3c8d0, roughness: 0.28, metalness: 0.9 });
  const black = new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.6, metalness: 0.4 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xb58a3c, roughness: 0.35, metalness: 0.9 });
  const profile = [[0, -0.62], [0.062, -0.62], [0.075, -0.58], [0.075, -0.5], [0.06, -0.48], [0.06, -0.12], [0.078, -0.1], [0.078, 0.0], [0.05, 0.03], [0.05, 0.08], [0.085, 0.13], [0.07, 0.15], [0, 0.15]];
  part(g, new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 28), steel);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    part(g, new THREE.BoxGeometry(0.02, 0.32, 0.022), black, Math.cos(a) * 0.064, -0.3, Math.sin(a) * 0.064, 0, -a);
  }
  part(g, new THREE.BoxGeometry(0.05, 0.1, 0.04), brass, 0, -0.05, 0.085);
  const core = new THREE.Mesh(new THREE.CapsuleGeometry(0.032, 1, 6, 12), new THREE.MeshBasicMaterial({ color: hot(hex, 1).lerp(new THREE.Color(1, 1, 1), 0.94) }));
  const shell = beam(hex, 2.6);
  shell.geometry = new THREE.CylinderGeometry(0.052, 0.058, 1, 14, 1, true);
  g.add(core, shell);
  const lamp = new THREE.PointLight(hex, 0, 14, 1.6);
  lamp.position.y = 1.3;
  g.add(lamp);
  g.blade = (k) => {
    core.visible = shell.visible = k > 0.01;
    const len = BLADE * k;
    core.position.y = shell.position.y = 0.15 + len / 2;
    core.scale.y = len / 1.06;
    shell.scale.y = len + 0.03;
    lamp.intensity = k * (7 + rand(1));
  };
  return g;
}

// The smear of light left behind by a moving blade
function trail(hex) {
  const N = 22;
  const pos = new Float32Array(N * 6);
  const fade = new Float32Array(N * 2);
  const index = [];
  for (let i = 0; i < N; i++) {
    fade[i * 2] = fade[i * 2 + 1] = 1 - i / (N - 1);
    if (i < N - 1) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("fade", new THREE.BufferAttribute(fade, 1));
  g.setIndex(index);
  const m = new THREE.Mesh(
    g,
    shader({
      uniforms: { uC: { value: hot(hex, 0.42) } },
      vertexShader: `attribute float fade; varying float vF; void main(){ vF=fade; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `uniform vec3 uC; varying float vF; void main(){ gl_FragColor=vec4(uC*vF*vF*vF,1.); }`,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      transparent: true,
    })
  );
  m.frustumCulled = false;
  let age = 0;
  let ready = false;
  const lastA = new THREE.Vector3();
  const lastB = new THREE.Vector3();
  const p = new THREE.Vector3();
  m.push = (a, b, dt) => {
    // sampled at a fixed rate, so the smear is the same length on any screen
    age += dt;
    const first = !ready;
    const steps = ready ? Math.min(4, Math.floor(age / 0.008)) : N;
    ready = true;
    age %= 0.008;
    for (let s = 0; s < steps; s++) {
      pos.copyWithin(6, 0, (N - 1) * 6);
    }
    // fill the gap since the last frame evenly, so fast swings stay smooth
    const n = Math.max(1, steps);
    for (let s = 0; s < n; s++) {
      p.lerpVectors(a, lastA, first ? 0 : s / n).toArray(pos, s * 6);
      p.lerpVectors(b, lastB, first ? 0 : s / n).toArray(pos, s * 6 + 3);
    }
    lastA.copy(a);
    lastB.copy(b);
    g.attributes.position.needsUpdate = true;
  };
  return m;
}

// Two lightsabers trade blows over a polished floor. Action: strike.
export default function duel({ scene, camera, autoplay }) {
  camera.fov = 42;
  const COLORS = [0x2f7bff, 0xff1f18];

  const world = new THREE.Group();
  scene.add(world);
  const sabers = COLORS.map(saber);
  const trails = COLORS.map(trail);
  const mirror = COLORS.map(saber);
  const mirrorTrails = trails.map((t) => new THREE.Mesh(t.geometry, t.material));
  const under = new THREE.Group();
  under.scale.y = -1;
  mirrorTrails.forEach((m) => (m.frustumCulled = false));
  under.add(...mirror, ...mirrorTrails);
  world.add(...sabers, ...trails, under);
  mirror.forEach((m) => m.children.filter((c) => c.isLight).forEach((c) => m.remove(c)));

  const lights = [0, 1].map(() => new THREE.Vector3());
  const fu = { uTime: { value: 0 }, uA: { value: lights[0] }, uB: { value: lights[1] }, uCA: { value: new THREE.Color(COLORS[0]) }, uCB: { value: new THREE.Color(COLORS[1]) }, uOn: { value: 0 }, uHit: { value: 0 } };
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2),
    shader({
      uniforms: fu,
      vertexShader: `varying vec3 vW; void main(){ vW=(modelMatrix*vec4(position,1.)).xyz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `${NOISE} uniform vec3 uA,uB,uCA,uCB; uniform float uOn,uHit; varying vec3 vW;
        void main(){ vec2 g=abs(fract(vW.xz/2.4)-.5); float w=max(fwidth(vW.x),fwidth(vW.z))/2.4;
          float joint=smoothstep(.488-w,.496,max(g.x,g.y));
          float wear=.7+.5*fbm(vec3(vW.xz*1.3,2.));
          vec3 da=uA-vW, db=uB-vW;
          vec3 c=(uCA*1.3/(1.+dot(da,da)*dot(da,da)*.12)+uCB*1.3/(1.+dot(db,db)*dot(db,db)*.12))*uOn*wear*.2;
          c+=vec3(1.,.8,.6)*uHit*.12/(1.+dot(vW.xz,vW.xz)*.5);
          c*=1.-joint*.75;
          gl_FragColor=vec4(c,mix(.5,.9,joint)+.25*(wear-1.)); }`,
      transparent: true,
    })
  );
  floor.renderOrder = -1;
  // draw the reflection first, then the floor over it
  under.traverse((o) => (o.renderOrder = -2));
  scene.add(floor);

  // Smoky hall behind, lit by whichever blade is nearer
  const back = new THREE.Mesh(
    new THREE.PlaneGeometry(44, 20),
    shader({
      uniforms: fu,
      vertexShader: `varying vec3 vW; void main(){ vW=(modelMatrix*vec4(position,1.)).xyz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `${NOISE} uniform vec3 uA,uB,uCA,uCB; uniform float uTime,uOn,uHit; varying vec3 vW;
        void main(){ float s=fbm(vec3(vW.xy*.32+vec2(uTime*.05,-uTime*.03),uTime*.06)); s=smoothstep(.3,.85,s);
          float col=abs(fract(vW.x/5.5+.5)-.5); float pillar=smoothstep(.17,.19,col);
          vec2 da=uA.xy-vW.xy, db=uB.xy-vW.xy;
          vec3 c=(uCA*exp(-dot(da,da)*.16)*1.3+uCB*exp(-dot(db,db)*.16))*(.03+s*.24)*uOn;
          c+=vec3(1.,.85,.7)*uHit*exp(-dot(vW.xy-vec2(0.,1.8),vW.xy-vec2(0.,1.8))*.08)*(.02+s*.07);
          c*=.35+.65*pillar; c*=smoothstep(10.,3.,vW.y)*smoothstep(20.,9.,abs(vW.x));
          gl_FragColor=vec4(c+vec3(.003,.004,.007),1.); }`,
      depthWrite: false,
    })
  );
  back.position.set(0, 7, -6);
  back.renderOrder = -3;
  scene.add(back);
  scene.add(new THREE.HemisphereLight(0x8094b8, 0x101014, 0.7));
  const rim = new THREE.DirectionalLight(0xdfe8ff, 1.6);
  rim.position.set(0, 5, 4);
  scene.add(rim);

  const sparks = [0, 1, 2].map(() => {
    const b = burst(260, { size: 4, gravity: 5, drag: 1.4 });
    scene.add(b);
    return b;
  });
  const flash = glow(0xffe2b8, 1, 1.3);
  scene.add(flash);

  // Each blow: where the blades meet and the angle of each blade.
  // Angles are measured from upright, leaning towards the opponent.
  const BLOWS = [
    { c: [0, 2.35, 0], a: [0.62, 0.55], z: [0.15, -0.2], w: [-0.75, -0.5] },
    { c: [0.25, 1.55, 0.1], a: [1.25, 0.35], z: [-0.25, 0.3], w: [-0.2, -0.9] },
    { c: [-0.3, 2.6, 0], a: [0.3, 1.0], z: [0.3, 0.1], w: [-1.0, -0.35] },
    { c: [0.05, 1.35, 0.15], a: [1.5, 1.2], z: [0.3, -0.35], w: [0.1, -0.7] },
    { c: [0.1, 2.0, 0], a: [0.75, 0.75], z: [-0.2, 0.2], w: [-0.9, -0.95] },
  ];
  const REACH = [1.45, 1.35]; // hand to contact point
  const dir = new THREE.Vector3();
  const pose = [0, 1].map(() => ({ p: new THREE.Vector3(), a: 0, z: 0 }));
  const from = [0, 1].map((i) => ({ p: new THREE.Vector3(i ? 1.9 : -1.9, 1.1, 0), a: 0.15, z: 0 }));
  const aimed = (i, a, z) => dir.set((i ? -1 : 1) * Math.sin(a), Math.cos(a), z).normalize();

  let blow = 0;
  let clock = -1.9; // the blades ignite first
  let hold = 0.35;
  let landed = false;
  let resting = !autoplay; // on guard until told to strike
  let hit = 0;
  let round = 0;
  let lit = 0;
  const WIND = 0.72;
  const STRIKE = 0.2;
  const A = new THREE.Vector3();
  const B = new THREE.Vector3();
  const target = new THREE.Vector3();
  const windup = new THREE.Vector3();
  const look = new THREE.Vector3(0, 1.3, 0);

  return {
    label: "Strike",
    bloom: [0.55, 0.45, 0.22],
    action() {
      // cut short the hold or the guard, and swing now
      if (resting || landed || clock < 0) {
        this.nextBlow();
      }
      clock = Math.max(clock, WIND * 0.55);
    },
    holdPose() {
      pose.forEach((p, i) => {
        from[i].p.copy(p.p);
        from[i].a = p.a;
        from[i].z = p.z;
      });
      clock = 0;
      landed = false;
    },
    nextBlow() {
      this.holdPose();
      resting = false;
      blow = (blow + 1 + ((Math.random() * (BLOWS.length - 1)) | 0)) % BLOWS.length;
    },
    update(dt, t, pointer, aspect) {
      // slow motion for an instant after each impact
      const d = dt * (1 - 0.75 * clamp01(hit * 2 - 1));
      clock += d;
      hit = Math.max(0, hit - dt * 2.6);
      lit = clamp01(lit + dt * 1.5);
      const b = BLOWS[blow];

      for (let i = 0; i < 2; i++) {
        const s = i ? 1 : -1;
        aimed(i, b.a[i], b.z[i]);
        target.fromArray(b.c).addScaledVector(dir, -REACH[i]);
        windup.copy(target).add(A.set(s * 0.55, 0.28, 0.12 * s));
        const p = pose[i];
        if (resting) {
          const k = smooth(0, 1.4, clock);
          windup.set(s * 1.75, 1.1 + Math.sin(t * 0.9 + i * 2) * 0.05, 0);
          p.p.lerpVectors(from[i].p, windup, k);
          p.a = lerp(from[i].a, 0.2 + Math.sin(t * 0.6 + i * 1.7) * 0.08, k);
          p.z = lerp(from[i].z, Math.sin(t * 0.5 + i) * 0.08, k);
        } else if (clock < WIND) {
          const k = smooth(0, WIND, Math.max(clock, 0));
          p.p.lerpVectors(from[i].p, windup, k);
          p.a = lerp(from[i].a, b.w[i], k);
          p.z = lerp(from[i].z, b.z[i] * -1.4, k);
        } else {
          const k = clamp01((clock - WIND) / STRIKE);
          const e = k * k;
          p.p.lerpVectors(windup, target, e);
          p.a = lerp(b.w[i], b.a[i], e);
          p.z = lerp(b.z[i] * -1.4, b.z[i], e);
          if (k >= 1) {
            // blades locked: they grind and tremble
            p.p.x += rand(-0.012, 0.012);
            p.a += rand(-0.012, 0.012);
          }
        }
        aimed(i, p.a, p.z);
        for (const m of [sabers[i], mirror[i]]) {
          m.position.copy(p.p);
          m.quaternion.setFromUnitVectors(A.set(0, 1, 0), dir);
        }
        const k = smooth(0.15 + i * 0.35, 0.6 + i * 0.35, lit);
        sabers[i].blade(k);
        for (const c of [0, 1]) {
          // mirrored blade follows the real one
          const real = sabers[i].children.at(-3 + c);
          const copy = mirror[i].children.at(-2 + c);
          copy.position.copy(real.position);
          copy.scale.copy(real.scale);
          copy.visible = real.visible;
        }
        A.copy(p.p).addScaledVector(dir, 0.15);
        B.copy(p.p).addScaledVector(dir, 0.15 + BLADE * k);
        trails[i].push(A, B, d);
        lights[i].copy(p.p).addScaledVector(dir, 1.4);
      }

      if (!resting && !landed && clock >= WIND + STRIKE) {
        landed = true;
        hit = 1;
        hold = rand(0.25, 1.1);
        const s = sparks[round++ % sparks.length];
        s.position.fromArray(b.c);
        s.fire({ speed: 5.5, life: 1.3, a: hot(0xffe0a8, 1.4), b: hot(0xff7a20, 1), bias: new THREE.Vector3(0, 1, 0.8) });
        flash.position.fromArray(b.c);
      }
      if (landed && clock > WIND + STRIKE + hold) {
        if (autoplay) {
          this.nextBlow();
        } else {
          this.holdPose();
          resting = true;
        }
      }
      sparks.forEach((s) => s.step(dt));
      const grinding = landed && clock < WIND + STRIKE + hold;
      flash.visible = hit > 0 || grinding;
      flash.scale.setScalar(0.5 + hit * hit * 2.4 + rand(0.2));
      flash.material.opacity = Math.max(hit, 0.5);
      fu.uTime.value = t;
      fu.uOn.value = lit * rand(0.96, 1);
      fu.uHit.value = hit * hit + (grinding ? 0.12 : 0);

      const far = aspect < 1 ? 10.5 : 6.9;
      const a = Math.sin(t * 0.13) * 0.42 + pointer.x * 0.25;
      const j = hit * hit * 0.035;
      camera.position.set(Math.sin(a) * far + rand(-j, j), 1.9 + pointer.y * 0.35 + rand(-j, j), Math.cos(a) * far);
      camera.lookAt(look);
      back.position.x = -Math.sin(a) * 6;
      back.rotation.y = a;
    },
  };
}
