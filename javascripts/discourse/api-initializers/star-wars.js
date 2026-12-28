import { apiInitializer } from "discourse/lib/api";

/*
 * Star Wars theme
 *
 * - Opening crawl on the FAQ / Guidelines page
 * - "Jedi Masters" / "Jedi Knights" lightsaber bars on the About page
 * - Iris wipe on the Privacy page, linear wipe on the Terms page
 * - A random film-style transition on topic lists, categories and tags
 * - Starfield background with a Hyperspace button
 * - Optional 3D scenes (three.js), built from the fx folder
 *
 * Rewritten in plain JavaScript (no jQuery) for current Discourse, which no
 * longer runs <script type="text/discourse-plugin"> blocks.
 */

const STATIC_CONTENT = '[itemprop="mainContentOfPage"]';
const CRAWL_PAGES = ["body.static-faq", "body.static-guidelines"];
// Timings, in milliseconds from the start of the sequence
const INTRO_FADE_OUT = 4400; // "A long time ago..." starts fading
const LOGO_AT = 5500; // logo appears on the opening chord
const CRAWL_AT = 8500; // text starts rising while the logo is still receding

// The music's opening chord is 8.8s into the track. Starting the track this
// far in lands the chord on the logo.
const MUSIC_OFFSET = 8.8 - LOGO_AT / 1000;

// Crawl speed along the tilted text plane, as a fraction of screen height per
// second. Long pages speed up so the crawl ends before the music does.
const CRAWL_SPEED = 0.07;
const CRAWL_MAX_SECONDS = 76;

// Tilt of the text plane, and how far down the screen (as a fraction of its
// height) the last line has faded out when the jump to hyperspace begins
const CRAWL_TILT = 60;
const CRAWL_END_AT = 0.36;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

let timers = [];
let crawlFrame = null;

function later(fn, ms) {
  const id = setTimeout(fn, ms);
  timers.push(id);
  return id;
}

function clearTimers() {
  timers.forEach(clearTimeout);
  timers = [];
  if (crawlFrame) {
    cancelAnimationFrame(crawlFrame);
    crawlFrame = null;
  }
}

// Counts page changes, so work queued for one page never runs on the next.
let pageVisit = 0;

// A theme setting (see settings.yml), with a default if it isn't defined
function setting(name, fallback) {
  const value = settings[name];
  return value === undefined || value === null ? fallback : value;
}

// Wait (briefly) for Ember to render an element before decorating it.
function whenPresent(selector, callback, timeout = 3000) {
  const start = performance.now();
  const visit = pageVisit;
  const check = () => {
    if (visit !== pageVisit) {
      return;
    }
    const el = document.querySelector(selector);
    if (el) {
      callback(el);
    } else if (performance.now() - start < timeout) {
      requestAnimationFrame(check);
    }
  };
  check();
}

function ensureElement(tag, className, id) {
  let el = document.querySelector(`${tag}.${className}`);
  if (!el) {
    el = document.createElement(tag);
    el.className = className;
    if (id) {
      el.id = id;
    }
    const main = document.getElementById("main");
    document.body.insertBefore(el, main || document.body.firstChild);
  }
  return el;
}

function audioTag(sources) {
  const audio = document.createElement("audio");
  audio.preload = "auto";
  sources.forEach(([src, type]) => {
    if (src) {
      const source = document.createElement("source");
      source.src = src;
      source.type = type;
      audio.appendChild(source);
    }
  });
  return audio;
}

// Every sound a crawl starts, so all of it can be stopped when the visitor
// leaves or replays, even if the element is no longer on the page.
let crawlAudio = [];
let crawlId = 0;

function stopCrawlAudio() {
  crawlId++;
  crawlAudio.forEach((audio) => {
    audio.muted = true;
    audio.pause();
  });
  crawlAudio = [];
  document.querySelector("button.star-wars-sound")?.remove();
}

