import { apiInitializer } from "discourse/lib/api";

/*
 * Star Wars theme
 *
 * - Opening crawl on the FAQ / Guidelines page
 * - "Jedi Masters" / "Jedi Knights" lightsaber bars on the About page
 * - Iris wipe on the Privacy page, linear wipe on the Terms page
 * - Starfield background with a Hyperspace button
 *
 * Rewritten in plain JavaScript (no jQuery) for current Discourse, which no
 * longer runs <script type="text/discourse-plugin"> blocks.
 */

const STATIC_CONTENT = '[itemprop="mainContentOfPage"]';
const CRAWL_PAGES = ["body.static-faq", "body.static-guidelines"];
const CRAWL_SPEED = 69; // pixels per second (the original 5500px over 80s)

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

// Wait (briefly) for Ember to render an element before decorating it.
function whenPresent(selector, callback, timeout = 3000) {
  const start = performance.now();
  const check = () => {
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

// Browsers (iPhones especially) block sound until the visitor taps the page.
// Try to play straight away; if that is refused, offer a sound button and
// start the music on the first tap, jumping to where the crawl has got to.
let stopSoundListeners = null;

function startSound(saber, music, container, startedAt) {
  saber.play().catch(() => {});

  music.play().catch(() => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "star-wars-sound";
    button.textContent = "\u{1F50A} Tap for sound";
    container.appendChild(button);

    const events = ["click", "touchend", "pointerup", "keydown"];
    const unlock = () => {
      cleanup();
      const elapsed = (performance.now() - startedAt) / 1000;
      if (!music.duration || elapsed < music.duration) {
        try {
          music.currentTime = elapsed;
        } catch {
          // ignore: some browsers refuse seeking before metadata loads
        }
        music.play().catch(() => {});
      }
    };
    const cleanup = () => {
      events.forEach((e) => document.removeEventListener(e, unlock, true));
      button.remove();
      stopSoundListeners = null;
    };

    events.forEach((e) => document.addEventListener(e, unlock, true));
    stopSoundListeners = cleanup;
  });
}

// jQuery's default "swing" easing, so the crawl feels the same as before.
const swing = (p) => 0.5 - Math.cos(p * Math.PI) / 2;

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
  if (on) {
    startJump();
  } else {
    stopJump();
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
  createHyperspaceButton();

  refresh();
}

// ---------------------------------------------------------------------------
// Page effects
// ---------------------------------------------------------------------------

function showStaticPage(content) {
  const container = document.querySelector("section.container");
  if (container) {
    container.style.display = "";
  }
  if (content) {
    content.style.display = "";
  }
}

function clearCrawl() {
  clearTimers();

  if (stopSoundListeners) {
    stopSoundListeners();
  }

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
  document
    .querySelectorAll("section.container")
    .forEach((el) => (el.style.display = ""));

  setHyperspace(false);
  setCursor("auto");
}

function openingCrawl(content) {
  if (document.querySelector("div.star-wars-intro")) {
    return;
  }

  const uploads = settings.theme_uploads || {};
  const starwars = document.querySelector("div.starwars");
  const container = document.querySelector("section.container");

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
  intro.textContent = "A long time ago in a galaxy far, far away...";
  const saber = audioTag([[uploads.powerOn, "audio/mpeg"]]);
  const music = audioTag([
    [uploads.Star_Wars_original_opening_crawl_1977_ogg, "audio/ogg"],
    [uploads.Star_Wars_original_opening_crawl_1977_mp3, "audio/mpeg"],
  ]);
  intro.append(saber, music);

  // The crawl itself: a copy of the FAQ text between two spacer blocks
  const crawl = document.createElement("div");
  crawl.className = "parallax";
  const padTop = document.createElement("div");
  padTop.className = "scrollpad";
  const padBottom = padTop.cloneNode();
  const text = document.createElement("div");
  text.innerHTML = content.innerHTML;
  crawl.append(padTop, text, padBottom);

  if (container) {
    container.style.display = "none";
  }
  content.style.display = "none";

  document.body.classList.add("star-wars-crawling");
  starwars.append(logoContainer, intro, crawl);
  starwars.style.display = "block";
  startSound(saber, music, starwars, performance.now());

  const padHeight = `${canvas.clientHeight || window.innerHeight}px`;
  padTop.style.height = padHeight;
  padBottom.style.height = padHeight;

  // Intro fades in, holds for 7s, fades out
  requestAnimationFrame(() => intro.classList.add("visible"));
  later(() => intro.classList.remove("visible"), 7600);
  later(() => (intro.style.visibility = "hidden"), 8200);

  // Logo appears at 9s and shrinks away
  later(() => {
    logoContainer.style.display = "block";
    logoContainer.classList.add("shrink");
  }, 9000);

  // Lightsaber cursor
  later(() => setCursor(`url(${uploads.greenLightsaber}), auto`), 1000);

  // Crawl starts scrolling at 4s
  later(() => {
    const distance = crawl.scrollHeight - crawl.clientHeight;
    const duration = Math.max(20000, (distance / CRAWL_SPEED) * 1000);
    const startTime = performance.now();

    const step = (now) => {
      const p = Math.min(1, (now - startTime) / duration);
      crawl.scrollTop = distance * swing(p);
      if (p < 1) {
        crawlFrame = requestAnimationFrame(step);
      } else {
        crawlFrame = null;
        setHyperspace(true);
        later(() => {
          setHyperspace(false);
          crawl.style.display = "none";
          document.body.classList.remove("star-wars-crawling");
          showStaticPage(content);
          setCursor("auto");
          if (stopSoundListeners) {
            stopSoundListeners(); // the music is over, so drop the sound prompt
          }
          showReplayButton(content);
        }, 6000);
      }
    };
    crawlFrame = requestAnimationFrame(step);
  }, 4000);
}

function lightsaberHeading(heading, title) {
  if (heading.dataset.starWars) {
    return;
  }
  heading.dataset.starWars = "true";
  heading.textContent = title;
  heading.style.display = "inline-block";

  const bar = document.createElement("div");
  bar.className = "progressbar clearfix";
  const fill = document.createElement("div");
  fill.className = "progressbar-bar";
  bar.appendChild(fill);
  heading.appendChild(bar);

  requestAnimationFrame(() =>
    requestAnimationFrame(() => (fill.style.width = "100%"))
  );
}

function aboutPage() {
  // Current About page layout
  whenPresent("body.about-page .about__admins h2", (h) =>
    lightsaberHeading(h, "Jedi Masters")
  );
  whenPresent("body.about-page .about__moderators h2", (h) =>
    lightsaberHeading(h, "Jedi Knights")
  );
}

function irisWipe() {
  if (document.getElementById("iris")) {
    return;
  }
  const iris = document.createElement("div");
  iris.id = "iris";
  document.body.appendChild(iris);
  requestAnimationFrame(() =>
    requestAnimationFrame(() => iris.classList.add("collapse"))
  );
  later(() => iris.remove(), 1100);
}

// ---------------------------------------------------------------------------

export default apiInitializer((api) => {
  setupStarfield();

  api.onPageChange(() => {
    resetPage();

    const crawlSelector = CRAWL_PAGES.map(
      (page) => `${page} ${STATIC_CONTENT}`
    ).join(", ");
    whenPresent(crawlSelector, openingCrawl);

    aboutPage();

    whenPresent(`body.static-privacy ${STATIC_CONTENT}`, irisWipe);

    whenPresent(`body.static-tos ${STATIC_CONTENT}`, (content) =>
      later(() => content.classList.add("wipe"), 100)
    );
  });
});
