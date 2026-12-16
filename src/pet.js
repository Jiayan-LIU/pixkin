// Pixkin — the pet's brain.
// A tiny state machine: idle → walk → idle → sleep …, plus drag, fall and click reactions.
// The whole window is the pet: we move the OS window around the screen.

import { PETS as MONO_PETS } from "./pets.js";
import { HD_PETS, HD_PALETTE } from "./hd-pets.js";
import { VECTOR_PETS } from "./vector-pets.js";
import { PAINTED_PETS } from "./painted-pets.js";
import { initAnalogg } from "./analogg.js";

// HD pets (desktop style) come first; ids are prefixed so they never clash with the mono ones.
// Order: painted (current desktop style) → vector → HD pixel samples → analogg mono candidates.
// Which way each drawing looks, so the pet always faces where it is going.
// Front-facing pets are just mirrored; side-view pets must look ahead.
const FACES_LEFT = new Set(["fish"]); // drawn looking left; every other side-view pet looks right
const PETS = [
  ...PAINTED_PETS.map((p) => ({ ...p, id: `art-${p.id}`, vector: true, painted: true })),
  ...VECTOR_PETS.map((p) => ({ ...p, id: `v-${p.id}`, vector: true })),
  ...HD_PETS.map((p) => ({ ...p, id: `hd-${p.id}`, hd: true, facesLeft: FACES_LEFT.has(p.id) })),
  ...MONO_PETS.map((p) => ({ ...p, facesLeft: FACES_LEFT.has(p.id) })),
];

// ---------- look ----------
// Colours come from the analogg style spec (6 colours on near-black).
const COLORS = {
  body: "#F4F1EA", // 米白 cream
  sleep: "#A19D94", // 浅灰 light grey
  outline: "#050505", // background black, used as a thin outline so the pet reads on any wallpaper
  heart: "#E87D4D", // 橙 orange
};
const BASE = 64; // every pet is 64×64 base px (the size it has on the analogg screen)
const SIZES = { small: 1, medium: 1.5, large: 2 }; // screen px per base px
const DEFAULT_PET = "art-penguin";
const VECTOR_SIZES = { small: 80, medium: 110, large: 140 }; // CSS px
// Painted pictures leave room around the pet (all four are normalised to the same
// visible area), so their canvas is bigger for the same on-screen size.
const PAINTED_SIZES = { small: 90, medium: 120, large: 160 };
const artSize = () => (look.pet.painted ? PAINTED_SIZES : VECTOR_SIZES)[look.size];
const WALK_SPEEDS = { slow: 0.8, normal: 1.5, fast: 2.6 }; // physical px per tick (scaled by DPI below)

// Behaviour settings, changed from the settings window (settings.js) and kept in localStorage.
const prefs = {
  speed: WALK_SPEEDS[localStorage.getItem("pixkin.speed")] ? localStorage.getItem("pixkin.speed") : "normal",
  wander: localStorage.getItem("pixkin.wander") !== "0", // walks around on its own
  sleepy: localStorage.getItem("pixkin.sleepy") !== "0", // dozes off after a while
  onTop: localStorage.getItem("pixkin.onTop") !== "0", // stays above other windows
  perch: localStorage.getItem("pixkin.perch") !== "0", // climbs onto other windows and sits there
};
function setPref(key, value) {
  if (!(key in prefs)) return;
  if (key === "speed" && !WALK_SPEEDS[value]) return;
  prefs[key] = value;
  if (key === "onTop" && appWindow) appWindow.setAlwaysOnTop(!!value);
  if (key === "wander" && !value && pet.state === "walk") setState("idle", rand(1500, 4000));
  if (key === "sleepy" && !value && pet.state === "sleep") setState("idle", rand(1500, 3000));
  if (key === "perch" && !value && perch.on) dropOff();
}
const TICK_MS = 1000 / 30;
const GRAVITY = 1.2;
const DRAG_THRESHOLD = 4; // px the mouse must move before a press becomes a drag

const canvas = document.getElementById("pet");
const ctx = canvas.getContext("2d");
const fx = document.getElementById("fx");

