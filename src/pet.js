// Pixkin — the pet's brain.
// The pet walks by moving its transparent OS window.

import {
  canStand, canStart, clamp, fallStep, FOOT, isAway, landingBetween, minutes, nextDue,
  placeWindow, REMINDERS, topVisible, windowSize, yOn,
} from "./pet-logic.js";
import { PETS as MONO_PETS } from "./pets.js";
import { HD_PETS, HD_PALETTE } from "./hd-pets.js";
import { VECTOR_PETS } from "./vector-pets.js";
import { PAINTED_PETS } from "./painted-pets.js";
import { initAnalogg } from "./analogg.js";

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
function storedChoice(key, choices, fallback) {
  const value = localStorage.getItem("pixkin." + key);
  return Object.hasOwn(choices, value) ? value : fallback;
}

const prefs = {
  drink: localStorage.getItem("pixkin.drink") !== "0",
  drinkEvery: minutes(localStorage.getItem("pixkin.drinkEvery")) ?? "45",
  rest: localStorage.getItem("pixkin.rest") !== "0",
  restEvery: minutes(localStorage.getItem("pixkin.restEvery")) ?? "20",
  speed: storedChoice("speed", WALK_SPEEDS, "normal"),
  wander: localStorage.getItem("pixkin.wander") !== "0", // walks around on its own
  sleepy: localStorage.getItem("pixkin.sleepy") !== "0", // dozes off after a while
  onTop: localStorage.getItem("pixkin.onTop") !== "0", // stays above other windows
  perch: localStorage.getItem("pixkin.perch") !== "0", // climbs onto other windows and sits there
  typing: localStorage.getItem("pixkin.typing") !== "0", // taps along when you type or click
};
function setPref(key, value) {
  if (typeof key !== "string" || !Object.hasOwn(prefs, key)) return;
  if (key.endsWith("Every")) value = minutes(value);
  if (typeof prefs[key] !== typeof value || prefs[key] === value) return;
  if (key === "speed" && !Object.hasOwn(WALK_SPEEDS, value)) return;
  prefs[key] = value;
  perch.version++;
  localStorage.setItem("pixkin." + key, typeof value === "boolean" ? (value ? "1" : "0") : value);
  const timer = key.replace(/Every$/, "");
  if (timer in REMINDERS) {
    restart(timer);
    if (reminder === timer) dismissReminder();
  }
  if (key === "onTop" && appWindow) appWindow.setAlwaysOnTop(value);
  if (key === "wander" && !value && pet.state === "walk") relax();
  if (key === "sleepy" && !value && pet.state === "sleep") relax();
  if (key === "typing") {
    listenToInput();
    if (!value && pet.state === "drum") relax();
  }
  if (key === "perch" && !value) {
    perch.windows = [];
    if (perch.on) dropOff([]);
  }
}
const TICK_MS = 1000 / 30;
const FAST = new Set(["fall", "drag", "happy", "spin", "wave", "startled", "worried"]);
const GRAVITY = 1.2;
const TITLE_BAR = 32; // css px: dropping the pet on a title bar still puts it on top
const DRAG_THRESHOLD = 4; // px the mouse must move before a press becomes a drag

const canvas = document.getElementById("pet");
const ctx = canvas.getContext("2d");
const stage = document.getElementById("stage");
const bubble = document.getElementById("bubble");
const fx = document.getElementById("fx");

const look = {
  pet: PETS.find((p) => p.id === localStorage.getItem("pixkin.pet")) ?? PETS.find((p) => p.id === DEFAULT_PET),
  size: storedChoice("size", SIZES, "medium"),
  cells: null,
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
  wave: { eyes: "happy" },
};
const POSE_FALLBACK = {
  side: "idle", sit: "idle", worried: "drag",
  wave: "happy", shy: "happy", eat: "happy", pat: "happy", startled: "happy",
};
function buildVector(pet) {
  const imgs = {};
  if (pet.painted) {
    for (const pose of ["idle", ...Object.keys(pet.poses)]) {
      const img = new Image();
      imgs[pose] = img;
      img.src = pet.poses[pose] ?? pet.src;
    }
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
    return {
      hd: true, n: f.idle.length, idle: f.idle, blink: f.blink, sleep: f.sleep,
      happy: f.happy, walk0: f.walk[0], walk1: f.walk[1],
    };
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

// Cache the empty fraction above the head, independent of size and DPI.
function measureTop(next, cells) {
  if (cells.hd) return cells.idle.findIndex((row) => [...row].some((c) => HD_PALETTE[c])) / cells.n;
  if (!cells.vector) return Math.floor(cells.open.indexOf(1) / cells.n) / cells.n;
  const img = cells.imgs.idle;
  try {
    const probe = document.createElement("canvas");
    probe.width = img.naturalWidth;
    probe.height = img.naturalHeight;
    const context = probe.getContext("2d");
    context.drawImage(img, 0, 0);
    const { data } = context.getImageData(0, 0, probe.width, probe.height);
    // Keep the upper edge so a tilted ear or fin can lead the wave.
    const edge = [];
    let top = 1;
    for (let x = 0; x < probe.width; x++) {
      for (let y = 0; y < probe.height; y++) {
        if (!data[4 * (y * probe.width + x) + 3]) continue;
        top = Math.min(top, y / probe.height);
        edge.push([(x + 0.5) / probe.width - 0.5, 0.5 - y / probe.height]);
        break;
      }
    }
    next.edge = edge;
    return edge.length ? top : 0;
  } catch {
    // Keep the full frame if the idle picture is unavailable.
  }
  return 0;
}

async function loadPet(next) {
  const cells = buildCells(next);
  if (cells.vector) {
    try {
      await cells.imgs.idle.decode();
    } catch {
      // Keep a usable base frame even if the idle asset is missing.
      await cells.imgs.happy.decode();
      cells.imgs.idle = cells.imgs.happy;
      delete cells.imgs.happy;
    }
  }
  next.top ??= measureTop(next, cells);
  for (const bitmap of Object.values(look.cells?.bitmaps ?? {})) bitmap.close?.();
  look.pet = next;
  look.cells = cells;
  sizeCanvas();
}

function poseImage(pose) {
  const { imgs, bitmaps } = look.cells;
  const img = imgs?.[pose];
  return bitmaps?.[pose] ?? (img?.complete && img.naturalWidth ? img : null);
}

async function scalePose(img, pixels, tint) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(img, { resizeWidth: pixels, resizeHeight: pixels, resizeQuality: "high" });
    if (!tint) return bitmap;
  } catch {
    // Some webviews can't make a bitmap from SVG.
  }
  const scaled = document.createElement("canvas");
  scaled.width = scaled.height = pixels;
  const target = scaled.getContext("2d");
  target.imageSmoothingQuality = "high";
  if (tint) target.filter = "brightness(0.8) saturate(0.85)";
  try {
    target.drawImage(bitmap ?? img, 0, 0, pixels, pixels);
  } finally {
    bitmap?.close();
  }
  return scaled;
}