// The sound control is a lightsaber: lit means the music is on. Browsers
// (iPhones especially) may block the music until the visitor taps, so the
// saber starts unlit in that case; igniting it joins the music wherever the
// crawl has got to. While the music plays, the saber sways like a baton.
function startSound(saber, music, startedAt) {
  const id = crawlId;
  crawlAudio.push(saber, music);
  saber.play().catch(() => {});

  const button = document.createElement("button");
  button.type = "button";
  button.className = "star-wars-sound";
  button.innerHTML =
    '<span class="sound-saber"><span class="sound-saber-hilt"></span>' +
    '<span class="sound-saber-blade"></span></span>' +
    '<span class="sound-saber-label">Sound</span>';
  document.body.appendChild(button);

  let started = false;

  const update = () => {
    const on = button.classList.contains("lit");
    button.setAttribute("aria-pressed", String(on));
    button.setAttribute("aria-label", on ? "Turn sound off" : "Turn sound on");
    button.title = on ? "Sound off" : "Sound on";
    button.classList.toggle("conducting", on && !music.paused);
  };
  const setLit = (on) => {
    button.classList.toggle("lit", on);
    update();
  };

  // Jump to where the crawl has got to; false once the music would be over
  const catchUp = () => {
    const elapsed = MUSIC_OFFSET + (performance.now() - startedAt) / 1000;
    if (music.duration && elapsed >= music.duration) {
      return false;
    }
    if (music.readyState < 1) {
      // Too early to seek: do it as soon as the file's length is known
      music.addEventListener("loadedmetadata", catchUp, { once: true });
      return true;
    }
    try {
      music.currentTime = elapsed;
    } catch {
      // ignore: some browsers refuse seeking before metadata loads
    }
    return true;
  };

  ["playing", "pause"].forEach((e) => music.addEventListener(e, update));
  music.addEventListener("ended", () => setLit(false));

  button.addEventListener("click", (event) => {
    event.stopPropagation();
    if (id !== crawlId) {
      return;
    }
    if (button.classList.contains("lit")) {
      music.muted = true;
      setLit(false);
      return;
    }
    if (music.ended) {
      return;
    }
    playSaberSound().catch(() => {});
    music.muted = false;
    setLit(true);
    if (music.paused) {
      if (!started && !catchUp()) {
        setLit(false);
        return;
      }
      music
        .play()
        .then(() => (started = true))
        .catch(() => setLit(false));
    }
  });

  music
    .play()
    .then(() => {
      started = true;
      if (id === crawlId) {
        setLit(true);
      }
    })
    .catch(() => {
      if (id === crawlId) {
        setLit(false);
        button.classList.add("waiting"); // pulse until tapped
        button.addEventListener(
          "click",
          () => button.classList.remove("waiting"),
          { once: true }
        );
      }
    });
  update();
}

function setCursor(value) {
  document.documentElement.style.cursor = value;
}

// ---------------------------------------------------------------------------
// Starfield + hyperspace jump
// (adapted from Sarang Mohaniraj, https://freesoft.dev/program/171092458)
// ---------------------------------------------------------------------------

const THRESHOLD = 50;
const BASE_Z = 0.0005;

let wormhole;
let canvas;
let ctx;
let stars = [];
let whopacity = 0.0005;
let wrotate = 0;
let timeJump;
const velocity = { x: 0, y: 0, tailX: 0, tailY: 0, z: BASE_Z };

class Star {
  constructor() {
    this.x = Math.random() * canvas.width;
    this.y = Math.random() * canvas.height;
    this.z = Math.random() * 0.8 + 0.2;
    this.opacity = Math.random() * 0.5 + 0.5;
    this.opacity_speed = Math.random() / 80;
    this.opacity_factor = 1;
    this.size = Math.random() * 3.5 + 0.6;
  }
}

function startJump() {
  clearTimeout(timeJump);
  if (velocity.z < 0.5) {
    velocity.z *= 1.5;
    timeJump = setTimeout(startJump, 100);
  } else if (whopacity < 1) {
    wormhole.style.opacity = whopacity += 0.2;
    timeJump = setTimeout(startJump, 100);
  }
}

function stopJump() {
  clearTimeout(timeJump);
  if (velocity.z > BASE_Z) {
    velocity.z /= 1.5;
    if (velocity.z < BASE_Z) {
      velocity.z = BASE_Z;
    }
    if (whopacity > 0) {
      whopacity = Math.max(0, whopacity - 0.5);
      wormhole.style.opacity = whopacity;
    }
    timeJump = setTimeout(stopJump, 100);
  }
}

let hyperspaceButton;
let hyperspaceOn = false;