const look = {
  pet: PETS.find((p) => p.id === localStorage.getItem("pixkin.pet")) ?? PETS.find((p) => p.id === DEFAULT_PET),
  size: SIZES[localStorage.getItem("pixkin.size")] ? localStorage.getItem("pixkin.size") : "medium",
  cells: null, // { n, open: Uint8Array, closed: Uint8Array }
};

// Vector pets: pre-render each pose's SVG into an <img> once.
const VECTOR_POSES = {
  idle: { eyes: "open" },
  blink: { eyes: "closed" },
  sleep: { eyes: "closed" },
  happy: { eyes: "happy" },
  walk0: { eyes: "open", step: 1 },
  walk1: { eyes: "open", step: 2 },
  yawn: { eyes: "closed" },
  look: { eyes: "open" },
  drag: { eyes: "open" },
  sit: { eyes: "open" },
  wave: { eyes: "happy" }, // analogg reactions; painted pets fall back to happy / drag until the art exists
  worried: { eyes: "open" },
};
const POSE_FALLBACK = { wave: "happy", worried: "drag" };
function buildVector(pet) {
  const imgs = {};
  if (pet.painted) {
    // one picture per pose when we have it (pet.poses), otherwise the main picture
    const cache = {};
    const load = (src) => cache[src] ?? (cache[src] = Object.assign(new Image(), { src }));
    for (const pose of Object.keys(VECTOR_POSES)) imgs[pose] = load(pet.poses?.[pose] ?? pet.src);
    return { vector: true, n: 0, imgs };
  }
  for (const [pose, opts] of Object.entries(VECTOR_POSES)) {
    const img = new Image();
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(pet.draw(opts));
    imgs[pose] = img;
  }
  return { vector: true, n: 0, imgs };
}

function buildCells(pet) {
  if (pet.vector) return buildVector(pet);
  if (pet.hd) {
    const f = pet.frames;
    return { hd: true, n: f.idle.length, idle: f.idle, blink: f.blink, sleep: f.sleep, happy: f.happy, walk0: f.walk[0], walk1: f.walk[1] };
  }
  const n = pet.rows.length;
  const open = new Uint8Array(n * n);
  pet.rows.forEach((row, y) => {
    for (let x = 0; x < n; x++) if (row[x] === "#") open[y * n + x] = 1;
  });
  const closed = open.slice();
  (pet.blink ?? []).forEach(([x, y]) => (closed[y * n + x] = 1));
  (pet.off ?? []).forEach(([x, y]) => (closed[y * n + x] = 0));
  return { n, open, closed };
}

function applyLook() {
  look.cells = buildCells(look.pet);
  if (look.cells.vector) {
    const dpr = window.devicePixelRatio || 1;
    const css = artSize() + 24; // room to hop, tilt and flap
    canvas.width = Math.round(css * dpr);
    canvas.height = Math.round(css * dpr);
    canvas.style.width = canvas.style.height = `${css}px`;
    canvas.style.bottom = "0px";
    ctx.imageSmoothingEnabled = true;
    fitWindow(css, css);
    return;
  }
  canvas.style.width = canvas.style.height = "";
  const scale = SIZES[look.size];
  const pad = Math.ceil(scale) * 2; // room for the outline and a 1-cell hop
  canvas.width = BASE * scale + pad * 2;
  canvas.height = BASE * scale + pad * 2;
  ctx.imageSmoothingEnabled = false;
  // keep the feet on the ground: hide the bottom padding below the window edge
  canvas.style.bottom = `${-(pad - Math.max(1, Math.round(scale)))}px`;
  fitWindow(canvas.width, canvas.height);
}

// Resize the OS window to fit the pet (plus room above for hearts / zzz), so a
// big pet or a high-DPI screen never clips it. Keeps the feet on the ground.
async function fitWindow(cssW, cssH) {
  if (!appWindow) return;
  const w = Math.ceil(cssW) + 24;
  const h = Math.ceil(cssH) + 44;
  await appWindow.setSize(new tauri.dpi.LogicalSize(w, h));
  await measureWorld(false);
  if (!look.started) return; // start() places the pet itself
  if (pet.state !== "drag" && pet.state !== "fall") {
    world.x = Math.max(world.minX, Math.min(world.maxX, world.x));
    world.y = floorY();
    lastSentX = lastSentY = null;
    moveWindow();
  }
}