// Keep each old frame (or its source image) until its replacement is ready.
function cachePoses(pixels) {
  const { cells, pet } = look;
  if (cells.build?.pixels === pixels) return;
  const build = { pixels };
  cells.build = build;
  cells.bitmaps ??= {};
  const stale = () => cells !== look.cells || cells.build !== build;
  for (const [pose, img] of Object.entries(cells.imgs)) {
    img.decode().then(async () => {
      if (stale()) return;
      const bitmap = await scalePose(img, pixels, pet.painted && pose === "sleep");
      if (stale()) return bitmap.close?.();
      cells.bitmaps[pose]?.close?.();
      cells.bitmaps[pose] = bitmap;
    }).catch(() => {}); // missing art uses the normal pose fallback
  }
}

function sizeCanvas() {
  sleepDir = 0;
  if (look.cells.vector) {
    const dpr = window.devicePixelRatio || 1;
    look.dpr = dpr;
    const css = artSize() + 24; // room to hop, tilt and flap
    canvas.width = Math.round(css * dpr);
    canvas.height = Math.round(css * dpr);
    canvas.style.width = canvas.style.height = `${css}px`;
    canvas.style.bottom = "0px";
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    look.canvasSize = css;
    cachePoses(Math.round(artSize() * dpr));
    draw(look.frame);
    return;
  }
  canvas.style.width = canvas.style.height = "";
  const scale = SIZES[look.size];
  const pad = Math.ceil(scale) * 2;
  const line = Math.round(scale);
  // Three cells of hop plus the floating fish's two-cell bob.
  const lift = look.cells.hd && look.pet.floats ? 5 : 3;
  look.topPad = Math.ceil(lift * BASE * scale / look.cells.n) + line;
  canvas.width = BASE * scale + pad * 2;
  canvas.height = BASE * scale + look.topPad + pad;
  ctx.imageSmoothingEnabled = false;
  // keep the feet on the ground: hide the bottom padding below the window edge
  canvas.style.bottom = `${-(pad - line)}px`;
  look.canvasSize = canvas.width;
  draw(look.frame);
}

function setPet(id) {
  const next = PETS.find((p) => p.id === id);
  if (!next) return;
  queueLayout(async () => {
    await loadPet(next);
    localStorage.setItem("pixkin.pet", id);
    await fitWindow();
    if (pet.mode === "life") {
      setState("happy", 900);
      floatText(next.name);
    }
  });
}

function setSize(size) {
  if (!Object.hasOwn(SIZES, size)) return;
  queueLayout(() => {
    look.size = size;
    localStorage.setItem("pixkin.size", size);
    sizeCanvas();
    return fitWindow();
  });
}

// ---------- drawing ----------
// Move the drawing, not the hover target.
const rub = (pose) => pose === "shy" ? Math.sin(performance.now() / 110) : 0;
const floatLift = (t) => 0.06 - 0.05 * Math.sin(t / 600);
const hdLift = (t) => 1 - Math.round(Math.sin(t / 400));