function setHyperspace(on) {
  hyperspaceOn = on;
  document.body.classList.toggle("star-wars-jumping", on);
  if (use3dHyperspace()) {
    setHyperspace3d(on);
  } else if (on) {
    startJump();
  } else {
    stopJump();
  }
  if (!on && !jumpFx) {
    // the background may have loaded, and held still, during the jump
    backdropFx?.play();
  }
  if (hyperspaceButton) {
    hyperspaceButton.classList.toggle("active", on);
    hyperspaceButton.setAttribute("aria-pressed", String(on));
    hyperspaceButton.textContent = on ? "Exit hyperspace" : "Hyperspace";
  }
}

function createHyperspaceButton() {
  hyperspaceButton = document.createElement("button");
  hyperspaceButton.type = "button";
  hyperspaceButton.className = "star-wars-hyperspace";
  hyperspaceButton.addEventListener("click", (event) => {
    event.stopPropagation();
    setHyperspace(!hyperspaceOn);
  });
  document.body.appendChild(hyperspaceButton);
  setHyperspace(false);
}

function resizeCanvas() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  stars.forEach((star) => {
    star.x = Math.random() * canvas.width;
    star.y = Math.random() * canvas.height;
  });
}

function recycle(star) {
  let direction = "z";
  const vx = Math.abs(velocity.x);
  const vy = Math.abs(velocity.y);

  if (vx > 1 || vy > 1) {
    let axis;
    if (vx > vy) {
      axis = Math.random() < vx / (vx + vy) ? "horizontal" : "vertical";
    } else {
      axis = Math.random() < vy / (vx + vy) ? "vertical" : "horizontal";
    }
    if (axis === "horizontal") {
      direction = velocity.x > 0 ? "left" : "right";
    } else {
      direction = velocity.y > 0 ? "up" : "down";
    }
  }

  star.z = Math.random() * 0.8 + 0.2;

  if (direction === "z") {
    star.z = 0.1;
    star.x = Math.random() * canvas.width;
    star.y = Math.random() * canvas.height;
  } else if (direction === "left") {
    star.x = -THRESHOLD;
    star.y = canvas.height * Math.random();
  } else if (direction === "right") {
    star.x = canvas.width + THRESHOLD;
    star.y = canvas.height * Math.random();
  } else if (direction === "up") {
    star.x = canvas.width * Math.random();
    star.y = -THRESHOLD;
  } else {
    star.x = canvas.width * Math.random();
    star.y = canvas.height + THRESHOLD;
  }
}

function update() {
  velocity.tailX *= 0.96;
  velocity.tailY *= 0.96;
  velocity.x += (velocity.tailX - velocity.x) * 0.8;
  velocity.y += (velocity.tailY - velocity.y) * 0.8;

  stars.forEach((star) => {
    star.x +=
      velocity.x * star.z + (star.x - canvas.width / 2) * velocity.z * star.z;
    star.y +=
      velocity.y * star.z + (star.y - canvas.height / 2) * velocity.z * star.z;
    star.z += velocity.z;

    if (
      star.x < -THRESHOLD ||
      star.x > canvas.width + THRESHOLD ||
      star.y < -THRESHOLD ||
      star.y > canvas.height + THRESHOLD
    ) {
      recycle(star);
    }
  });
}

function render() {
  stars.forEach((star) => {
    ctx.lineCap = "round";
    ctx.lineWidth = star.size;

    if (star.opacity <= 0) {
      star.opacity_factor = 1;
    } else if (star.opacity >= 1) {
      star.opacity_factor = -1;
    }
    star.opacity += star.opacity_speed * star.opacity_factor;

    if (velocity.z < 0.4) {
      ctx.strokeStyle = `rgba(255,255,255,${star.opacity})`;
    } else if (velocity.z < 1) {
      const red = Math.random() * 255;
      const green = Math.random() * 255;
      ctx.strokeStyle = `rgba(${red},${green},255,${star.opacity})`;
    } else {
      star.opacity = 1;
      wrotate += 0.00001;
      if (wrotate > 1) {
        wrotate = 0;
      }
      const deltaX = star.x - canvas.width / 2;
      const deltaY = star.y - canvas.height / 2;
      let rad = Math.abs(Math.atan2(deltaY, deltaX) / Math.PI + wrotate);
      if (rad > 1) {
        rad -= 1;
      }
      const blue = Math.floor((255 / 2) * rad + 255 / 2);
      if (Math.abs(deltaX) + Math.abs(deltaY) < 50) {
        star.opacity = 0;
      }
      ctx.strokeStyle = `rgba(${blue},${blue},255,${star.opacity})`;
    }

    ctx.beginPath();
    ctx.moveTo(star.x, star.y);

    let tailX = velocity.x * 2;
    let tailY = velocity.y * 2;
    if (Math.abs(tailX) < 0.1) {
      tailX = 0.5;
    }
    if (Math.abs(tailY) < 0.1) {
      tailY = 0.5;
    }

    // Draws the jump-to-lightspeed streaks instead of dots
    let lineX =
      (velocity.x * star.z +
        (star.x - canvas.width / 2) * velocity.z * star.z) *
        2 || 0;
    let lineY =
      (velocity.y * star.z +
        (star.y - canvas.height / 2) * velocity.z * star.z) *
        2 || 0;
    if (velocity.z > BASE_Z) {
      lineX *= 5;
      lineY *= 5;
    }

    ctx.lineTo(star.x + tailX + lineX, star.y + tailY + lineY);
    ctx.stroke();
  });
}

