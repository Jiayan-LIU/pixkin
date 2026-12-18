// Pixkin — settings window.
// Every change is saved in localStorage (shared with the pet window) and sent to the pet as an event,
// so it takes effect right away. The pet window (pet.js) reads the same keys on start.

import { PETS as MONO_PETS } from "./pets.js";
import { HD_PETS, HD_PALETTE } from "./hd-pets.js";
import { VECTOR_PETS } from "./vector-pets.js";
import { PAINTED_PETS } from "./painted-pets.js";
import { REMINDERS } from "./pet-logic.js";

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

const DEFAULTS = { pet: "art-penguin", size: "medium", speed: "normal", wander: true, sleepy: true, onTop: true, perch: true, typing: true,
  drink: true, drinkEvery: "45", rest: true, restEvery: "20" };
const BOOL_PREFS = new Set(["wander", "sleepy", "onTop", "perch", "typing", "drink", "rest"]);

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

let toastTimer;
function hideToast() {
  clearTimeout(toastTimer);
  $("toast").classList.remove("show");
  $("toast").textContent = "";
}

function toast(text) {
  if (document.hidden) return;
  clearTimeout(toastTimer);
  $("toast").textContent = text;
  $("toast").classList.add("show");
  toastTimer = setTimeout(hideToast, 1800);
}

// ---------- tabs and keyboard navigation ----------
function bindArrows(buttons) {
  buttons.forEach((button, index) => {
    button.addEventListener("keydown", (event) => {
      const next = {
        ArrowUp: index - 1, ArrowLeft: index - 1,
        ArrowDown: index + 1, ArrowRight: index + 1,
        Home: 0, End: buttons.length - 1,
      }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      const target = buttons[(next + buttons.length) % buttons.length];
      target.focus();
      target.click();
    });
  });
}

function bindTabs() {
  const tabs = document.querySelectorAll(".tab");
  bindArrows(tabs);
  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      if (tab.getAttribute("aria-selected") === "true") return;
      for (const t of tabs) {
        t.setAttribute("aria-selected", t === tab);
        t.tabIndex = t === tab ? 0 : -1;
        $(t.getAttribute("aria-controls")).hidden = t !== tab;
      }
      document.querySelector("main").scrollTop = 0;
      cancelReset();
      hideToast();
      preview.play();
    });
  });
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

function petPicture(pet, src = pet.src) {
  if (pet.kind === "painted") {
    const img = new Image();
    img.src = src;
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
  $("more").addEventListener("toggle", () => {
    if ($("more").open && !$("old-pets").firstChild) {
      buildOldPets();
      markPet(preview.pet.id);
    }
  });
}

function buildOldPets() {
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
}

function markPet(id) {
  document.querySelectorAll(".card").forEach((c) => c.setAttribute("aria-pressed", c.dataset.id === id));
}

function choosePet(id) {
  const pet = ALL.find((p) => p.id === id);
  if (!pet) return;
  set("pet", id);
  preview.show(pet, true);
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
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

const preview = {
  wrap: $("pet-wrap"),
  pose: "idle", // selected chip, even during a pat
  timer: null,

  resize() {
    const px = sizePx(this.pet, get("size"));
    this.wrap.style.width = this.wrap.style.height = `${px}px`;
  },

  show(pet, greet = false) {
    this.pet = pet;
    const painted = pet.kind === "painted";
    if (!painted) $("more").open = true;
    markPet(pet.id);
    $("pet-name").textContent = pet.name;
    this.resize();
    $("poses").hidden = !painted;
    this.frames = { idle: petPicture(pet) };
    if (painted) {
      for (const [pose, src] of Object.entries(pet.poses)) {
        this.frames[pose] = petPicture(pet, src);
      }
      buildChips(pet);
    } else {
      this.pose = "idle";
      $("poses").replaceChildren();
    }
    $("messenger").replaceChildren(petPicture(pet, pet.poses?.wave));
    this.play(greet ? "happy" : this.pose);
  },

  // Keep the previous picture until the requested frame is ready.
  frame(name) {
    const next = this.frames[name] ?? this.frames.idle;
    this.pending = next;
    const display = () => {
      if (this.pending === next && this.wrap.firstChild !== next) this.wrap.replaceChildren(next);
    };
    if (next instanceof HTMLImageElement && !next.complete) {
      next.onload = display;
      next.onerror = () => {
        if (this.pending === next && name !== "idle") this.frame("idle");
      };
    } else if (next.naturalWidth === 0 && name !== "idle") {
      this.frame("idle");
    } else {
      display();
    }
  },

  play(pose = this.pose) {
    clearTimeout(this.timer);
    this.pending = null;
    const w = this.wrap;
    w.removeAttribute("data-pose");
    if (document.hidden || $("page-pet").hidden) return;

    const walk = pose === "walk";
    w.classList.toggle("flip", walk && !!this.pet.facesLeft);
    w.classList.toggle("float", !!this.pet.floats);
    this.frame(walk ? "walk0" : pose);
    void w.offsetWidth; // replay one-shot motions
    w.dataset.pose = pose;

    if (pose !== this.pose) {
      this.timer = setTimeout(() => this.play(), 900);
    } else if (!reducedMotion.matches) {
      // One cancellable timeout covers both halves of a blink or step.
      if (walk) this.alternate("walk1", "walk0", 200, 200);
      if (pose === "idle" && this.frames.blink) this.alternate("blink", "idle", 3200, 160);
    }
  },

  alternate(next, back, delay, duration) {
    this.timer = setTimeout(() => {
      this.frame(next);
      this.alternate(back, next, duration, delay);
    }, delay);
  },
};

function buildChips(pet) {
  const box = $("poses");
  box.replaceChildren();
  const poses = Object.keys(POSE_LABELS).filter((p) => p === "idle" || pet.poses[p === "walk" ? "walk0" : p]);
  if (!poses.includes(preview.pose)) preview.pose = "idle";
  for (const pose of poses) {
    const chip = document.createElement("button");
    chip.className = "chip";
    chip.textContent = POSE_LABELS[pose];
    chip.setAttribute("aria-pressed", pose === preview.pose);
    chip.addEventListener("click", () => {
      preview.pose = pose;
      for (const button of box.children) button.setAttribute("aria-pressed", button === chip);
      preview.play();
    });
    box.append(chip);
  }
}

function buildPreview() {
  $("stage").addEventListener("click", () => preview.play("happy"));
  reducedMotion.addEventListener("change", () => preview.play());
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      hideToast();
      cancelReset();
    }
    preview.play();
  });
  preview.show(ALL.find((p) => p.id === get("pet")) ?? MAIN[0]);
}

