// Pixkin — settings window.
// Every change is saved in localStorage (shared with the pet window) and sent to the pet as an event,
// so it takes effect right away. The pet window (pet.js) reads the same keys on start.

import { PETS as MONO_PETS } from "./pets.js";
import { HD_PETS, HD_PALETTE } from "./hd-pets.js";
import { VECTOR_PETS } from "./vector-pets.js";
import { PAINTED_PETS } from "./painted-pets.js";

const tauri = window.__TAURI__;
const emit = (event, payload) => tauri?.event.emit(event, payload);
const invoke = (cmd, args) => (tauri ? tauri.core.invoke(cmd, args) : Promise.resolve(null));
const $ = (id) => document.getElementById(id);

// Same ids and order as pet.js.
const MAIN = PAINTED_PETS.map((p) => ({ ...p, id: `art-${p.id}`, kind: "painted" }));
const OLD_GROUPS = [
  { title: "矢量", pets: VECTOR_PETS.map((p) => ({ ...p, id: `v-${p.id}`, kind: "vector" })) },
  { title: "高清像素", pets: HD_PETS.map((p) => ({ ...p, id: `hd-${p.id}`, kind: "hd" })) },
  { title: "单色像素（analogg 原版）", pets: MONO_PETS.map((p) => ({ ...p, kind: "mono" })) },
];
const ALL = [...MAIN, ...OLD_GROUPS.flatMap((g) => g.pets)];

// On-screen size of the pet in CSS px, per kind — keep in step with pet.js.
const SIZE_PX = {
  painted: { small: 90, medium: 120, large: 160 },
  vector: { small: 80, medium: 110, large: 140 },
  pixel: { small: 64, medium: 96, large: 128 },
};
const sizePx = (pet, size) => (SIZE_PX[pet.kind] ?? SIZE_PX.pixel)[size];

const DEFAULTS = { pet: "art-penguin", size: "medium", speed: "normal", wander: true, sleepy: true, onTop: true, perch: true,
  drink: true, drinkEvery: "45", rest: true, restEvery: "20" };
const BOOL_PREFS = new Set(["wander", "sleepy", "onTop", "perch", "drink", "rest"]);

function get(key) {
  const raw = localStorage.getItem(`pixkin.${key}`);
  if (raw === null) return DEFAULTS[key];
  return BOOL_PREFS.has(key) ? raw !== "0" : raw;
}

function set(key, value) {
  localStorage.setItem(`pixkin.${key}`, BOOL_PREFS.has(key) ? (value ? "1" : "0") : value);
  if (key === "pet") emit("pixkin://pet", value);
  else if (key === "size") emit("pixkin://size", value);
  else emit("pixkin://pref", { key, value });
}

let toastTimer = 0;
function toast(text) {
  const el = $("toast");
  el.textContent = text;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 1600);
}

// ---------- tabs ----------
function bindTabs() {
  document.querySelectorAll(".tab").forEach((tab) =>
    tab.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("on", t === tab));
      document.querySelectorAll(".page").forEach((p) => p.classList.toggle("on", p.id === `page-${tab.dataset.page}`));
    }),
  );
}

// ---------- thumbnails for the older pixel / vector pets ----------
const THUMB = 112; // canvas px

function drawThumb(canvas, pet) {
  const ctx = canvas.getContext("2d");
  canvas.width = canvas.height = THUMB;
  if (pet.kind === "vector") {
    const img = new Image();
    img.onload = () => ctx.drawImage(img, 0, 0, THUMB, THUMB);
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(pet.draw({ eyes: "open" }));
    return;
  }
  canvas.style.imageRendering = "pixelated";
  ctx.imageSmoothingEnabled = false;
  if (pet.kind === "hd") {
    const rows = pet.frames.idle;
    const n = rows.length;
    const cell = THUMB / n;
    rows.forEach((row, y) => {
      for (let x = 0; x < n; x++) {
        const c = HD_PALETTE[row[x]];
        if (!c) continue;
        ctx.fillStyle = c;
        ctx.fillRect(x * cell, y * cell, Math.ceil(cell), Math.ceil(cell));
      }
    });
    return;
  }
  // mono: cream cells with a thin black outline, like on the desktop
  const n = pet.rows.length;
  const pad = 4;
  const cell = (THUMB - pad * 2) / n;
  const each = (fn) =>
    pet.rows.forEach((row, y) => {
      for (let x = 0; x < n; x++) if (row[x] === "#") fn(pad + x * cell, pad + y * cell);
    });
  ctx.fillStyle = "#050505";
  each((x, y) => ctx.fillRect(x - 2, y - 2, cell + 4, cell + 4));
  ctx.fillStyle = "#F4F1EA";
  each((x, y) => ctx.fillRect(x, y, Math.ceil(cell), Math.ceil(cell)));
}