function refresh() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  update();
  render();
  requestAnimationFrame(refresh);
}

function setupStarfield() {
  wormhole = ensureElement("div", "wormhole", "wormhole");
  canvas = ensureElement("canvas", "lightspeed");
  ensureElement("div", "starwars");
  ctx = canvas.getContext("2d");

  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;

  const starCount = (window.innerWidth + window.innerHeight) / 4;
  for (let i = 0; i < starCount; i++) {
    stars.push(new Star());
  }

  window.addEventListener("resize", resizeCanvas);
  if (setting("hyperspace_button", true)) {
    createHyperspaceButton();
  }

  refresh();
}

// ---------------------------------------------------------------------------
// 3D scenes (three.js). The library is only downloaded when a 3D setting is
// on, and the 2D starfield stays in charge if it can't be loaded or the
// browser has no WebGL.
// ---------------------------------------------------------------------------

const SCENES_3D = ["station", "trench", "suns", "duel"];

let fxLoading = null;
let fxFailed = false;
let jumpFx = null;
let jumpTimer = null;
let backdropFx = null;

function reducedMotion() {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

function use3dHyperspace() {
  return setting("hyperspace_3d", false) && !fxFailed && !reducedMotion();
}

function loadFx() {
  if (!fxLoading) {
    fxLoading = new Promise((resolve, reject) => {
      const src =
        settings.theme_uploads_local?.starWarsFx ||
        settings.theme_uploads?.starWarsFx;
      if (!src) {
        reject(new Error("star-wars-fx.js is missing from the theme"));
        return;
      }
      const script = document.createElement("script");
      script.src = src;
      script.onload = () =>
        window.StarWarsFX
          ? resolve(window.StarWarsFX)
          : reject(new Error("star-wars-fx.js did not start"));
      script.onerror = () => reject(new Error("star-wars-fx.js did not load"));
      document.head.appendChild(script);
    });
  }
  return fxLoading;
}

function fxCanvas(className) {
  const el = document.createElement("canvas");
  el.className = `star-wars-fx ${className}`;
  el.setAttribute("aria-hidden", "true");
  // above the starfield, below the crawl and the page
  canvas.parentNode.insertBefore(el, document.querySelector("div.starwars"));
  return el;
}

function fxProblem(error) {
  fxFailed = true;
  // eslint-disable-next-line no-console
  console.warn("Star Wars theme: 3D scenes are off.", error);
}

function setHyperspace3d(on) {
  clearTimeout(jumpTimer);
  if (!on) {
    if (jumpFx) {
      jumpFx.fx.setJump(false);
      jumpFx.el.classList.remove("visible");
      // free the graphics card once it has faded out
      jumpTimer = setTimeout(() => {
        jumpFx?.fx.destroy();
        jumpFx?.el.remove();
        jumpFx = null;
        backdropFx?.play();
      }, 1200);
    }
    return;
  }
  loadFx()
    .then((StarWarsFX) => {
      if (!hyperspaceOn) {
        return; // switched off again while loading
      }
      if (!jumpFx) {
        const el = fxCanvas("star-wars-fx-jump");
        try {
          jumpFx = {
            el,
            fx: StarWarsFX.create(el, { scene: "hyperspace", autoplay: false }),
          };
        } catch (error) {
          el.remove();
          throw error;
        }
      }
      jumpFx.fx.setJump(true);
      jumpFx.fx.play();
      backdropFx?.pause();
      requestAnimationFrame(() => jumpFx?.el.classList.add("visible"));
    })
    .catch((error) => {
      fxProblem(error);
      if (hyperspaceOn) {
        startJump(); // carry on with the 2D version
      }
    });
}

// With "random", a new scene is picked on each full load, and again when the
// visitor opens another page once the current one has had its time. The last
// scene is remembered, so none comes up twice in a row.
const LAST_SCENE_KEY = "star-wars-last-scene";
const FADE = 800; // matches the canvas transition in common.scss

let lastScene = null;
let backdropEl = null;
let backdropStill = null; // used instead of backdropFx for reduced motion
let backdropSince = 0;
let backdropPath = null;
let backdropChanging = false;

function nextScene() {
  if (!lastScene) {
    try {
      lastScene = window.localStorage.getItem(LAST_SCENE_KEY);
    } catch {
      // storage is blocked: only remembered until the next reload
    }
  }
  const choices = SCENES_3D.filter((name) => name !== lastScene);
  lastScene = choices[Math.floor(Math.random() * choices.length)];
  try {
    window.localStorage.setItem(LAST_SCENE_KEY, lastScene);
  } catch {
    // as above
  }
  return lastScene;
}

// The address without a topic's post number, which changes while reading
function pagePath() {
  return window.location.pathname.replace(/(\/t\/(?:[^/]+\/)?\d+)\/\d+$/, "$1");
}

function setupBackdrop() {
  let name = setting("background_scene", "starfield");
  if (name === "random") {
    name = nextScene();
  }
  if (!SCENES_3D.includes(name)) {
    return;
  }
  loadFx()
    .then((StarWarsFX) => {
      const el = fxCanvas("star-wars-fx-backdrop");
      try {
        backdropFx = StarWarsFX.create(el, {
          scene: name,
          autoplay: setting("background_scene_action", true),
          maxPixelRatio: 1.25,
        });
      } catch (error) {
        el.remove();
        throw error;
      }
      const dim = Number(setting("background_scene_brightness", 45));
      el.style.setProperty("--star-wars-fx-opacity", dim / 100);
      if (reducedMotion()) {
        // a still picture, a few seconds into the scene
        backdropFx.step(2);
        backdropStill = backdropFx;
        backdropFx = null;
      } else if (!hyperspaceOn) {
        backdropFx.play();
      }
      backdropEl = el;
      backdropSince = performance.now();
      requestAnimationFrame(() => {
        el.classList.add("visible");
        document.body.classList.add("star-wars-backdrop");
      });
    })
    .catch(fxProblem);
}

// Called on every page change
function rotateBackdrop() {
  const path = pagePath();
  const moved = path !== backdropPath;
  backdropPath = path;

  const minutes = Number(setting("random_scene_minutes", 5));
  if (
    !moved ||
    !backdropEl ||
    backdropChanging ||
    setting("background_scene", "starfield") !== "random" ||
    !(minutes > 0) ||
    performance.now() - backdropSince < minutes * 60000
  ) {
    return;
  }

  backdropChanging = true;
  backdropEl.classList.remove("visible");
  setTimeout(() => {
    try {
      (backdropFx || backdropStill).show(nextScene());
      backdropStill?.step(2);
      backdropEl.classList.add("visible");
    } catch (error) {
      // go back to the 2D starfield
      (backdropFx || backdropStill).destroy();
      backdropFx = backdropStill = null;
      backdropEl.remove();
      backdropEl = null;
      document.body.classList.remove("star-wars-backdrop");
      fxProblem(error);
    }
    backdropSince = performance.now();
    backdropChanging = false;
  }, FADE);
}

// ---------------------------------------------------------------------------
// Page effects
// ---------------------------------------------------------------------------

// While the crawl plays, hide the page text but keep the About / Guidelines /
// Terms / Privacy links, so visitors can leave without refreshing
let hiddenForCrawl = [];

function hidePageText(content) {
  const parent = content.parentElement;
  const siblings = parent ? [...parent.children] : [content];
  hiddenForCrawl = siblings.filter(
    (el) => !el.matches("ul.nav-pills") && el.style.display !== "none"
  );
  hiddenForCrawl.forEach((el) => (el.style.display = "none"));
}

function showStaticPage() {
  hiddenForCrawl.forEach((el) => (el.style.display = ""));
  hiddenForCrawl = [];
}

function clearCrawl() {
  clearTimers();
  stopCrawlAudio();

  sabers = [];
  saberSound = "unknown";
  document.querySelector("button.star-wars-ignite")?.remove();


  document.querySelector("button.star-wars-replay")?.remove();

  const starwars = document.querySelector("div.starwars");
  if (starwars) {
    starwars.querySelectorAll("audio").forEach((a) => a.pause());
    starwars.innerHTML = "";
    starwars.style.display = "none";
  }
}

// Offered once the crawl has finished, so visitors don't refresh the page
// (a refresh ends a Theme Creator preview).
function showReplayButton(content) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "star-wars-replay";
  button.textContent = "Replay";
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    clearCrawl();
    setHyperspace(false);
    openingCrawl(content);
  });
  document.body.appendChild(button);
}