function bindReminders() {
  $("bubble").textContent = REMINDERS.drink;
  document.querySelectorAll("[data-reminder]").forEach((group) => {
    const key = group.dataset.reminder;
    const illustrate = () => { $("bubble").textContent = REMINDERS[key]; };
    group.addEventListener("pointerenter", illustrate);
    group.addEventListener("focusin", illustrate);
    group.querySelector(".btn").addEventListener("click", () => {
      illustrate();
      if (!$("visible").checked) return toast("先把桌宠显示出来");
      emit("pixkin://remind", key);
    });
  });
}

// ---------- segmented buttons & switches ----------
let resetTimer;
function cancelReset() {
  clearTimeout(resetTimer);
  resetTimer = null;
  $("reset").textContent = "恢复默认";
  $("reset").classList.remove("confirm");
}

function bindControls() {
  document.querySelectorAll(".seg").forEach((seg) => {
    const key = seg.dataset.pref;
    const buttons = seg.querySelectorAll("button");
    bindArrows(buttons);
    buttons.forEach((button) => {
      button.setAttribute("role", "radio");
      button.addEventListener("click", () => {
        set(key, button.dataset.value);
        markSeg(seg, button.dataset.value);
        if (key === "size") preview.resize();
      });
    });
  });
  document.querySelectorAll(".switch").forEach((input) => {
    input.setAttribute("role", "switch");
    input.setAttribute("aria-label", input.closest("label").querySelector("b").textContent);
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
    if (!resetTimer) {
      $("reset").textContent = "确定恢复？";
      $("reset").classList.add("confirm");
      resetTimer = setTimeout(cancelReset, 3000);
      return;
    }
    cancelReset();
    for (const [key, value] of Object.entries(DEFAULTS)) set(key, value);
    syncControls();
    preview.pose = "idle";
    preview.show(MAIN.find((p) => p.id === DEFAULTS.pet));
    toast("已恢复默认设置");
  });

  $("repo").addEventListener("click", () => invoke("open_repo"));
  $("quit").addEventListener("click", () => invoke("quit"));
}

function markSeg(seg, value) {
  const buttons = seg.querySelectorAll("button");
  const selected = [...buttons].find((b) => b.dataset.value === value);
  for (const button of buttons) {
    button.setAttribute("aria-checked", button === selected);
    button.tabIndex = button === (selected ?? buttons[0]) ? 0 : -1;
  }
}

function syncNeeds() {
  document.querySelectorAll("[data-needs]").forEach((row) => {
    const disabled = !get(row.dataset.needs);
    row.classList.toggle("off", disabled);
    row.querySelectorAll("button, input").forEach((control) => (control.disabled = disabled));
  });
}

function syncControls() {
  syncNeeds();
  document.querySelectorAll(".seg").forEach((seg) => markSeg(seg, get(seg.dataset.pref)));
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
  bindReminders();
  if (tauri) {
    await refreshLive();
    window.addEventListener("focus", refreshLive);
    const version = await tauri.app.getVersion().catch(() => null);
    if (version) $("version").textContent = `版本 ${version}`;
  } else {
    $("visible").checked = true;
  }
}

start();
