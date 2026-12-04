// Pixkin — the pet's brain.
// A tiny state machine: idle → walk → idle → sleep …, plus drag, fall and click reactions.
// The whole window is the pet: we move the OS window around the screen.

import { FRAMES, PALETTE, SPRITE_SIZE } from "./sprites.js";

const SCALE = 6; // 16px sprite → 96px on screen
const WALK_SPEED = 1.5; // physical px per tick (scaled by DPI below)
const TICK_MS = 1000 / 30;
const GRAVITY = 1.2;
const DRAG_THRESHOLD = 4; // px the mouse must move before a press becomes a drag

const canvas = document.getElementById("pet");
const ctx = canvas.getContext("2d");
const fx = document.getElementById("fx");
canvas.width = SPRITE_SIZE * SCALE;
canvas.height = SPRITE_SIZE * SCALE;
ctx.imageSmoothingEnabled = false;

// ---------- Tauri bridge (works without a bundler via withGlobalTauri) ----------
const tauri = window.__TAURI__;
const appWindow = tauri ? tauri.window.getCurrentWindow() : null;
const { PhysicalPosition } = tauri ? tauri.dpi : {};

// ---------- drawing ----------
function draw(frame, { flip = false, offsetY = 0 } = {}) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  if (flip) {
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
  }
  for (let y = 0; y < frame.length; y++) {
    const row = frame[y];
    for (let x = 0; x < row.length; x++) {
      const color = PALETTE[row[x]];
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(x * SCALE, (y + offsetY) * SCALE, SCALE, SCALE);
    }
  }
  ctx.restore();
}

function floatText(text, cls = "") {
  const el = document.createElement("div");
  el.className = `float ${cls}`;
  el.textContent = text;
  el.style.marginLeft = `${Math.round(Math.random() * 30 - 15)}px`;
  fx.appendChild(el);
  setTimeout(() => el.remove(), 2200);
}

// ---------- world (screen) ----------
const world = {
  x: 0,
  y: 0,
  minX: 0,
  maxX: 0,
  groundY: 0,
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
  if (monitor) {
    // workArea excludes the taskbar, so the pet stands on top of it.
    const area = monitor.workArea ?? { position: monitor.position, size: monitor.size };
    world.minX = area.position.x;
    world.maxX = area.position.x + area.size.width - size.width;
    world.groundY = area.position.y + area.size.height - size.height;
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
  if (performance.now() - pet.idleSince > 20000 && roll < 0.5) {
    setState("sleep", rand(6000, 12000));
  } else if (roll < 0.55) {
    pet.dir = Math.random() < 0.5 ? -1 : 1;
    setState("walk", rand(2000, 6000));
  } else {
    setState("idle", rand(1500, 4000));
  }
}

function step() {
  const now = performance.now();
  pet.tick++;

  switch (pet.state) {
    case "idle": {
      const blinking = pet.tick % 90 < 4;
      draw(blinking ? FRAMES.blink[0] : FRAMES.idle[0], { flip: pet.dir < 0 });
      if (now > pet.until) pickNext();
      break;
    }
    case "walk": {
      const frameIdx = Math.floor(pet.tick / 6) % FRAMES.walk.length;
      draw(FRAMES.walk[frameIdx], { flip: pet.dir < 0, offsetY: frameIdx });
      world.x += pet.dir * WALK_SPEED * world.scale;
      if (world.x <= world.minX || world.x >= world.maxX) {
        world.x = Math.max(world.minX, Math.min(world.maxX, world.x));
        pet.dir *= -1; // bump into the edge, turn around
      }
      moveWindow();
      if (now > pet.until) setState("idle", rand(1500, 4000));
      break;
    }
    case "sleep": {
      draw(FRAMES.sleep[0], { offsetY: pet.tick % 60 < 30 ? 0 : 0.5 });
      if (pet.tick % 45 === 0) floatText("z", "zzz");
      if (now > pet.until) setState("idle", rand(1500, 3000));
      break;
    }
    case "happy": {
      // a little hop: up then down
      const t = 1 - (pet.until - now) / 900;
      const hop = -Math.sin(Math.min(1, Math.max(0, t)) * Math.PI) * 3;
      draw(FRAMES.happy[0], { flip: pet.dir < 0, offsetY: hop });
      if (now > pet.until) setState("idle", rand(1000, 2500));
      break;
    }
    case "drag": {
      draw(FRAMES.drag[0], { flip: pet.dir < 0, offsetY: (pet.tick % 10 < 5 ? -0.5 : 0) });
      break;
    }
    case "fall": {
      draw(FRAMES.drag[0], { flip: pet.dir < 0 });
      pet.vy += GRAVITY * world.scale;
      world.y += pet.vy;
      if (world.y >= world.groundY) {
        world.y = world.groundY;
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
async function start() {
  await measureWorld();
  if (appWindow) {
    // start somewhere along the bottom of the screen
    world.x = world.minX + (world.maxX - world.minX) * rand(0.2, 0.8);
    world.y = world.groundY;
    moveWindow();
    await appWindow.show();
    window.addEventListener("resize", () => measureWorld(false));
    // monitor layout can change (unplugging a screen, moving the taskbar…)
    setInterval(async () => {
      if (pet.state === "drag" || pet.state === "fall") return;
      await measureWorld(false);
      if (Math.abs(world.y - world.groundY) > 2) setState("fall");
    }, 5000);
  }
  setState("idle", 1500);
  setInterval(step, TICK_MS);
}

start();