function petPicture(pet) {
  if (pet.kind === "painted") {
    const img = new Image();
    img.src = pet.src;
    img.alt = "";
    img.draggable = false;
    return img;
  }
  const canvas = document.createElement("canvas");
  drawThumb(canvas, pet);
  return canvas;
}

function petCard(pet) {
  const btn = document.createElement("button");
  btn.className = "card";
  btn.dataset.id = pet.id;
  btn.title = pet.name;
  const name = document.createElement("span");
  name.textContent = pet.name;
  btn.append(petPicture(pet), name);
  btn.addEventListener("click", () => choosePet(pet.id));
  return btn;
}

function buildPets() {
  const main = $("main-pets");
  MAIN.forEach((pet) => main.append(petCard(pet)));
  const old = $("old-pets");
  for (const group of OLD_GROUPS) {
    const h = document.createElement("div");
    h.className = "mini-title";
    h.textContent = group.title;
    const grid = document.createElement("div");
    grid.className = "mini";
    group.pets.forEach((pet) => grid.append(petCard(pet)));
    old.append(h, grid);
  }
  markPet(get("pet"));
}

function markPet(id) {
  document.querySelectorAll(".card").forEach((c) => c.classList.toggle("on", c.dataset.id === id));
  // keep an old pet visible if it is the chosen one
  if (!MAIN.some((p) => p.id === id)) $("more").open = true;
}

function choosePet(id) {
  const pet = ALL.find((p) => p.id === id);
  if (!pet) return;
  set("pet", id);
  markPet(id);
  preview.show(pet);
  preview.play("happy");
}

// ---------- live preview ----------
// Shows the chosen pet at its real on-screen size, with the same poses it uses on the desktop.
const POSE_LABELS = {
  idle: "待着",
  walk: "走路",
  happy: "开心",
  look: "张望",
  yawn: "打哈欠",
  sleep: "睡觉",
  drag: "被拎起来",
  sit: "坐着",
  wave: "挥手",
  shy: "害羞",
  eat: "吃东西",
  pat: "被摸头",
  startled: "吓一跳",
  worried: "担心",
};
// walk0/walk1 show up as one "walk" chip; blink is part of idle
const posesOf = (pet) =>
  ["idle", ...new Set(Object.keys(pet.poses ?? {}).map((p) => (p.startsWith("walk") ? "walk" : p)))].filter(
    (p) => POSE_LABELS[p] && p !== "blink",
  );

const preview = {
  pet: null,
  pose: "idle", // the chip that is selected
  timers: [],
  wrap: $("pet-wrap"),
  img: $("preview"),
  canvas: $("preview-canvas"),

  clear() {
    this.timers.forEach(clearInterval);
    this.timers.forEach(clearTimeout);
    this.timers = [];
  },

  frame(name) {
    const p = this.pet;
    if (p.kind !== "painted") return;
    this.img.src = name === "idle" ? p.src : p.poses[name] ?? p.src;
  },

  resize() {
    const px = sizePx(this.pet, get("size"));
    this.wrap.style.width = this.wrap.style.height = `${px}px`;
  },

  show(pet) {
    this.pet = pet;
    $("pet-name").textContent = pet.name;
    const painted = pet.kind === "painted";
    this.img.hidden = !painted;
    this.canvas.hidden = painted;
    if (!painted) drawThumb(this.canvas, pet);
    else buildChips(pet);
    $("poses").hidden = !painted;
    this.resize();
    this.play(painted ? this.pose : "idle");
  },

  // pose: idle | walk | happy | look | yawn | sleep | drag
  play(pose) {
    this.clear();
    const w = this.wrap;
    w.className = "pet-wrap";
    w.classList.toggle("flip", !!this.pet.facesLeft && pose === "walk");
    void w.offsetWidth; // restart CSS animations
    const back = () => this.play(this.pose);
    switch (pose) {
      case "walk": {
        let step = 0;
        this.frame("walk0");
        w.classList.add(this.pet.floats ? "float" : "walk");
        this.timers.push(setInterval(() => this.frame(`walk${++step % 2}`), 200));
        break;
      }
      case "happy":
        this.frame("happy");
        w.classList.add("hop");
        hearts();
        if (this.pose !== "happy") this.timers.push(setTimeout(back, 900));
        else this.timers.push(setTimeout(() => this.play("happy"), 1400));
        break;
      case "drag":
        this.frame("drag");
        w.classList.add("drag");
        break;
      case "sleep":
      case "look":
      case "yawn":
        this.frame(pose);
        w.classList.add(this.pet.floats ? "float" : "breathe");
        break;
      default: {
        this.frame("idle");
        w.classList.add(this.pet.floats ? "float" : "breathe");
        // blink every few seconds
        this.timers.push(
          setInterval(() => {
            this.frame("blink");
            setTimeout(() => this.pose === "idle" && this.frame("idle"), 160);
          }, 3200),
        );
      }
    }
  },
};