function setPet(id) {
  const pet = PETS.find((p) => p.id === id);
  if (!pet) return;
  look.pet = pet;
  localStorage.setItem("pixkin.pet", id);
  applyLook();
  setState("happy", 900);
  floatText(pet.name);
}

function setSize(size) {
  if (!SIZES[size]) return;
  look.size = size;
  localStorage.setItem("pixkin.size", size);
  applyLook();
}

// ---------- drawing ----------
// pose: idle | blink | sleep | happy | walk0 | walk1 | yawn | look | drag. offsetY is in cells (negative = up).
// flip = true means "moving left". Drawings that already look left are mirrored the other way.
function draw({ pose = "idle", flip = false, offsetY = 0, color = COLORS.body } = {}) {
  if (look.pet.facesLeft) flip = !flip;
  const { n } = look.cells;
  if (look.cells.vector) return drawVector(pose, flip, offsetY);
  if (look.cells.hd) return drawHd(look.cells[pose] ?? look.cells[POSE_FALLBACK[pose]] ?? look.cells.idle, { flip, offsetY });
  const eyes = pose === "blink" || pose === "sleep" || pose === "yawn" ? "closed" : "open";
  const grid = look.cells[eyes];
  const scale = SIZES[look.size];
  const cell = (BASE / n) * scale;
  const line = Math.max(1, Math.round(scale)); // outline thickness in screen px
  const pad = Math.ceil(scale) * 2;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const at = (x, y) => [pad + (flip ? n - 1 - x : x) * cell, pad + (y + offsetY) * cell];
  ctx.fillStyle = COLORS.outline;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++)
      if (grid[y * n + x]) {
        const [px, py] = at(x, y);
        ctx.fillRect(px - line, py - line, cell + line * 2, cell + line * 2);
      }
  ctx.fillStyle = color;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++)
      if (grid[y * n + x]) {
        const [px, py] = at(x, y);
        ctx.fillRect(px, py, cell, cell);
      }
}