// flip = true means "moving left". Drawings that already look left are mirrored the other way.
function draw(options = {}) {
  look.frame = options;
  let { pose = "idle", flip = false, offsetY = 0, color = COLORS.body } = options;
  // All painted glances point up-left, including the front-facing pets.
  if (look.pet.facesLeft || (look.pet.painted && pose === "look")) flip = !flip;
  const { n } = look.cells;
  if (look.cells.vector) return drawVector(pose, flip, offsetY);
  ctx.resetTransform();
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  // A little bounce also reads on perfectly symmetric sprites.
  if (pet.state === "wave" || pet.state === "spin") {
    const spin = pet.state === "spin";
    const bounce = Math.sin((performance.now() - pet.since) * Math.PI / (spin ? 200 : 400)) ** 2;
    const squeeze = spin ? 0.28 * bounce : 0;
    const hop = 0.07 * bounce;
    ctx.setTransform(1 - squeeze, 0, 0, 1 - hop, canvas.width * squeeze / 2, canvas.height * look.pet.top * hop);
  }
  if (look.cells.hd) {
    const rows = look.cells[pose] ?? look.cells[POSE_FALLBACK[pose]] ?? look.cells.idle;
    return drawHd(rows, { flip, offsetY, pose });
  }
  const eyes = pose === "blink" || pose === "sleep" || pose === "yawn" || pose === "pat" ? "closed" : "open";
  const grid = look.cells[eyes];
  const scale = SIZES[look.size];
  const cell = (BASE / n) * scale;
  const line = Math.max(1, Math.round(scale)); // outline thickness in screen px
  const pad = Math.ceil(scale) * 2;
  const left = pad + Math.round((pad - line) * rub(pose));
  const at = (x, y) => [left + (flip ? n - 1 - x : x) * cell, look.topPad + (y + offsetY) * cell];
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
  const img = poseImage(pose) ?? poseImage(POSE_FALLBACK[pose]) ?? poseImage("idle");
  if (!img) return;
  const dpr = look.dpr;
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
    case "wave":
      rot = 0.045 * Math.sin((t - pet.since) / 155);
      break;
    case "eat":
      sy = 1 - 0.035 * Math.sin((t - pet.since) / 85) ** 2;
      sx = 1 + (1 - sy) * 0.5;
      break;
    case "pat":
      sy = 1 - 0.075 * Math.sin((t - pet.since) / 310) ** 2;
      sx = 1 + (1 - sy) * 0.45;
      break;
    case "startled": {
      const k = clamp((t - pet.since) / 350, 0, 1);
      const jump = Math.sin(k * Math.PI) * (1 - k);
      dy -= size * 0.13 * jump;
      sy = 1 + 0.075 * jump;
      sx = 1 - 0.05 * jump;
      break;
    }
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
      sy = 1 + 0.02 * Math.sin(t / 700);
      if (img === poseImage("idle")) sy -= 0.08; // squat without sitting art
      sx = 2 - sy;
      break;
    case "worried": // quick small shake
      rot = Math.sin(t / 40) * 0.05;
      sx = 1 - 0.02 * Math.abs(Math.sin(t / 80));
      break;
    case "drum": { // a quick squash and lean on every key or click, alternating sides
      const hit = tapHit(t);
      sy = 1 - 0.08 * hit;
      sx = 1 + 0.05 * hit;
      rot = 0.06 * hit * tap.side;
      if (perch.on && img === poseImage("idle")) sy -= 0.08;
      break;
    }
  }
  if (look.pet.floats) {
    dy -= floatLift(t) * size;
    rot += Math.sin(t / 600 + 1) * 0.05;
  }
  ctx.resetTransform();
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const w = canvas.width / dpr, h = canvas.height / dpr;
  // Derive the body centre from the feet, including the swimmer's normal tilt.
  let cx = w / 2 + Math.sin(rot) * size * sy / 2 + 3 * rub(pose);
  let cy = h - FOOT + dy - Math.cos(rot) * size * sy / 2;
  if (pet.state === "spin") {
    const k = clamp((t - pet.since) / 800, 0, 1);
    const blend = Math.sin(Math.min(k, 1 - k, 0.125) * 4 * Math.PI);
    cx += (w / 2 - cx) * blend;
    cy += (h / 2 - cy) * blend;
    rot += k * 2 * Math.PI;
    const room = 2 * Math.min(cx, w - cx, cy, h - cy) - 2;
    sx = sy = Math.min(1, room / (size * (Math.abs(Math.cos(rot)) + Math.abs(Math.sin(rot)))));
  }
  // Allow for the outer corners when a jump or sway combines with floating.
  const cos = Math.abs(Math.cos(rot)), sin = Math.abs(Math.sin(rot));
  const width = size * (sx * cos + sy * sin);
  const height = size * (sx * sin + sy * cos);
  const fit = Math.min(1, (w - 2) / width, (h - 2) / height);
  sx *= fit;
  sy *= fit;
  const halfW = width * fit / 2 + 1;
  const halfH = height * fit / 2 + 1;
  cx = clamp(cx, halfW, w - halfW);
  cy = clamp(cy, halfH, h - halfH);
  if (reminder && look.pet.edge?.length) {
    const tilt = Math.sin(rot) * (flip ? -1 : 1);
    let top = -Infinity;
    for (const [x, y] of look.pet.edge) top = Math.max(top, y * cos - x * tilt);
    bubble.style.bottom = `${h - cy + size * top + BUBBLE_GAP}px`;
  }
  ctx.setTransform(dpr, 0, 0, dpr, cx * dpr, cy * dpr);
  ctx.rotate(rot);
  ctx.scale((flip ? -1 : 1) * sx, sy);
  ctx.drawImage(img, -size / 2, -size / 2, size, size);
  ctx.resetTransform();
}

function drawHd(rows, { flip, offsetY, pose }) {
  const n = rows.length;
  const scale = SIZES[look.size];
  const cell = (BASE / n) * scale;
  const pad = Math.ceil(scale) * 2;
  const left = pad + Math.round((pad - 1) * rub(pose));
  if (look.pet.floats) offsetY -= hdLift(performance.now());
  for (let y = 0; y < n; y++) {
    const row = rows[y];
    for (let x = 0; x < n; x++) {
      const c = HD_PALETTE[row[x]];
      if (!c) continue;
      ctx.fillStyle = c;
      ctx.fillRect(left + (flip ? n - 1 - x : x) * cell, look.topPad + (y + offsetY) * cell, cell, cell);
    }
  }
}

// Logical pixels from the window bottom. Reserve the highest bob for layout.
function headHeight(peak = false) {
  const { pet, cells } = look;
  if (cells.vector) {
    const lift = pet.floats ? (peak ? 0.11 : floatLift(performance.now())) : 0;
    return FOOT + artSize() * (1 - pet.top + lift);
  }
  const scale = SIZES[look.size];
  const line = Math.round(scale);
  const lift = cells.hd && pet.floats ? (peak ? 2 : hdLift(performance.now())) / cells.n : 0;
  return BASE * scale * (1 - pet.top + lift) + (cells.hd ? line : 2 * line);
}

const BUBBLE_GAP = 8 + 8; // tail and gap

function floatText(text, cls = "") {
  const el = document.createElement("div");
  el.className = `float ${cls}`;
  el.textContent = text;
  fx.appendChild(el);
  // Allow for the final 1.2x scale, even if the stage shrinks mid-flight.
  const half = Math.ceil(el.offsetWidth * 0.6) + 3;
  const height = Math.ceil(el.offsetHeight * 1.2) + 4;
  const bottom = headHeight() + 4;
  const rise = clamp(look.canvasSize + 44 - bottom - height, 0, 28);
  el.style.bottom = `min(${bottom}px, calc(100% - ${height + rise}px))`;
  el.style.marginLeft = `clamp(calc(${half}px - 50%), ${rand(-15, 15)}px, calc(50% - ${half}px))`;
  el.style.setProperty("--rise", `${rise}px`);
  setTimeout(() => el.remove(), 2200);
}

// ---------- Tauri bridge (works without a bundler via withGlobalTauri) ----------
const tauri = window.__TAURI__;
const appWindow = tauri ? tauri.window.getCurrentWindow() : null;
const { PhysicalPosition } = tauri ? tauri.dpi : {};

// ---------- world (physical screen pixels) ----------
const world = {
  x: 0, y: 0, minX: 0, maxX: 0, minY: 0, groundY: 0, scale: 1,
  base: 0, baseHeight: 0, // stage without the reminder
  anchorX: 0, height: 0, // stage centre and feet relative to the OS window
};

let layout = Promise.resolve();
let resizing = 0;
function queueLayout(work) {
  resizing++;
  layout = layout.then(() => moving).then(work).catch(console.error).finally(() => resizing--);
  return layout;
}

// Keep animating during IPC. Only the newest unsent position matters.
let moving = null;
let pendingMove = null;
let lastSentX = null;
let lastSentY = null;
function moveWindow() {
  if (!appWindow) return;
  pendingMove = new PhysicalPosition(Math.round(world.x), Math.round(world.y));
  moving ??= sendMoves().finally(() => { moving = null; });
}

