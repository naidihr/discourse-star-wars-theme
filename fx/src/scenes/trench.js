import * as THREE from "three";
import { NOISE, beam, burst, crossFighter, glow, hot, lerp, panelFighter, rand, starfield } from "../common.js";

// A fighter run along an armoured trench. Action: open fire.
export default function trench({ scene, camera, autoplay }) {
  camera.fov = 68;
  const L = 120;
  const CHUNKS = 3;
  const W = 11; // half width
  const H = 15; // depth of the trench
  const SPEED = 62;
  scene.fog = new THREE.Fog(0x070a11, 30, 250);
  const stars = starfield(1800);
  scene.add(stars);

  const plate = new THREE.MeshStandardMaterial({ color: 0x9aa3b0, roughness: 0.78, metalness: 0.25 });
  // Panel lines and patchy tone, fixed to each section so nothing swims
  plate.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vPlate; varying vec3 vFace;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPlate=(instanceMatrix*vec4(position,1.)).xyz; vFace=abs(normal);");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>
        ${NOISE} varying vec3 vPlate; varying vec3 vFace;
        vec2 panel(vec2 p,float k){ p*=k; float r=hash2(vec2(floor(p.y),k)); p.x=p.x*(.25+r*r*1.1)+r*9.; vec2 f=abs(fract(p)-.5);
          f.x*=step(.35,hash2(floor(p+vec2(.5,0.))+k*3.)); // leave some joints out
          float w=max(fwidth(p.x),fwidth(p.y)); float ok=1.-smoothstep(.2,.7,w);
          return vec2(smoothstep(.485-w*1.2,.495,max(f.x,f.y))*ok,(hash2(floor(p)+k)-.5)*ok); }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        vec2 q=vFace.x>.5?vPlate.zy:vFace.y>.5?vPlate.zx:vPlate.xy;
        vec2 p1=panel(q*vec2(.5,1.),.62), p2=panel(q*vec2(.6,1.),2.1);
        diffuseColor.rgb*=(1.+p1.y*.4+p2.y*.4)*(1.-p1.x*.42)*(1.-p2.x*.16)*(.75+.5*noise(vPlate*.35));
        diffuseColor.rgb*=mix(.45,1.,smoothstep(-.5,9.,vPlate.y));`);
  };
  const lamp = new THREE.MeshBasicMaterial({ color: hot(0xffd090, 1.5) });
  const lampBlue = new THREE.MeshBasicMaterial({ color: hot(0x6aaeff, 1.3) });
  const box = new THREE.BoxGeometry(1, 1, 1);
  const o = new THREE.Object3D();
  const shade = new THREE.Color();

  function fill(mesh, list) {
    list.forEach(([x, y, z, sx, sy, sz, c], i) => {
      o.position.set(x, y, z);
      o.scale.set(sx, sy, sz);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
      if (c !== undefined) {
        mesh.setColorAt(i, shade.setScalar(c));
      }
    });
    mesh.frustumCulled = false;
    return mesh;
  }

  const chunks = [];
  for (let k = 0; k < CHUNKS; k++) {
    const boxes = [
      [0, -1, -L / 2, W * 2 + 4, 2, L, 0.24],
      [-W - 30, H / 2 - 0.5, -L / 2, 60, H, L, 0.3],
      [W + 30, H / 2 - 0.5, -L / 2, 60, H, L, 0.3],
    ];
    const lamps = [];
    const blues = [];
    for (let i = 0; i < 190; i++) {
      const h = Math.pow(Math.random(), 2) * 1.1 + 0.08;
      boxes.push([rand(-W, W), h / 2, -rand(L), rand(0.5, 4), h, rand(0.6, 7), rand(0.16, 0.5)]);
    }
    for (const s of [-1, 1]) {
      for (let i = 0; i < 250; i++) {
        const d = Math.pow(Math.random(), 2.4) * 1.9 + 0.1;
        boxes.push([s * (W - d / 2), rand(0.2, H - 0.8), -rand(L), d, rand(0.3, 3), rand(0.5, 8), rand(0.2, 0.62)]);
      }
      for (let i = 0; i < 6; i++) {
        // buttresses, long pipes and ledges
        boxes.push([s * (W - 0.9), H / 2, -(i + 0.5) * (L / 6), 1.9, H, 1.5, 0.42]);
        boxes.push([s * (W - 0.35), rand(1, H - 2), -L / 2, 0.7, rand(0.12, 0.35), L, rand(0.25, 0.6)]);
      }
      for (let i = 0; i < 60; i++) {
        const h = rand(0.3, 3.4);
        boxes.push([s * (W + rand(1, 42)), H - 0.5 + h / 2, -rand(L), rand(1, 7), h, rand(1, 9), rand(0.2, 0.5)]);
      }
      for (let i = 0; i < 46; i++) {
        (Math.random() < 0.7 ? lamps : blues).push([s * (W - rand(0, 1.6)), rand(0.6, H - 1), -rand(L), 0.14, 0.1, rand(0.15, 1.1)]);
      }
      for (let i = 0; i < 12; i++) {
        blues.push([s * (W - 1.9), 0.35, -(i + 0.5) * (L / 12), 0.08, 0.08, 4]);
      }
    }
    // one bridge per section, well above the flight path
    const z = -rand(30, L - 30);
    boxes.push([0, H - 1.4, z, W * 2, 1.5, 3.4, 0.4], [0, H - 2.4, z, W * 2, 0.5, 1.4, 0.28], [rand(-5, 5), H - 0.3, z, 4, 1.4, 2.4, 0.5]);
    for (let i = -4; i <= 4; i++) {
      lamps.push([i * 2.2, H - 1.5, z + 1.74, 0.5, 0.12, 0.05]);
    }
    const g = new THREE.Group();
    g.add(
      fill(new THREE.InstancedMesh(box, plate, boxes.length), boxes),
      fill(new THREE.InstancedMesh(box, lamp, lamps.length), lamps),
      fill(new THREE.InstancedMesh(box, lampBlue, blues.length), blues)
    );
    scene.add(g);
    chunks.push(g);
  }

  const key = new THREE.DirectionalLight(0xe4ecff, 4.2);
  key.position.set(-6, 9, 5);
  scene.add(key, new THREE.HemisphereLight(0x7f9cc8, 0x1a1410, 1.2));
  const boltLight = new THREE.PointLight(0x4dff7a, 0, 45, 1.4);
  scene.add(boltLight);

  const hero = crossFighter();
  hero.scale.setScalar(0.62);
  scene.add(hero);
  const enemies = [0, 1].map((i) => {
    const e = panelFighter();
    e.scale.setScalar(0.85);
    e.off = i ? 2.2 : -2.2;
    scene.add(e);
    return e;
  });
  const sparks = burst(500, { size: 9, drag: 1.6 });
  const boom = glow(0xffa04a, 1, 1.5);
  scene.add(sparks, boom);

  const bolts = Array.from({ length: 26 }, (_, i) => {
    const red = i < 14;
    const b = beam(red ? 0xff3a28 : 0x35ff66, 2.6);
    b.red = red;
    b.visible = false;
    b.head = new THREE.Vector3();
    b.vel = new THREE.Vector3();
    b.life = 0;
    scene.add(b);
    return b;
  });
  const tail = new THREE.Vector3();
  function shoot(red, from, vel) {
    const b = bolts.find((x) => x.red === red && x.life <= 0);
    if (b) {
      b.head.copy(from);
      b.vel.copy(vel);
      b.life = 1.6;
    }
  }

  let travel = 0;
  let volley = 0;
  let gap = 0;
  let next = 2;
  let green = 1;
  let struck = 9;
  let enemyZ = -70;
  const p = new THREE.Vector3();
  const aim = new THREE.Vector3();
  const path = (t) => [Math.sin(t * 0.62) * 4.2 + Math.sin(t * 1.37) * 1.4, 4.7 + Math.sin(t * 0.83) * 1.5 + Math.sin(t * 1.7) * 0.4];

  return {
    label: "Open fire",
    bloom: [0.32, 0.4, 0.95],
    action() {
      volley = 8;
    },
    update(dt, t, pointer, aspect) {
      stars.material.uniforms.uTime.value = t;
      travel += dt * SPEED;
      chunks.forEach((c, i) => {
        c.position.z = ((i * -L + travel + L) % (CHUNKS * L) + CHUNKS * L) % (CHUNKS * L) - (CHUNKS - 1) * L + 20;
      });

      const [x, y] = path(t);
      const [nx] = path(t + 0.12);
      hero.position.set(x + pointer.x * 1.5, y + pointer.y, -9);
      hero.rotation.set(Math.cos(t * 0.83) * 0.09, -(nx - x) * 0.18, -(nx - x) * 0.95);

      // the pair ahead are chased until they are hit, then replaced
      enemyZ += dt * (struck < 2.5 ? 0 : 5);
      if (enemyZ > -46) {
        enemyZ = -46;
      }
      const [ex, ey] = path(t + 0.75);
      enemies.forEach((e, i) => {
        e.position.set(ex + e.off, ey + 1.6 + Math.sin(t * 2 + i * 2) * 0.5, enemyZ - i * 5);
        e.rotation.z = -(path(t + 0.87)[0] - ex) * 0.9;
        e.visible = !(e.hit && struck < 6);
        if (struck >= 6) {
          e.hit = false;
        }
      });
      struck += dt;

      next -= dt;
      if (autoplay && next < 0) {
        volley = 8;
        next = rand(3.5, 5.5);
      }
      gap -= dt;
      if (volley > 0 && gap <= 0) {
        gap = 0.13;
        const mark = enemies.find((e) => !e.hit) || enemies[0];
        for (const k of volley % 2 ? [0, 3] : [1, 2]) {
          hero.tips[k].getWorldPosition(p);
          aim.copy(mark.position).sub(p).normalize().multiplyScalar(150);
          shoot(true, p, aim);
        }
        volley--;
        if (volley === 0 && !mark.hit && enemyZ > -75 && struck > 3) {
          mark.hit = true;
          struck = 0;
          sparks.position.copy(mark.position);
          boom.position.copy(mark.position);
          sparks.fire({ speed: 14, life: 1.5, a: hot(0xffd890, 1.6), b: hot(0xff4a10, 0.8), bias: new THREE.Vector3(0, 1, 6) });
          mark.visible = false;
        }
      }
      sparks.position.z += dt * SPEED * 0.45;
      sparks.step(dt);
      boom.position.z += dt * SPEED * 0.45;
      boom.visible = struck < 1;
      boom.scale.setScalar(4 + struck * 7);
      boom.material.opacity = Math.max(0, 1 - struck) ** 2;

      // turbolasers from the walls and rim
      green -= dt;
      if (autoplay && green < 0) {
        green = rand(0.18, 0.75);
        const s = Math.random() < 0.5 ? -1 : 1;
        p.set(s * rand(W * 0.7, W), rand(7, H + 1), -170);
        aim.set(hero.position.x + rand(-6, 6), hero.position.y + rand(-1, 7), 0).sub(p).normalize().multiplyScalar(175);
        shoot(false, p, aim);
      }
      let near = null;
      for (const b of bolts) {
        b.life -= dt;
        b.head.addScaledVector(b.vel, dt);
        b.visible = b.life > 0 && b.head.z < 4;
        if (b.visible) {
          tail.copy(b.vel).normalize().multiplyScalar(b.red ? -3.2 : -7);
          tail.add(b.head);
          b.between(tail, b.head, b.red ? 0.045 : 0.075);
          if (!b.red && (!near || b.head.z > near.head.z)) {
            near = b;
          }
        }
      }
      boltLight.intensity = near ? 26 : 0;
      if (near) {
        boltLight.position.copy(near.head);
      }

      camera.position.x = lerp(camera.position.x, hero.position.x * 0.72, 1 - Math.exp(-dt * 3));
      camera.position.y = lerp(camera.position.y, hero.position.y + 1.75, 1 - Math.exp(-dt * 3));
      camera.position.z = aspect < 1 ? 1.5 : 0;
      camera.rotation.set(-0.075, 0, hero.rotation.z * 0.22 + rand(-0.0012, 0.0012));
    },
  };
}