function resetPage() {
  clearCrawl();

  document.body.classList.remove("star-wars-crawling");

  // If the user navigates away mid-crawl, make sure the page comes back.
  showStaticPage();

  setHyperspace(false);
  setCursor("auto");
}

function openingCrawl(content) {
  // Guard against the previous page's markup lingering during navigation
  if (
    document.querySelector("div.star-wars-intro") ||
    !/\/(faq|guidelines)\/?$/.test(window.location.pathname)
  ) {
    return;
  }

  const uploads = settings.theme_uploads || {};
  const starwars = document.querySelector("div.starwars");

  // Logo
  const logoContainer = document.createElement("div");
  logoContainer.className = "logoContainer";
  const logo = document.createElement("img");
  logo.className = "logo";
  logo.src = uploads.Star_Wars_Yellow_Logo;
  logo.alt = "Star Wars";
  logoContainer.appendChild(logo);

  // "A long time ago..."
  const intro = document.createElement("div");
  intro.className = "star-wars-intro";
  intro.textContent = setting(
    "crawl_intro_text",
    "A long time ago in a galaxy far, far away..."
  );
  const saber = audioTag([[uploads.powerOn, "audio/mpeg"]]);
  const fromChord = (src) => src && `${src}#t=${MUSIC_OFFSET.toFixed(2)}`;
  const music = audioTag([
    [fromChord(uploads.Star_Wars_original_opening_crawl_1977_ogg), "audio/ogg"],
    [fromChord(uploads.Star_Wars_original_opening_crawl_1977_mp3), "audio/mpeg"],
  ]);
  intro.append(saber, music);

  // The crawl: a copy of the page text on a plane tilted away from the viewer
  const crawl = document.createElement("div");
  crawl.className = "parallax";
  const plane = document.createElement("div");
  plane.className = "crawl-plane";
  const text = document.createElement("div");
  text.className = "crawl-text";
  text.innerHTML = content.innerHTML;
  plane.appendChild(text);
  crawl.appendChild(plane);

  hidePageText(content);

  document.body.classList.add("star-wars-crawling");
  starwars.append(logoContainer, intro, crawl);
  starwars.style.display = "block";
  if (setting("crawl_music", true)) {
    startSound(saber, music, performance.now());
  }

  // Intro fades in, holds, then fades out
  requestAnimationFrame(() => intro.classList.add("visible"));
  later(() => intro.classList.remove("visible"), INTRO_FADE_OUT);
  later(() => (intro.style.visibility = "hidden"), INTRO_FADE_OUT + 600);

  // Logo appears on the opening chord and shrinks away
  later(() => {
    logoContainer.style.display = "block";
    logoContainer.classList.add("shrink");
  }, LOGO_AT);

  // Lightsaber cursor
  later(() => setCursor(`url(${uploads.greenLightsaber}), auto`), 1000);

  // The crawl rises from the bottom as the logo recedes, at a steady speed
  plane.style.transform = `translateX(-50%) rotateX(${CRAWL_TILT}deg)`;
  later(() => {
    // How far up the plane a line travels before it has faded out
    const h = crawl.clientHeight;
    const d = parseFloat(getComputedStyle(crawl).perspective) || h * 0.7;
    const tilt = (CRAWL_TILT * Math.PI) / 180;
    const y = h * CRAWL_END_AT - h / 2;
    const fadeDistance =
      (d * (h - h * CRAWL_END_AT)) / (y * Math.sin(tilt) + d * Math.cos(tilt));

    const total = text.offsetHeight + fadeDistance;
    const speed = Math.max(h * CRAWL_SPEED, total / CRAWL_MAX_SECONDS);

    let offset = 0;
    let last = performance.now();

    const step = (now) => {
      offset = Math.min(total, offset + (speed * (now - last)) / 1000);
      last = now;
      text.style.transform = `translateY(${-offset}px)`;

      if (offset < total) {
        crawlFrame = requestAnimationFrame(step);
        return;
      }

      // The last line has faded into the distance: jump to hyperspace
      crawlFrame = null;
      setHyperspace(true);
      later(() => (crawl.style.display = "none"), 1500);
      later(() => {
        setHyperspace(false);
        document.body.classList.remove("star-wars-crawling");
        showStaticPage();
        setCursor("auto");
        showReplayButton(content);
      }, 6000);
    };
    crawlFrame = requestAnimationFrame(step);
  }, CRAWL_AT);
}