async function sendMoves() {
  while (pendingMove) {
    const pos = pendingMove;
    pendingMove = null;
    if (pos.x === lastSentX && pos.y === lastSentY) continue;
    try {
      await appWindow.setPosition(pos);
      lastSentX = pos.x;
      lastSentY = pos.y;
    } catch (error) {
      console.warn(error);
    }
  }
}

async function measureWorld() {
  const [pos, size, monitor, scale] = await Promise.all([
    appWindow.outerPosition(), appWindow.outerSize(),
    tauri.window.currentMonitor(), appWindow.scaleFactor(),
  ]);
  const current = monitor ?? await tauri.window.primaryMonitor();
  const area = current?.workArea ?? current ?? world.area;
  return { pos, size, area, scale };
}

// Keep an ordinary pet-sized stage inside the expanded reminder window.
async function fitWindow(measured, centered = false) {
  const screen = appWindow ? measured ?? await measureWorld() : null;
  if (look.cells.vector && look.dpr !== (window.devicePixelRatio || 1)) sizeCanvas();
  const baseW = look.canvasSize + 24;
  const baseH = look.canvasSize + 44;
  const expanded = !!reminder;
  const width = expanded ? Math.max(baseW, bubble.offsetWidth + 16) : baseW;
  // The tilt can lift both the bottom corner and the opposite ear.
  const sway = look.pet.vector ? artSize() * (look.pet.floats ? 0.095 : 0.045) : 0;
  const height = expanded ? Math.max(baseH, headHeight(true) + sway + BUBBLE_GAP + bubble.offsetHeight + 4) : baseH;
  let anchor = window.innerWidth / 2;
  const dpi = screen?.scale ?? 1;
  const { base, ...target } = windowSize(baseW, baseH, width, height, dpi);
  const baseHeight = Math.round(baseH * dpi);
  stage.style.width = `${base / dpi}px`;
  stage.style.height = `${baseHeight / dpi}px`;
  if (screen) {
    const { pos, size, area, scale } = screen;
    if (!area) return;
    const floor = area.position.y + area.size.height;
    // Native dragging can resize the window when crossing a DPI boundary.
    const anchorX = world.expanded ? world.anchorX : size.width / 2;
    const centre = centered ? area.position.x + area.size.width / 2 :
      world.height ? pos.x + anchorX : area.position.x + area.size.width * rand(0.25, 0.75);
    const support = perch.on ? yOn(perch.on, scale) : floor;
    const feet = centered || !world.height || perch.on ? support : pos.y + size.height;
    const at = placeWindow(area, target, base, centre, feet, expanded);
    const floorY = Math.min(at.groundY, support - target.height);
    if (!expanded && pet.mode !== "motion" && at.y < floorY) {
      if (pet.mode === "life" && at.y < floorY - 2) dropOff();
      else at.y = floorY;
    }
    anchor = at.anchorX / scale;
    if (expanded) {
      // At an edge, cap the stage's movement as the viewport grows or shrinks.
      const shift = (at.anchorX - base / 2) / scale;
      stage.style.left = `clamp(0px, calc(2 * (100% - ${Math.ceil(base / scale)}px)), ${shift}px)`;
    }
    if (size.width !== target.width || size.height !== target.height || pos.x !== at.x || pos.y !== at.y) {
      await tauri.core.invoke("set_pet_bounds", { x: at.x, y: at.y, ...target });
    }
    Object.assign(world, at, { scale, area, expanded, base, baseHeight, minY: area.position.y });
    if (!expanded && perch.on && feet < world.minY + baseHeight) dropOff();
    lastSentX = at.x;
    lastSentY = at.y;
  }
  if (!screen) stage.style.left = `calc(50% - ${baseW / 2}px)`;
  else if (!expanded && document.body.clientWidth <= Math.ceil(base / dpi)) stage.style.left = "";
  if (expanded && reminder) {
    const left = clamp(anchor - bubble.offsetWidth / 2, 6, (appWindow ? width : innerWidth) - bubble.offsetWidth - 6);
    bubble.style.left = `${left}px`;
    bubble.style.bottom = `${headHeight() + BUBBLE_GAP}px`;
    bubble.style.setProperty("--tail", `${anchor - left - bubble.clientLeft}px`);
  }
}

function checkMonitor() {
  if (hidden) return;
  if (look.cells.vector && look.dpr !== (window.devicePixelRatio || 1)) sizeCanvas();
  if (!appWindow || pet.mode === "motion") return;
  queueLayout(async () => {
    if (pet.mode === "motion") return;
    const measured = await measureWorld();
    if (pet.mode === "motion") return;
    await fitWindow(measured);
  });
}

// ---------- window tops (perches) ----------
const perch = {
  on: null, skip: null, // skip the window we just stepped off
  windows: [], // snapshot for the current fall
  busy: false, version: 0,
};

// Discard results across state, preference or layout changes. Retry on the next tick.
async function refreshWindows(use) {
  if (perch.busy || hidden || document.hidden || resizing) return;
  if (!tauri || !prefs.perch) return use([]);
  const version = perch.version;
  const before = layout;
  perch.busy = true;
  let windows = null;
  try {
    windows = await tauri.core.invoke("window_tops");
  } catch {
    // A failed poll doesn't mean the window closed.
  } finally {
    perch.busy = false;
  }
  if (version !== perch.version || before !== layout || hidden || document.hidden || resizing || !prefs.perch) return;
  use(windows);
}

function dropOff(windows = null) {
  perch.skip = perch.on?.id ?? null;
  perch.on = null;
  perch.windows = windows;
  pet.vy = 0;
  setState("fall", Infinity, "motion");
}

function watchPerch() {
  if (!perch.on || !prefs.perch || pet.mode === "motion") return;
  refreshWindows((windows) => {
    if (!windows) return;
    const on = perch.on;
    const i = windows.findIndex((w) => w.id === on.id);
    const w = windows[i];
    const moved = !w || Math.abs(w.top - on.top) > 1 ||
      Math.abs(w.left - on.left) > 1 || Math.abs(w.right - on.right) > 1;
    if (moved || !topVisible(windows, i, world.x + world.anchorX)) {
      dropOff(windows);
      floatText("!");
    }
  });
}

function jumpTarget(windows) {
  const limit = world.y + world.height - world.baseHeight * 0.5;
  const options = windows.filter((w, i) => yOn(w, world.scale) < limit && canStand(world, windows, i));
  return options[Math.floor(Math.random() * options.length)];
}