function hearts() {
  const fx = $("stage-fx");
  const el = document.createElement("div");
  el.className = "heart";
  el.textContent = "♥";
  el.style.left = `calc(50% + ${Math.round(Math.random() * 40 - 20)}px)`;
  fx.append(el);
  setTimeout(() => el.remove(), 1200);
}

function buildChips(pet) {
  const box = $("poses");
  box.textContent = "";
  const poses = posesOf(pet);
  if (!poses.includes(preview.pose)) preview.pose = "idle";
  for (const pose of poses) {
    const chip = document.createElement("button");
    chip.className = "chip" + (pose === preview.pose ? " on" : "");
    chip.textContent = POSE_LABELS[pose];
    chip.addEventListener("click", () => {
      preview.pose = pose;
      box.querySelectorAll(".chip").forEach((c) => c.classList.toggle("on", c === chip));
      preview.play(pose);
    });
    box.append(chip);
  }
}

function buildPreview() {
  // a pose picture that is not drawn yet falls back to the idle one
  preview.img.addEventListener("error", () => {
    if (preview.pet?.src && !preview.img.src.endsWith(preview.pet.src)) preview.img.src = preview.pet.src;
  });
  // pat on the head
  $("stage").addEventListener("click", () => preview.pet.kind === "painted" ? preview.play("happy") : hearts());
  // preload every pose so switching never flickers
  for (const p of MAIN) Object.values(p.poses).forEach((src) => (new Image().src = src));
  preview.show(ALL.find((p) => p.id === get("pet")) ?? MAIN[0]);
}

// ---------- segmented buttons & switches ----------
function bindControls() {
  document.querySelectorAll(".seg[data-pref]").forEach((seg) => {
    const key = seg.dataset.pref;
    seg.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      set(key, b.dataset.value);
      markSeg(seg, b.dataset.value);
      if (key === "size") preview.resize();
    });
  });
  document.querySelectorAll("input.switch[data-pref]").forEach((input) => {
    input.addEventListener("change", () => {
      set(input.dataset.pref, input.checked);
      syncNeeds();
    });
  });
  syncControls();

  const visible = $("visible");
  visible.addEventListener("change", () => invoke("set_pet_visible", { visible: visible.checked }));

  const autostart = $("autostart");
  autostart.addEventListener("change", async () => {
    const want = autostart.checked;
    autostart.disabled = true;
    try {
      autostart.checked = !!(await invoke("set_autostart", { enabled: want }));
      toast(autostart.checked ? "开机会自动启动" : "已关闭开机启动");
    } catch (err) {
      autostart.checked = !want;
      toast("没能修改开机启动");
      console.error(err);
    }
    autostart.disabled = false;
  });

  $("recall").addEventListener("click", () => {
    emit("pixkin://recall");
    visible.checked = true;
    toast("它回来啦");
  });

  $("reset").addEventListener("click", () => {
    for (const [key, value] of Object.entries(DEFAULTS)) {
      localStorage.removeItem(`pixkin.${key}`);
      set(key, value);
    }
    syncControls();
    markPet(DEFAULTS.pet);
    preview.show(ALL.find((p) => p.id === DEFAULTS.pet));
    toast("已恢复默认设置");
  });

  $("repo").addEventListener("click", () => invoke("open_repo"));
  $("quit").addEventListener("click", () => invoke("quit"));
}

function markSeg(seg, value) {
  seg.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.value === value));
}

function syncNeeds() {
  document.querySelectorAll("[data-needs]").forEach((row) => row.classList.toggle("off", !get(row.dataset.needs)));
}

function syncControls() {
  syncNeeds();
  document.querySelectorAll(".seg[data-pref]").forEach((seg) => markSeg(seg, get(seg.dataset.pref)));
  document.querySelectorAll("input.switch[data-pref]").forEach((input) => (input.checked = get(input.dataset.pref)));
}

// The tray can show / hide the pet while this window is open, so re-read live state on focus.
async function refreshLive() {
  const [visible, autostart] = await Promise.all([invoke("pet_visible"), invoke("get_autostart")]);
  $("visible").checked = visible ?? true;
  $("autostart").checked = !!autostart;
}

async function start() {
  bindTabs();
  buildPets();
  buildPreview();
  bindControls();
  await refreshLive();
  window.addEventListener("focus", refreshLive);
  if (tauri) {
    const version = await tauri.app.getVersion().catch(() => null);
    if (version) $("version").textContent = `版本 ${version}`;
  }
}

start();