// ---------------------------------------------------------------------------
// About page lightsabers
// ---------------------------------------------------------------------------

let sabers = [];
let saberSound = "unknown"; // unknown | checking | allowed | blocked
let saberAudio = null;
let saberCheck = null;

// One shared audio element: once a tap has started it, phones let it replay
function playSaberSound() {
  const src = (settings.theme_uploads || {}).powerOn;
  if (!src) {
    return Promise.reject(new Error("no sound"));
  }
  if (!saberAudio) {
    saberAudio = new Audio(src);
    saberAudio.volume = 0.7;
  }
  saberAudio.currentTime = 0;
  return saberAudio.play();
}

function setSaber(saber, lit, withSound) {
  saber.classList.toggle("lit", lit);
  saber.setAttribute("aria-pressed", String(lit));
  if (lit && withSound) {
    playSaberSound().catch(() => {});
  }
}

// Sabers waiting to ignite, or switched off by the visitor, are left alone
function needsIgniting(saber) {
  return (
    saber.isConnected &&
    !saber.classList.contains("lit") &&
    !saber.dataset.queued &&
    !saber.dataset.userSet
  );
}

function igniteUnlit(startDelay = 0) {
  sabers.filter(needsIgniting).forEach((saber, i) => {
    saber.dataset.queued = "true";
    later(() => setSaber(saber, true, true), startDelay + i * 450);
  });
}