function jumpTo(target, windows) {
  const rise = world.y + world.height - yOn(target, world.scale) + world.baseHeight * 0.15;
  dropOff(windows);
  pet.vy = -Math.sqrt(2 * GRAVITY * world.scale * rise);
}

function land(ledge) {
  perch.on = ledge;
  perch.skip = null;
  world.y = ledge ? yOn(ledge, world.scale) - world.height : world.groundY;
  pet.vy = 0;
  relax();
}

// ---------- state machine ----------
let sleepDir = 0;
let sleepLift = 0;
let nextZ = 0;
const pet = {
  state: "idle", mode: "life", since: 0, until: 0,
  dir: 1, // 1 = right, -1 = left
  vy: 0, idleSince: performance.now(),
};

const rand = (min, max) => min + Math.random() * (max - min);

function setState(state, durationMs = 0, mode = "life") {
  if (!canStart(pet.mode, mode)) return false;
  perch.version++;
  sleepDir = 0;
  if (pet.state === "sleep" && state !== "sleep") fx.replaceChildren(); // no leftover "z"
  if (pet.mode === "reminder" && mode !== "reminder") dismissReminder();
  if (state !== "look") following = false;
  if (state !== "idle") sideways = false;
  pet.state = state;
  pet.mode = mode;
  pet.since = performance.now();
  pet.until = pet.since + durationMs;
  if (state === "sleep") nextZ = pet.since + 1500;
  wakeFrame();
  return true;
}

function relax() {
  pet.mode = "life";
  if (pet.state !== "look" && pet.state !== "yawn") pet.idleSince = performance.now();
  if (perch.on) setState("sit", rand(5000, 12000));
  else setState("idle", rand(1500, 3000));
}

function pickNext() {
  if (perch.busy && !perch.on) return;
  const roll = Math.random();
  if (prefs.perch && prefs.wander && !perch.on && !press && roll < 0.12) {
    refreshWindows((windows) => {
      if (press) return;
      const target = windows && jumpTarget(windows);
      if (target) jumpTo(target, windows);
      else chooseActivity(roll);
    });
    return;
  }
  chooseActivity(roll);
}

function chooseActivity(roll) {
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
  } else if (perch.on) {
    setState("sit", rand(5000, 12000));
  } else {
    setState("idle", rand(1500, 4000));
  }
}

// One timer. A state change replaces even a pending slow frame.
let frameTimer = null;
let lastFrame = 0;
let nextFrame = 0;

// Moving the OS window is the costliest part of walking: only a fast walk needs 60 fps.
function frameRate() {
  if (pet.state === "walk") return prefs.speed === "fast" ? 60 : 30;
  if (pet.state === "drum") return 30;
  if (pet.state === "sleep") return 12;
  return FAST.has(pet.state) ? 60 : 24;
}

function wakeFrame() {
  clearTimeout(frameTimer);
  nextFrame = performance.now();
  frameTimer = hidden ? null : setTimeout(frame, 0);
}

function frame() {
  frameTimer = null;
  const now = performance.now();
  const ticks = clamp(now - Math.max(lastFrame, pet.since), 0, 100) / TICK_MS;
  lastFrame = now;
  try {
    if (!hidden && !resizing) step(now, ticks);
  } finally {
    if (!hidden && frameTimer === null) {
      const fps = frameRate();
      const interval = 1000 / fps;
      nextFrame += interval;
      if (nextFrame <= now) nextFrame = now + interval;
      frameTimer = setTimeout(frame, Math.max(0, nextFrame - performance.now()));
    }
  }
}

function step(now, ticks) {
  const phase = now / TICK_MS;
  if (pendingReminder && now >= pendingReminder.until) pendingReminder = null;
  if (pendingReminder && pet.mode !== "motion") return showReminder(pendingReminder.key, true);
  if (pet.mode === "reminder" && now >= reminderEnd) {
    dismissReminder();
    return;
  }
  if (reminder && look.cells.hd && look.pet.floats) bubble.style.bottom = `${headHeight() + BUBBLE_GAP}px`;
  if (pet.mode === "action" && now >= pet.until) {
    if (pet.state === "startled") setState("happy", 900, "action");
    else relax();
  }
  if (away && prefs.sleepy && !manualReminder && pet.mode !== "action") setState("sleep", Infinity, "action");
  updateHover(now);

  switch (pet.state) {
    case "idle": {
      const blinking = phase % 90 < 4;
      const turned = sideways && now - cursor.moved < 2500;
      draw({ pose: turned ? "side" : blinking ? "blink" : "idle", flip: pet.dir < 0 });
      if (now > pet.until) pickNext();
      break;
    }
    case "sit": {
      const blink = phase % 110 < 4 && !poseImage("sit");
      draw({ pose: blink ? "blink" : "sit", flip: pet.dir < 0 });
      if (now > pet.until) pickNext();
      break;
    }
    case "walk": {
      if (now >= pet.until) {
        relax();
        break;
      }
      const bob = Math.floor(phase / 6) % 2;
      const framed = look.cells.hd || look.cells.vector;
      draw({ pose: framed ? `walk${bob}` : "idle", flip: pet.dir < 0, offsetY: framed ? 0 : -bob });
      if (!ticks) break;
      world.x += pet.dir * WALK_SPEEDS[prefs.speed] * world.scale * ticks;
      if (world.x <= world.minX || world.x >= world.maxX) {
        world.x = Math.max(world.minX, Math.min(world.maxX, world.x));
        pet.dir *= -1; // bump into the edge, turn around
      }
      if (perch.on) {
        const lo = perch.on.left + world.base * 0.2 - world.anchorX;
        const hi = perch.on.right - world.base * 0.2 - world.anchorX;
        if (world.x <= lo || world.x >= hi) {
          if (Math.random() < 0.3) dropOff();
          else {
            world.x = clamp(world.x, lo, hi);
            pet.dir *= -1;
            setState("sit", rand(4000, 9000));
          }
        }
      }
      moveWindow();
      break;
    }
    case "sleep": {
      const lift = look.cells.hd && look.pet.floats ? hdLift(now) : 0;
      if (look.cells.vector || sleepLift !== lift || sleepDir !== pet.dir) {
        draw({ pose: "sleep", color: COLORS.sleep, flip: pet.dir < 0 });
        sleepDir = pet.dir;
        sleepLift = lift;
      }
      if (now >= nextZ) {
        floatText("z", "zzz");
        nextZ += (1 + Math.floor((now - nextZ) / 1500)) * 1500;
      }
      if (now > pet.until) relax();
      break;
    }
    case "happy": {
      // a little hop: up then down
      const t = 1 - (pet.until - now) / 900;
      const hop = -Math.round(Math.sin(Math.min(1, Math.max(0, t)) * Math.PI) * 3);
      draw({ pose: "happy", flip: pet.dir < 0, offsetY: hop });
      if (now > pet.until) relax();
      break;
    }
    case "spin": {
      const turn = !look.cells.vector && Math.floor((pet.until - now) / 100) % 2;
      draw({ pose: "happy", flip: turn ? pet.dir > 0 : pet.dir < 0 });
      break;
    }
    case "shy":
    case "yawn":
    case "look":
    case "wave":
    case "eat":
    case "pat":
    case "startled":
      draw({ pose: pet.state, flip: pet.dir < 0 });
      if (now > pet.until) relax();
      break;
    case "worried":
      draw({ pose: "worried", flip: pet.dir < 0, offsetY: phase % 4 < 2 ? -1 : 0 });
      if (now > pet.until) relax();
      break;
    case "drum": {
      // pixel pets hop a cell on each tap; painted ones squash in drawVector
      const hop = !look.cells.vector && tapHit(now) > 0.4 ? -1 : 0;
      draw({ pose: perch.on ? "sit" : "idle", flip: pet.dir < 0, offsetY: hop });
      if (now > pet.until) relax();
      break;
    }
    case "drag": {
      draw({ pose: "drag", flip: pet.dir < 0, offsetY: phase % 10 < 5 ? -1 : 0 });
      if (endingDrag) refreshWindows(finishDrag);
      break;
    }
    case "fall": {
      draw({ pose: pet.vy < 0 ? "happy" : "drag", flip: pet.dir < 0 });
      if (press) break;
      if (!perch.windows) {
        refreshWindows((windows) => { perch.windows = windows ?? []; });
        break;
      }
      const feet = world.y + world.height;
      const fall = fallStep(pet.vy, GRAVITY * world.scale, ticks);
      world.y += fall.dy;
      pet.vy = fall.vy;
      lastFrame -= fall.remaining * TICK_MS; // carry the descent into the next frame
      const ledge = pet.vy > 0 ? landingBetween(world, perch, feet, world.y + world.height) : null;
      if (ledge || (pet.vy >= 0 && world.y >= world.groundY)) land(ledge);
      moveWindow();
      break;
    }
  }
}

