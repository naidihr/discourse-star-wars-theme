import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import duel from "./scenes/duel.js";
import hyperspace from "./scenes/hyperspace.js";
import station from "./scenes/station.js";
import suns from "./scenes/suns.js";
import trench from "./scenes/trench.js";

// A stray highlight can overflow to infinity, and the glow would then spread
// it into a white flash across the screen. Cap every pixel first.
const LIMIT = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
    float cap(float x){ return x>0.?min(x,8.):0.; } // also turns NaN into 0
    void main(){ vec4 c=texture2D(tDiffuse,vUv); gl_FragColor=vec4(cap(c.r),cap(c.g),cap(c.b),1.); }`,
};

const SCENES = { hyperspace, station, trench, suns, duel };

/*
 * const fx = StarWarsFX.create(canvas, { scene, autoplay, pointer, maxPixelRatio });
 * fx.show("trench")  switch scene
 * fx.action()        fire / jump / strike / nightfall
 * fx.setJump(on)     hyperspace only
 * fx.pause(), fx.play(), fx.destroy()
 *
 * Throws if the browser has no WebGL, so callers can keep a fallback.
 */
function create(canvas, options = {}) {
  const { autoplay = true, maxPixelRatio = 1.75 } = options;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.setClearColor(0x000000, 1);

  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  const renderPass = new RenderPass(new THREE.Scene(), new THREE.PerspectiveCamera());
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.5, 0.5, 0.8);
  composer.addPass(renderPass);
  const limit = new ShaderPass(LIMIT);
  composer.addPass(limit);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const pointer = { x: 0, y: 0 };
  const wanted = { x: 0, y: 0 };
  let current = null;
  let name = null;
  let width = 0;
  let height = 0;
  let ratio = Math.min(window.devicePixelRatio || 1, maxPixelRatio);
  let frame = 0;
  let last = 0;
  let time = 0;
  let playing = false;
  let destroyed = false;
  let slow = 0;
  let measured = 0;

  function resize(force) {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    if (!force && w === width && h === height) {
      return;
    }
    width = w;
    height = h;
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(ratio);
    composer.setSize(w, h);
  }

  function clear() {
    current?.scene.traverse((o) => {
      if (o.isInstancedMesh) {
        o.dispose();
      }
      o.geometry?.dispose();
      [].concat(o.material || []).forEach((m) => m.dispose());
    });
    current = null;
  }

  function show(next) {
    if (!SCENES[next]) {
      throw new Error(`StarWarsFX: no scene called ${next}`);
    }
    clear();
    name = next;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 2000);
    current = { scene, camera, fx: SCENES[next]({ scene, camera, autoplay }) };
    renderPass.scene = scene;
    renderPass.camera = camera;
    [bloom.strength, bloom.radius, bloom.threshold] = current.fx.bloom;
    measured = slow = 0;
    draw(1 / 60);
  }

  function draw(dt) {
    resize();
    const { camera, fx } = current;
    const aspect = width / height;
    if (camera.aspect !== aspect) {
      camera.aspect = aspect;
    }
    pointer.x += (wanted.x - pointer.x) * Math.min(1, dt * 3);
    pointer.y += (wanted.y - pointer.y) * Math.min(1, dt * 3);
    time += dt;
    fx.update(dt, time, pointer, aspect);
    camera.updateProjectionMatrix();
    composer.render(dt);
  }

  function loop(now) {
    frame = requestAnimationFrame(loop);
    const dt = (now - last) / 1000;
    last = now;
    draw(Math.min(dt, 0.05));
    // Drop the resolution on devices that can't keep up
    if (dt < 0.5) {
      measured++;
      slow += dt > 0.026 ? 1 : 0;
      if (measured >= 60) {
        if (slow > 35 && ratio > 0.75) {
          ratio = Math.max(0.75, ratio * 0.75);
          resize(true);
        }
        measured = slow = 0;
      }
    }
  }

  function start() {
    if (playing && !frame && !document.hidden && !destroyed) {
      last = performance.now();
      frame = requestAnimationFrame(loop);
    }
  }
  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
  }
  const onVisible = () => (document.hidden ? stop() : start());
  const onMove = (e) => {
    wanted.x = (e.clientX / window.innerWidth) * 2 - 1;
    wanted.y = 1 - (e.clientY / window.innerHeight) * 2;
  };
  document.addEventListener("visibilitychange", onVisible);
  if (options.pointer !== false) {
    window.addEventListener("pointermove", onMove, { passive: true });
  }

  const api = {
    show,
    action: () => current.fx.action(),
    setJump: (on) => current.fx.setJump?.(on),
    get scene() {
      return name;
    },
    get label() {
      return current.fx.label;
    },
    get playing() {
      return playing;
    },
    play() {
      playing = true;
      start();
    },
    pause() {
      playing = false;
      stop();
    },
    // Advance by hand, for stills
    step(seconds, dt = 1 / 30) {
      for (let s = 0; s < seconds - dt; s += dt) {
        time += dt;
        current.fx.update(dt, time, pointer, width / height);
      }
      draw(dt);
    },
    destroy() {
      destroyed = true;
      stop();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pointermove", onMove);
      clear();
      limit.dispose();
      bloom.dispose();
      composer.dispose();
      renderer.dispose();
    },
  };
  try {
    show(options.scene || "hyperspace");
  } catch (e) {
    api.destroy();
    throw e;
  }
  return api;
}

window.StarWarsFX = { create, scenes: Object.keys(SCENES) };