function showIgniteButton() {
  if (document.querySelector("button.star-wars-ignite")) {
    return;
  }
  const button = document.createElement("button");
  button.type = "button";
  button.className = "star-wars-ignite";
  button.textContent = "Ignite lightsabers";
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    button.remove();
    saberSound = "allowed";
    igniteUnlit();
  });
  document.body.appendChild(button);
}

// Called once new sabers have appeared. Tries the sound; if the browser
// blocks it, the sabers wait for the Ignite button.
function startSabers() {
  if (saberSound === "allowed") {
    igniteUnlit();
    return;
  }
  if (saberSound !== "unknown") {
    return;
  }
  saberSound = "checking";
  const first = sabers.find((s) => !s.classList.contains("lit"));
  playSaberSound()
    .then(() => {
      saberSound = "allowed";
      if (first) {
        setSaber(first, true, false); // its sound is already playing
      }
      igniteUnlit(450);
    })
    .catch(() => {
      saberSound = "blocked";
      showIgniteButton();
    });
}

function lightsaberHeading(heading, title) {
  if (heading.dataset.starWars) {
    return;
  }
  heading.dataset.starWars = "true";
  if (title) {
    heading.textContent = title;
  }
  heading.classList.add("star-wars-saber-heading");

  const saber = document.createElement("button");
  saber.type = "button";
  saber.className = "lightsaber";
  saber.setAttribute("aria-label", "Lightsaber");
  saber.setAttribute("aria-pressed", "false");
  saber.innerHTML =
    '<span class="lightsaber-hilt"></span><span class="lightsaber-blade"></span>';
  saber.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    saber.dataset.userSet = "true";
    setSaber(saber, !saber.classList.contains("lit"), true);
  });
  heading.appendChild(saber);
  sabers.push(saber);

  clearTimeout(saberCheck);
  saberCheck = later(startSabers, 300);
}

// Keep looking for a while: extra groups load after the page
function whenEach(selector, callback, timeout = 6000) {
  const start = performance.now();
  const scan = () => {
    document.querySelectorAll(selector).forEach(callback);
    if (performance.now() - start < timeout) {
      timers.push(setTimeout(scan, 250));
    }
  };
  scan();
}