// ---------- reminders and time away ----------
const due = {};
let lastWall = Date.now();
let lastTick = performance.now();
let reminder = null;
let pendingReminder = null;
let manualReminder = false;
let reminderId = 0;
let reminderEnd = 0;
let reminderAfter = 0;
let hidden = false;
let away = false;
let previousIdle = 0;
let nextPoll = 0;
let polling = false;
let lastInput = 0;
const awayAsleep = () => pet.state === "sleep" && pet.until === Infinity;

// Count sleep on the wall clock, but preserve remaining time across a rollback.
function wallNow() {
  const now = Date.now();
  const tick = performance.now();
  if (now < lastWall) {
    const shift = now - lastWall - (tick - lastTick);
    for (const key in due) due[key] += shift;
  }
  lastWall = now;
  lastTick = tick;
  return now;
}

function restart(key) {
  due[key] = nextDue(key, prefs, wallNow());
}

function pollAfterCooldown() {
  const remaining = reminderAfter - performance.now();
  if (remaining > 0 && wallNow() + remaining >= Math.min(due.drink, due.rest)) nextPoll = reminderAfter;
}

function dismissReminder() {
  if (!reminder) return;
  reminder = null;
  manualReminder = false;
  bubble.hidden = true;
  bubble.classList.remove("show");
  relax();
  queueLayout(() => fitWindow());
  reminderAfter = performance.now() + 3000;
  pollAfterCooldown();
}
bubble.addEventListener("click", dismissReminder);

function showReminder(key, manual = false) {
  if (typeof key !== "string" || !Object.hasOwn(REMINDERS, key)) return;
  if (hidden || document.hidden) return;
  if (pet.mode === "motion") {
    if (manual) pendingReminder = { key, until: performance.now() + 10000 };
    return;
  }
  if (manual) pendingReminder = null;
  if (manual && pet.mode === "action") relax();
  if (!setState("wave", Infinity, "reminder")) return;
  const id = ++reminderId;
  reminder = key;
  manualReminder = manual;
  if (prefs[key]) restart(key);
  bubble.textContent = REMINDERS[key];
  bubble.style.visibility = "hidden";
  bubble.hidden = false;
  queueLayout(async () => {
    if (!reminder || id !== reminderId) return;
    try {
      await fitWindow();
    } catch (error) {
      if (reminder && id === reminderId) {
        if (prefs[key]) due[key] = wallNow();
        dismissReminder();
      }
      throw error;
    }
    if (!reminder || id !== reminderId) return;
    bubble.style.visibility = "";
    bubble.classList.add("show");
    reminderEnd = performance.now() + 8000;
  });
}

function setHidden(value) {
  if (hidden === value) return;
  perch.version++;
  hidden = value;
  wakeFrame();
  cancelPress();
  dismissReminder();
  if (hidden) {
    pendingReminder = null;
    pendingMove = null;
    if (pet.state === "walk" || pet.state === "fall") {
      pet.vy = 0;
      relax();
    }
  } else {
    queueLayout(() => fitWindow());
    for (const key in REMINDERS) restart(key);
    nextPoll = 0;
  }
}

function resumeInput(animate) {
  lastInput++;
  previousIdle = 0;
  if (!away) return;
  away = false;
  restart("rest");
  due.drink = Math.max(due.drink, wallNow() + 3000);
  if (awayAsleep()) {
    if (animate) {
      setState("startled", 1200, "action");
      floatText("!", "wake");
    } else relax();
  }
}

// Sample before showing anything, including after a suspended computer wakes.
async function checkActivity() {
  if (polling || hidden || document.hidden || performance.now() < nextPoll) return;
  polling = true;
  const input = lastInput;
  try {
    const seconds = tauri ? await tauri.core.invoke("idle_seconds") : 0;
    if (input !== lastInput || hidden || document.hidden) return;
    if (isAway(seconds, previousIdle, away)) {
      away = true;
      if (!manualReminder) dismissReminder();
    } else if (away) resumeInput(true);
    previousIdle = seconds;
    const now = wallNow();
    if (away || reminder || press || performance.now() < reminderAfter || !canStart(pet.mode, "reminder")) return;
    const key = Object.keys(REMINDERS).find((key) => due[key] <= now);
    if (key) showReminder(key);
  } catch (error) {
    console.warn(error);
  } finally {
    polling = false;
    nextPoll = performance.now() + (away ? 1000 : 5000);
    if (!away) pollAfterCooldown();
  }
}