// Smooth motion for vector pets: breathing, bobbing, tilting and squash on top of the pose image.
function drawVector(pose, flip, offsetY) {
  const imgs = look.cells.imgs;
  const ready = (i) => i && i.complete && i.naturalWidth; // missing art never draws as a broken image
  const img = [imgs[pose], imgs[POSE_FALLBACK[pose]], imgs.idle].find(ready);
  if (!img) return;
  const dpr = window.devicePixelRatio || 1;
  const size = artSize();
  const t = performance.now();
  let sx = 1, sy = 1, rot = 0, dy = offsetY * (size / 32);
  switch (pet.state) {
    case "idle":
      sy = 1 + 0.025 * Math.sin(t / 450);
      sx = 1 - 0.015 * Math.sin(t / 450);
      break;
    case "sleep":
      sy = 1 + 0.045 * Math.sin(t / 900);
      sx = 1 - 0.03 * Math.sin(t / 900);
      break;
    case "walk":
      dy -= Math.abs(Math.sin(t / 160)) * size * 0.04;
      rot = Math.sin(t / 160) * 0.06;
      break;
    case "happy": {
      const k = Math.max(0, Math.min(1, 1 - (pet.until - t) / 900));
      sy = 1 + 0.12 * Math.sin(k * Math.PI * 2) * (1 - k);
      sx = 2 - sy;
      break;
    }
    case "drag":
    case "fall":
      rot = Math.sin(t / 180) * 0.15;
      break;
    case "yawn": {
      // stretch up, hold, settle back
      const k = Math.max(0, Math.min(1, 1 - (pet.until - t) / 2400));
      sy = 1 + 0.06 * Math.sin(k * Math.PI);
      sx = 1 - 0.03 * Math.sin(k * Math.PI);
      break;
    }
    case "look":
      sy = 1 + 0.02 * Math.sin(t / 450);
      rot = -0.04;
      break;
    case "sit":
      // slow breathing; without a sitting picture, squat a little so it reads as sitting
      sy = 1 + 0.02 * Math.sin(t / 700);
      if (img === imgs.idle) sy -= 0.08;
      sx = 2 - sy;
      break;
    case "wave": // waggle side to side with a little bounce
      rot = Math.sin(t / 90) * 0.14;
      dy -= Math.abs(Math.sin(t / 180)) * size * 0.05;
      break;
    case "worried": // quick small shake
      rot = Math.sin(t / 40) * 0.05;
      sx = 1 - 0.02 * Math.abs(Math.sin(t / 80));
      break;
  }
  if (look.pet.floats) {
    dy += Math.sin(t / 600) * size * 0.05 - size * 0.06;
    rot += Math.sin(t / 600 + 1) * 0.05;
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  // anchor at the feet (bottom centre) so squash and tilt look grounded
  ctx.setTransform(dpr, 0, 0, dpr, canvas.width / 2, canvas.height - 2 * dpr + dy * dpr);
  ctx.rotate(rot);
  ctx.scale((flip ? -1 : 1) * sx, sy);
  if (look.pet.painted && pet.state === "sleep") ctx.filter = "brightness(0.8) saturate(0.85)";
  ctx.drawImage(img, -size / 2, -size, size, size);
  ctx.filter = "none";
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

function drawHd(rows, { flip, offsetY }) {
  const n = rows.length;
  const scale = SIZES[look.size];
  const cell = (BASE / n) * scale;
  const pad = Math.ceil(scale) * 2;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (look.pet.floats) offsetY += Math.round(Math.sin(performance.now() / 400)) - 1; // swimmers bob in the air
  for (let y = 0; y < n; y++) {
    const row = rows[y];
    for (let x = 0; x < n; x++) {
      const c = HD_PALETTE[row[x]];
      if (!c) continue;
      ctx.fillStyle = c;
      ctx.fillRect(pad + (flip ? n - 1 - x : x) * cell, pad + (y + offsetY) * cell, cell, cell);
    }
  }
}

function floatText(text, cls = "") {
  const el = document.createElement("div");
  el.className = `float ${cls}`;
  el.textContent = text;
  el.style.marginLeft = `${Math.round(Math.random() * 30 - 15)}px`;
  fx.appendChild(el);
  setTimeout(() => el.remove(), 2200);
}

// ---------- Tauri bridge (works without a bundler via withGlobalTauri) ----------
const tauri = window.__TAURI__;
const appWindow = tauri ? tauri.window.getCurrentWindow() : null;
const { PhysicalPosition } = tauri ? tauri.dpi : {};

// ---------- world (screen) ----------
const world = {
  x: 0,
  y: 0,
  minX: 0,
  maxX: 0,
  groundY: 0,
  minY: 0,
  w: 0,
  h: 0,
  scale: 1,
};

async function measureWorld(updatePosition = true) {
  if (!appWindow) return;
  const [pos, size, monitor, scale] = await Promise.all([
    appWindow.outerPosition(),
    appWindow.outerSize(),
    tauri.window.currentMonitor(),
    appWindow.scaleFactor(),
  ]);
  if (updatePosition) {
    world.x = pos.x;
    world.y = pos.y;
  }
  world.scale = scale;
  world.w = size.width;
  world.h = size.height;
  if (monitor) {
    // workArea excludes the taskbar, so the pet stands on top of it.
    const area = monitor.workArea ?? { position: monitor.position, size: monitor.size };
    world.minX = area.position.x;
    world.maxX = area.position.x + area.size.width - size.width;
    world.groundY = area.position.y + area.size.height - size.height;
    world.minY = area.position.y;
  }
}

// ---------- window tops (perches) ----------
// The Rust side lists other apps' windows, front-most first, in physical px.
// The pet can land on a window's top edge, walk and sit there, and falls off
// when that window moves, closes, gets minimised or covered.
const perch = {
  on: null, // the window we stand on: { id, left, top, right, bottom }
  windows: [], // latest list from window_tops
  skip: null, // id of the window we just fell off, so we don't land right back on it
};
const FOOT = 2; // css px between the feet and the bottom of our window (see drawVector)

async function refreshWindows() {
  if (!tauri || !prefs.perch) {
    perch.windows = [];
    return;
  }
  try {
    perch.windows = await tauri.core.invoke("window_tops");
  } catch {
    perch.windows = [];
  }
}

// Is the top edge of window #i visible at screen x (not hidden under a window in front of it)?
function topVisible(i, x) {
  const w = perch.windows[i];
  for (let j = 0; j < i; j++) {
    const o = perch.windows[j];
    if (x >= o.left && x <= o.right && w.top + 2 >= o.top && w.top + 2 <= o.bottom) return false;
  }
  return true;
}

// Can the pet stand on this window at centre x? (inside the span, with room above it on screen)
function canStand(i, x) {
  const w = perch.windows[i];
  const margin = world.w * 0.2;
  if (x < w.left + margin || x > w.right - margin) return false;
  if (x < world.minX || x > world.maxX + world.w) return false;
  if (yOn(w) < world.minY) return false; // maximised / too close to the top of the screen
  if (yOn(w) >= world.groundY - world.h * 0.25) return false; // practically on the floor already
  return topVisible(i, x);
}

const yOn = (w) => w.top - world.h + Math.round(FOOT * world.scale);
const floorY = () => (perch.on ? yOn(perch.on) : world.groundY);
const centerX = () => world.x + world.w / 2;

// While falling from feet at prevY to y: the highest window top crossed on the way down.
function landingBetween(prevY, y) {
  const x = centerX();
  let best = null;
  perch.windows.forEach((w, i) => {
    const top = yOn(w);
    if (w.id === perch.skip) return;
    if (top >= prevY - 4 && top <= y && canStand(i, x) && (!best || top < yOn(best))) best = w;
  });
  return best;
}

// A window above us we could jump up onto.
function jumpTarget() {
  const x = centerX();
  const options = perch.windows.filter((w, i) => yOn(w) < world.y - world.h * 0.5 && canStand(i, x));
  return options.length ? options[Math.floor(Math.random() * options.length)] : null;
}

function dropOff() {
  perch.skip = perch.on?.id ?? null;
  perch.on = null;
  pet.vy = 0;
  if (pet.state !== "drag") setState("fall");
}

// Called every few hundred ms: follow the window we stand on.
async function watchPerch() {
  await refreshWindows();
  if (!perch.on || pet.state === "drag" || pet.state === "fall") return;
  const i = perch.windows.findIndex((w) => w.id === perch.on.id);
  const w = perch.windows[i];
  const moved =
    !w || Math.abs(w.top - perch.on.top) > 1 || Math.abs(w.left - perch.on.left) > 1 || Math.abs(w.right - perch.on.right) > 1;
  if (moved || !topVisible(i, centerX())) {
    dropOff(); // window moved, closed, minimised or something covered it
    floatText("!");
  }
}

let lastSentX = null;
let lastSentY = null;
function moveWindow() {
  if (!appWindow) return;
  const x = Math.round(world.x);
  const y = Math.round(world.y);
  if (x === lastSentX && y === lastSentY) return;
  lastSentX = x;
  lastSentY = y;
  appWindow.setPosition(new PhysicalPosition(x, y));
}

// ---------- state machine ----------
const pet = {
  state: "idle",
  until: 0, // when the current state ends
  dir: 1, // 1 = right, -1 = left
  vy: 0,
  tick: 0,
  idleSince: performance.now(),
};

const rand = (min, max) => min + Math.random() * (max - min);

function setState(state, durationMs = 0) {
  pet.state = state;
  pet.until = performance.now() + durationMs;
  if (state === "idle") pet.idleSince = performance.now();
}

function pickNext() {
  const roll = Math.random();
  if (prefs.perch && prefs.wander && !perch.on && roll < 0.12) {
    const target = jumpTarget();
    if (target) return jumpTo(target);
  }
  if (perch.on && roll < 0.35) {
    setState("sit", rand(6000, 15000));
    return;
  }
  if (prefs.sleepy && performance.now() - pet.idleSince > 20000 && roll < 0.5) {
    setState("sleep", rand(6000, 12000));
  } else if (prefs.wander && roll < 0.5) {
    pet.dir = Math.random() < 0.5 ? -1 : 1;
    setState("walk", rand(2000, 6000));
  } else if (roll < 0.62) {
    setState("look", rand(1800, 3200)); // glance around
  } else if (roll < 0.7 || (performance.now() - pet.idleSince > 12000 && roll < 0.8)) {
    setState("yawn", 2400);
  } else {
    setState("idle", rand(1500, 4000));
  }
}

// Leap straight up, high enough to clear the window's top edge, then land on it.
function jumpTo(target) {
  const rise = world.y - yOn(target) + world.h * 0.15;
  pet.vy = -Math.sqrt(2 * GRAVITY * world.scale * rise);
  perch.on = null;
  setState("fall");
}

function step() {
  const now = performance.now();
  pet.tick++;

  switch (pet.state) {
    case "idle": {
      const blinking = pet.tick % 90 < 4;
      draw({ pose: blinking ? "blink" : "idle", flip: pet.dir < 0 });
      if (now > pet.until) pickNext();
      break;
    }
    case "walk": {
      const bob = Math.floor(pet.tick / 6) % 2; // a little bounce each step
      const framed = look.cells.hd || look.cells.vector;
      draw({ pose: framed ? `walk${bob}` : "idle", flip: pet.dir < 0, offsetY: framed ? 0 : -bob });
      world.x += pet.dir * WALK_SPEEDS[prefs.speed] * world.scale;
      if (world.x <= world.minX || world.x >= world.maxX) {
        world.x = Math.max(world.minX, Math.min(world.maxX, world.x));
        pet.dir *= -1; // bump into the edge, turn around
      }
      if (perch.on) {
        const lo = perch.on.left - world.w * 0.3;
        const hi = perch.on.right - world.w * 0.7;
        if (world.x <= lo || world.x >= hi) {
          if (Math.random() < 0.3) {
            dropOff(); // hop off the edge
            moveWindow();
            break;
          }
          world.x = Math.max(lo, Math.min(hi, world.x));
          pet.dir *= -1;
          setState("sit", rand(4000, 9000)); // reached the edge: sit down and enjoy the view
          moveWindow();
          break;
        }
      }
      moveWindow();
      if (now > pet.until) setState(perch.on ? "sit" : "idle", perch.on ? rand(5000, 12000) : rand(1500, 4000));
      break;
    }
    case "sleep": {
      draw({ pose: "sleep", color: COLORS.sleep });
      if (pet.tick % 45 === 0) floatText("z", "zzz");
      if (now > pet.until) setState("idle", rand(1500, 3000));
      break;
    }
    case "happy": {
      // a little hop: up then down
      const t = 1 - (pet.until - now) / 900;
      const hop = -Math.round(Math.sin(Math.min(1, Math.max(0, t)) * Math.PI) * 3);
      draw({ pose: "happy", flip: pet.dir < 0, offsetY: hop });
      if (now > pet.until) setState("idle", rand(1000, 2500));
      break;
    }
    case "yawn": {
      draw({ pose: "yawn", flip: pet.dir < 0 });
      if (now > pet.until) setState("idle", rand(1500, 3000));
      break;
    }
    case "look": {
      draw({ pose: "look", flip: pet.dir < 0 });
      if (now > pet.until) setState("idle", rand(1000, 2500));
      break;
    }
    case "sit": {
      const blinking = pet.tick % 110 < 4;
      draw({ pose: blinking ? "blink" : "sit", flip: pet.dir < 0 });
      if (now > pet.until) pickNext();
      break;
    }
    case "wave":
    case "worried": {
      // analogg reactions (analogg.js): wave = "come here", worried = "something failed"
      const wave = pet.state === "wave";
      draw({ pose: pet.state, flip: pet.dir < 0, offsetY: pet.tick % (wave ? 12 : 4) < (wave ? 6 : 2) ? -1 : 0 });
      if (now > pet.until) setState("idle", rand(1000, 2500));
      break;
    }
    case "drag": {
      draw({ pose: "drag", flip: pet.dir < 0, offsetY: pet.tick % 10 < 5 ? -1 : 0 });
      break;
    }
    case "fall": {
      // also used for jumping up onto a window (starts with vy < 0)
      draw({ pose: pet.vy < 0 ? "happy" : "drag", flip: pet.dir < 0 });
      const prevY = world.y;
      pet.vy += GRAVITY * world.scale;
      world.y += pet.vy;
      const ledge = pet.vy > 0 ? landingBetween(prevY, world.y) : null;
      if (ledge) {
        perch.on = { ...ledge };
        perch.skip = null;
        world.y = yOn(ledge);
        pet.vy = 0;
        setState("sit", rand(5000, 12000)); // made it up there: sit down
      } else if (world.y >= world.groundY) {
        world.y = world.groundY;
        perch.skip = null;
        pet.vy = 0;
        setState("idle", rand(1000, 2000));
      }
      moveWindow();
      break;
    }
  }
}

// ---------- mouse: click vs drag ----------
let press = null;

canvas.addEventListener("mousedown", (e) => {
  if (e.button !== 0) return;
  press = { x: e.screenX, y: e.screenY };
});

canvas.addEventListener("mousemove", async (e) => {
  if (pet.state === "drag" && e.buttons === 0) {
    endDrag();
    return;
  }
  if (!press || !(e.buttons & 1)) return;
  const dist = Math.hypot(e.screenX - press.x, e.screenY - press.y);
  if (dist < DRAG_THRESHOLD) return;
  press = null;
  perch.on = null;
  perch.skip = null;
  setState("drag");
  if (appWindow) await appWindow.startDragging();
});

window.addEventListener("mouseup", () => {
  if (press) {
    // pressed and released without moving: that's a click (a pat on the head)
    press = null;
    setState("happy", 900);
    floatText("♥");
  } else if (pet.state === "drag") {
    endDrag();
  }
});

async function endDrag() {
  if (pet.state !== "drag") return;
  await measureWorld();
  lastSentX = lastSentY = null;
  pet.vy = 0;
  await refreshWindows();
  setState(world.y < world.groundY - 2 ? "fall" : "idle", rand(1000, 2000));
}

// The OS takes over the mouse while dragging, so the webview may never see mouseup.
// Safety net: if the window hasn't moved for a while, treat the drag as finished.
let lastMoved = performance.now();
if (appWindow) {
  appWindow.onMoved(() => {
    lastMoved = performance.now();
  });
}
setInterval(() => {
  if (pet.state === "drag" && performance.now() - lastMoved > 1500) endDrag();
}, 250);

// ---------- start ----------
async function recall() {
  if (!appWindow) return;
  perch.on = null; // get off any window it was sitting on
  await measureWorld(false);
  world.x = Math.round((world.minX + world.maxX) / 2);
  world.y = world.groundY;
  lastSentX = lastSentY = null;
  moveWindow();
  await appWindow.show();
  setState("happy", 900);
  floatText("♥");
}

async function start() {
  applyLook();
  if (tauri) {
    // the tray menu tells us which pet / size to show
    tauri.event.listen("pixkin://pet", (e) => setPet(e.payload));
    tauri.event.listen("pixkin://size", (e) => setSize(e.payload));
    tauri.event.listen("pixkin://pref", (e) => setPref(e.payload.key, e.payload.value));
    // settings window → "叫它回来": put the pet back in the middle of the screen
    tauri.event.listen("pixkin://recall", recall);
  }
  initAnalogg({ pet, look, setState, floatText });
  await measureWorld();
  if (appWindow) {
    // start somewhere along the bottom of the screen
    world.x = world.minX + (world.maxX - world.minX) * rand(0.2, 0.8);
    world.y = world.groundY;
    moveWindow();
    if (!prefs.onTop) appWindow.setAlwaysOnTop(false);
    await appWindow.show();
    window.addEventListener("resize", () => measureWorld(false));
    // monitor layout can change (unplugging a screen, moving the taskbar…)
    setInterval(async () => {
      if (pet.state === "drag" || pet.state === "fall") return;
      await measureWorld(false);
      if (Math.abs(world.y - floorY()) > 2) dropOff();
    }, 5000);
    setInterval(watchPerch, 300);
  }
  setState("idle", 1500);
  look.started = true;
  setInterval(step, TICK_MS);
}

start();
