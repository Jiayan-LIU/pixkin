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

// Same ids and order as pet.js.
const GROUPS = [
  { title: "手绘", pets: PAINTED_PETS.map((p) => ({ ...p, id: `art-${p.id}`, kind: "painted" })) },
  { title: "桌面风格", pets: VECTOR_PETS.map((p) => ({ ...p, id: `v-${p.id}`, kind: "vector" })) },
  { title: "高清像素", pets: HD_PETS.map((p) => ({ ...p, id: `hd-${p.id}`, kind: "hd" })) },
  { title: "单色像素（analogg 原版）", pets: MONO_PETS.map((p) => ({ ...p, kind: "mono" })) },
];

const DEFAULTS = { pet: "art-penguin", size: "medium", speed: "normal", wander: true, sleepy: true, perch: true, onTop: true };
const BOOL_PREFS = new Set(["wander", "sleepy", "perch", "onTop"]);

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

// ---------- thumbnails ----------
const THUMB = 112; // canvas px (shown at 56 css px)

function drawThumb(canvas, pet) {
  const ctx = canvas.getContext("2d");
  canvas.width = canvas.height = THUMB;
  if (pet.kind === "painted") {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(THUMB / img.naturalWidth, THUMB / img.naturalHeight);
      const w = img.naturalWidth * k, h = img.naturalHeight * k;
      ctx.drawImage(img, (THUMB - w) / 2, (THUMB - h) / 2, w, h);
    };
    img.src = pet.src;
    return;
  }
  if (pet.kind === "vector") {
    const img = new Image();
    img.onload = () => ctx.drawImage(img, 0, 0, THUMB, THUMB);
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(pet.draw({ eyes: "open" }));
    return;
  }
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

function buildPets() {
  const box = document.getElementById("pets");
  const current = get("pet");
  for (const group of GROUPS) {
    const h = document.createElement("h3");
    h.textContent = group.title;
    const grid = document.createElement("div");
    grid.className = "grid";
    for (const pet of group.pets) {
      const btn = document.createElement("button");
      btn.className = "pet" + (pet.id === current ? " on" : "");
      btn.dataset.id = pet.id;
      btn.title = pet.name;
      const canvas = document.createElement("canvas");
      if (pet.kind === "painted" || pet.kind === "vector") canvas.style.imageRendering = "auto";
      drawThumb(canvas, pet);
      const name = document.createElement("span");
      name.textContent = pet.name;
      btn.append(canvas, name);
      btn.addEventListener("click", () => {
        set("pet", pet.id);
        box.querySelectorAll(".pet.on").forEach((el) => el.classList.remove("on"));
        btn.classList.add("on");
      });
      grid.append(btn);
    }
    box.append(h, grid);
  }
}

// ---------- segmented buttons & switches ----------
function bindControls() {
  document.querySelectorAll(".seg[data-pref]").forEach((seg) => {
    const key = seg.dataset.pref;
    const mark = (value) =>
      seg.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.value === value));
    mark(get(key));
    seg.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      set(key, b.dataset.value);
      mark(b.dataset.value);
    });
  });
  document.querySelectorAll("input.switch[data-pref]").forEach((input) => {
    const key = input.dataset.pref;
    input.checked = get(key);
    input.addEventListener("change", () => set(key, input.checked));
  });

  const visible = document.getElementById("visible");
  visible.addEventListener("change", () => invoke("set_pet_visible", { visible: visible.checked }));

  const autostart = document.getElementById("autostart");
  autostart.addEventListener("change", async () => {
    autostart.disabled = true;
    try {
      autostart.checked = !!(await invoke("set_autostart", { enabled: autostart.checked }));
    } catch (err) {
      autostart.checked = !autostart.checked;
      console.error(err);
    }
    autostart.disabled = false;
  });

  document.getElementById("quit").addEventListener("click", () => invoke("quit"));
}

// The tray can show / hide the pet while this window is open, so re-read live state on focus.
async function refreshLive() {
  const [visible, autostart] = await Promise.all([invoke("pet_visible"), invoke("get_autostart")]);
  document.getElementById("visible").checked = visible ?? true;
  document.getElementById("autostart").checked = !!autostart;
}

async function start() {
  buildPets();
  bindControls();
  await refreshLive();
  window.addEventListener("focus", refreshLive);
  if (tauri) {
    const version = await tauri.app.getVersion().catch(() => null);
    if (version) document.getElementById("version").textContent = `Pixkin v${version}`;
  }
}

start();