// ---------- cursor and hover ----------
let press = null;
let pointerVersion = 0;
let inside = false;
let hoverAt = Infinity;
let leaveAt = Infinity;
let hoverMoved = 0;
let cursorBusy = false;
let cursor = null;
let following = false;
let sideways = false;
let visibilityAt = 0;

function enterPet(e) {
  pointerVersion++;
  inside = true;
  leaveAt = Infinity;
  hoverMoved = performance.now();
  hoverAt = e.buttons ? Infinity : hoverMoved + 800;
}

function leavePet() {
  pointerVersion++;
  if (!inside) return;
  inside = false;
  hoverAt = Infinity;
  leaveAt = performance.now() + 500;
}

function cancelPress() {
  press = null;
  leavePet();
}

function updateHover(now) {
  if (inside && now - hoverMoved >= 6000) {
    hoverAt = Infinity; // stay disarmed until a fresh entry
    if (pet.state === "shy") relax();
    return;
  }
  if (pet.state === "shy") {
    if (now >= leaveAt) relax();
  } else if (now >= hoverAt && !press && pet.state !== "sleep" && canStart(pet.mode, "hover")) {
    setState("shy", Infinity, "hover");
  }
}

canvas.addEventListener("mouseenter", enterPet);
canvas.addEventListener("mouseleave", cancelPress);
window.addEventListener("blur", cancelPress);

async function pollCursor() {
  if (cursorBusy || document.hidden || (away && performance.now() < visibilityAt)) return;
  cursorBusy = true;
  try {
    if (performance.now() >= visibilityAt) {
      visibilityAt = performance.now() + 1000;
      const check = visibilityAt;
      const visible = await appWindow.isVisible();
      if (check !== visibilityAt) return;
      setHidden(document.hidden || !visible);
    }
    if (hidden || resizing || press || pet.mode === "motion") return;
    const version = pointerVersion;
    const point = await tauri.window.cursorPosition();
    if (version !== pointerVersion || hidden || resizing || pet.mode === "motion") return;
    const x = (point.x - Math.round(world.x)) / world.scale;
    const y = (point.y - Math.round(world.y)) / world.scale;
    const rect = canvas.getBoundingClientRect();
    if (x < rect.left || x >= rect.right || y < rect.top || y >= rect.bottom) leavePet();

    const now = performance.now();
    if (!cursor || point.x !== cursor.x || point.y !== cursor.y) {
      cursor = { x: point.x, y: point.y, moved: now };
      if (inside) hoverMoved = now;
    }
    const dx = x - world.anchorX / world.scale;
    const dy = y - (rect.bottom - (look.pet.vector ? artSize() : BASE * SIZES[look.size]) / 2);
    if (pet.state !== "idle" && pet.state !== "look") return;
    const near = now - cursor.moved < 2500 && Math.hypot(dx, dy) <= 300;
    if (near && Math.abs(dx) > 10) pet.dir = Math.sign(dx);
    if (near && dy < -30) {
      following = true;
      setState("look", 2600);
    } else if (following && pet.state === "look") {
      setState("idle", rand(800, 1800));
    }
    sideways = pet.state === "idle" && !!look.pet.poses?.side && near && Math.abs(dx) > (sideways ? 30 : 42);
  } catch {
    // The window or cursor may be unavailable briefly.
  } finally {
    cursorBusy = false;
  }
}

// ---------- click vs drag ----------
let spinNext = true;
let lastMoved = 0;
let endingDrag = false;

canvas.addEventListener("mousedown", (e) => {
  pointerVersion++;
  hoverAt = Infinity; // wait for a fresh entry after a click
  resumeInput(false);
  if (e.button !== 0 || pet.state === "drag" || endingDrag) return;
  press = { x: e.screenX, y: e.screenY };
});

canvas.addEventListener("mousemove", async (e) => {
  if (!inside) enterPet(e);
  if (e.movementX || e.movementY) hoverMoved = performance.now();
  if (e.buttons === 0) {
    press = null;
    if (pet.state === "drag") endDrag();
    return;
  }
  hoverAt = Infinity;
  if (!press || !(e.buttons & 1)) return;
  if (Math.hypot(e.screenX - press.x, e.screenY - press.y) < DRAG_THRESHOLD) return;
  press = null;
  perch.on = perch.skip = null;
  setState("drag", Infinity, "motion");
  const started = pet.since;
  pet.vy = 0;
  pendingMove = null;
  lastMoved = performance.now();
  await Promise.all([moving, layout]); // finish window updates before native dragging
  if (appWindow && pet.since === started && pet.state === "drag" && !endingDrag && !hidden) {
    try {
      await appWindow.startDragging();
    } catch {
      if (pet.since === started) endDrag();
    }
  }
});

window.addEventListener("mouseup", (e) => {
  if (e.button !== 0) return;
  pointerVersion++;
  if (press) {
    press = null;
    if (setState("happy", 900, "action")) floatText("♥");
  } else if (pet.state === "drag") endDrag();
});

canvas.addEventListener("dblclick", (e) => {
  if (e.button !== 0 || !setState(spinNext ? "spin" : "wave", spinNext ? 800 : 1200, "action")) return;
  spinNext = !spinNext;
});

function endDrag() {
  if (pet.state !== "drag" || endingDrag) return;
  endingDrag = true;
  if (appWindow) queueLayout(() => {
    if (pet.state === "drag" && endingDrag) return fitWindow();
  });
}

// The first tick after native layout settles samples the ledges at release.
function finishDrag(windows) {
  endingDrag = false;
  perch.windows = windows ?? [];
  const feet = world.y + world.height;
  const from = feet - TITLE_BAR * world.scale;
  const ledge = landingBetween(world, perch, from, feet);
  if (ledge) {
    land(ledge);
    moveWindow();
  } else if (world.y < world.groundY - 2) dropOff(perch.windows);
  else relax();
}