function aboutPage() {
  whenEach("body.about-page .about__admins > h2", (h) =>
    lightsaberHeading(h, setting("admins_heading", "Jedi Masters"))
  );
  whenEach("body.about-page .about__moderators > h2", (h) =>
    lightsaberHeading(h, setting("moderators_heading", "Jedi Knights"))
  );
  whenEach("body.about-page section.--custom-group > h3", (h) =>
    lightsaberHeading(h)
  );
  // Discourse can redraw a heading while the sabers ignite; light any
  // replacement saber too
  whenEach("body.about-page button.lightsaber:not(.lit)", (saber) => {
    if (saberSound === "allowed" && needsIgniting(saber)) {
      igniteUnlit();
    }
  });
}

// Plays a one-off transition overlay. Any overlay left over from an earlier
// visit is replaced, and removal uses its own timer so a page change can't
// cancel it and leave the overlay behind.
function playTransition(id, build, className, duration) {
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    return;
  }
  document.getElementById(id)?.remove();
  const overlay = document.createElement("div");
  overlay.id = id;
  build?.(overlay);
  document.body.appendChild(overlay);
  requestAnimationFrame(() =>
    requestAnimationFrame(() => overlay.classList.add(className))
  );
  setTimeout(() => overlay.remove(), duration + 200);
}

// A hard edge sweeps across the screen, as between scenes in the films.
// `from` is the side the new scene is revealed from: left, right or top.
function edgeWipe(from = "left") {
  playTransition(
    "star-wars-wipe",
    (overlay) => overlay.classList.add(`from-${from}`),
    "go",
    800
  );
}

// Terms page
function linearWipe() {
  edgeWipe("left");
}

// A slanted edge sweeps across
function diagonalWipe() {
  playTransition("star-wars-diagonal", null, "go", 900);
}

// The clock wipe: the new scene is revealed by a hand sweeping round from
// twelve o'clock
function clockWipe() {
  const duration = 900;
  playTransition(
    "star-wars-clock",
    (overlay) => {
      const start = performance.now();
      const step = (now) => {
        const angle = Math.min(360, ((now - start) / duration) * 360);
        const mask = `conic-gradient(transparent ${angle}deg, #000 ${angle}deg)`;
        overlay.style.webkitMaskImage = mask;
        overlay.style.maskImage = mask;
        if (angle < 360) {
          requestAnimationFrame(step);
        }
      };
      requestAnimationFrame(step);
    },
    "go",
    duration
  );
}

// Privacy page: an iris opening from the centre
function irisWipe() {
  playTransition(
    "star-wars-iris",
    (overlay) => {
      const hole = document.createElement("div");
      hole.className = "iris-hole";
      overlay.appendChild(hole);
    },
    "open",
    1000
  );
}

// Topic lists, categories and tags get a random scene transition when the
// visitor arrives from another page. Single topics stay plain, so reading
// isn't interrupted.
const LIST_PAGE =
  /^\/?$|(^|\/)(latest|new|unread|top|hot|categories|tags)\/?$|\/(c|tag)\//;

const RANDOM_TRANSITIONS = [
  () => edgeWipe("left"),
  () => edgeWipe("right"),
  () => edgeWipe("top"),
  diagonalWipe,
  clockWipe,
  irisWipe,
];

let lastPath = null;
let lastTransition = -1;

function sceneTransition() {
  const path = window.location.pathname;
  if (path === lastPath) {
    return; // only the filters or sort order changed
  }
  const firstPage = lastPath === null;
  lastPath = path;

  if (firstPage || !setting("random_transitions", true)) {
    return;
  }
  if (!LIST_PAGE.test(path)) {
    return;
  }

  let pick;
  do {
    pick = Math.floor(Math.random() * RANDOM_TRANSITIONS.length);
  } while (pick === lastTransition);
  lastTransition = pick;
  RANDOM_TRANSITIONS[pick]();
}

// ---------------------------------------------------------------------------

export default apiInitializer((api) => {
  setupStarfield();
  setupBackdrop();

  api.onPageChange(() => {
    pageVisit++;
    resetPage();

    if (setting("opening_crawl", true)) {
      const crawlSelector = CRAWL_PAGES.map(
        (page) => `${page} ${STATIC_CONTENT}`
      ).join(", ");
      whenPresent(crawlSelector, openingCrawl);
    }

    if (setting("about_lightsabers", true)) {
      aboutPage();
    }

    if (setting("privacy_terms_transitions", true)) {
      whenPresent(`body.static-privacy ${STATIC_CONTENT}`, irisWipe);
      whenPresent(`body.static-tos ${STATIC_CONTENT}`, linearWipe);
    }

    sceneTransition();
    rotateBackdrop();
  });
});