// Native dragging can swallow mouseup. A stationary drag may still be held.
let checkingDrag = false;
async function checkDrag() {
  if (pet.state !== "drag" || endingDrag || checkingDrag) return;
  const started = pet.since;
  checkingDrag = true;
  let held;
  try {
    held = await tauri?.core.invoke("primary_button_down");
  } catch {
    // Use the movement timeout when button state is unavailable.
  } finally {
    checkingDrag = false;
  }
  if (started !== pet.since || pet.state !== "drag") return;
  if (held === false || (held == null && performance.now() - lastMoved > 1500)) endDrag();
}
setInterval(checkDrag, 250);

// ---------- typing and clicking along (like Bongo Cat) ----------
// The native side (src-tauri/src/input.rs) only says how many keys / clicks happened,
// never which key or where. Taps are a light "life" reaction: anything else wins.
const TAP_MS = 160; // one tap's squash
const DRUM_HOLD_MS = 700; // keep tapping pose this long after the last key
const NOTE_EVERY = 40; // a ♪ every so many keys in one burst of typing
const WAKE_AFTER = 8; // keys or clicks it takes to wake a napping pet
const tap = { at: -Infinity, side: 1, streak: 0, last: 0, wake: 0 };
const tapHit = (now) => Math.max(0, 1 - (now - tap.at) / TAP_MS);

function onInput({ keys = 0, clicks = 0 } = {}) {
  keys = clamp(Math.floor(Number(keys)) || 0, 0, 50);
  clicks = clamp(Math.floor(Number(clicks)) || 0, 0, 50);
  if (inside || press) clicks = 0; // clicks on the pet itself have their own reactions
  if (!prefs.typing || hidden || document.hidden || away || !(keys + clicks)) return;
  const now = performance.now();
  if (pet.state === "sleep") {
    // a nap it chose itself ends after a little typing; "go to sleep" from the menu doesn't
    if (pet.mode !== "life") return;
    tap.wake += keys + clicks;
    if (tap.wake < WAKE_AFTER) return;
    tap.wake = 0;
    if (setState("startled", 1200, "action")) floatText("!", "wake");
    return;
  }
  tap.wake = 0;
  if (pet.mode !== "life") return;
  if (clicks && cursor) {
    const dx = cursor.x - (world.x + world.anchorX);
    if (Math.abs(dx) > 10) pet.dir = Math.sign(dx); // glance toward the click
  }
  if (pet.state !== "drum" && !setState("drum", DRUM_HOLD_MS)) return;
  pet.until = now + DRUM_HOLD_MS;
  pet.idleSince = now; // someone is clearly here: no dozing off
  tap.at = now;
  tap.side = -tap.side;
  if (keys) {
    const before = now - tap.last < 1500 ? tap.streak : 0;
    tap.streak = before + keys;
    tap.last = now;
    if (Math.floor(tap.streak / NOTE_EVERY) > Math.floor(before / NOTE_EVERY)) floatText("♪");
  }
  wakeFrame();
}

let inputOn = null;
function listenToInput() {
  if (!tauri || inputOn === prefs.typing) return;
  inputOn = prefs.typing;
  tauri.core.invoke("set_input_reactions", { enabled: prefs.typing }).catch((error) => {
    inputOn = null;
    console.warn(error);
  });
}

// ---------- native menu ----------
let menu;
function menuAction(action) {
  if (!canStart(pet.mode, "action")) return;
  resumeInput(false);
  dismissReminder();
  if (action === "settings") return tauri.core.invoke("show_settings");
  if (action === "hide") {
    return tauri.core.invoke("set_pet_visible", { visible: false }).then(() => setHidden(true));
  }
  if (action === "sleep") return setState("sleep", 20000, "action");
  setState(action, action === "eat" ? 2500 : 2000, "action");
  floatText("♥");
}

window.addEventListener("contextmenu", async (e) => {
  e.preventDefault();
  if (e.target !== canvas || !tauri || pet.mode === "motion") return;
  const item = (key, text) => ({ id: "pet-" + key, text, action: () => menuAction(key) });
  try {
    menu ??= tauri.menu.Menu.new({
      items: [
        item("eat", "喂食"), item("pat", "摸摸头"), item("sleep", "去睡觉"),
        { item: "Separator" }, item("settings", "设置…"), item("hide", "隐藏"),
      ],
    });
    await (await menu).popup();
  } catch (error) {
    menu = null;
    console.warn(error);
  }
});

// ---------- start ----------
function recall() {
  if (!appWindow) return;
  cancelPress();
  endingDrag = false;
  pendingMove = null;
  perch.on = perch.skip = null;
  pet.vy = 0;
  setState("idle", Infinity, "motion"); // cancel drag, fall or reminder until placed
  const started = pet.since;
  return queueLayout(async () => {
    try {
      await tauri.core.invoke("set_pet_visible", { visible: true });
      if (pet.since !== started) return;
      visibilityAt = 0; // ignore a visibility poll from before recall
      setHidden(false);
      await fitWindow(undefined, true);
      if (pet.since !== started) return;
    } finally {
      if (pet.since === started) relax();
    }
    if (!hidden && setState("happy", 900, "action")) floatText("♥");
  });
}

async function start() {
  await loadPet(look.pet);
  await queueLayout(() => fitWindow());
  if (tauri) {
    tauri.event.listen("pixkin://pet", (e) => setPet(e.payload));
    tauri.event.listen("pixkin://size", (e) => setSize(e.payload));
    tauri.event.listen("pixkin://pref", (e) => setPref(e.payload.key, e.payload.value));
    tauri.event.listen("pixkin://recall", recall);
    tauri.event.listen("pixkin://remind", (e) => showReminder(e.payload, true));
    tauri.event.listen("pixkin://input", (e) => onInput(e.payload));
    listenToInput();
    appWindow.onMoved(() => { lastMoved = performance.now(); });
    if (!prefs.onTop) appWindow.setAlwaysOnTop(false);
    await tauri.core.invoke("set_pet_visible", { visible: true });
    document.addEventListener("visibilitychange", () => {
      visibilityAt = 0;
      if (document.hidden) setHidden(true);
      else pollCursor();
    });
    setInterval(checkMonitor, 5000);
    setInterval(pollCursor, 150);
    setInterval(watchPerch, 300);
  }
  window.addEventListener("resize", checkMonitor);
  for (const key in REMINDERS) restart(key);
  setState("idle", 1500);
  initAnalogg({ pet, look, setState, floatText, isHidden: () => hidden || document.hidden });
  checkActivity();
  setInterval(checkActivity, 250);
}

start();
