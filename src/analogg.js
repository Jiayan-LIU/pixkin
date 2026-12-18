// Pixkin <-> analogg glue.
// analogg (via the local HTTP bridge in src-tauri/src/bridge.rs) tells us how many agent
// conversations are waiting / errored / done / idle, and when the user "summons" the pet.
// We decide ourselves how to react. In the other direction we report which pet this is and
// what it is doing, so analogg can draw it. Each app works fine without the other.
// Protocol: docs/analogg-bridge.md

const STALE_MS = 60000; // no `agents` update for this long: analogg is gone, back to normal
const MIN_GAP_MS = 1500; // never react more often than this
const WAIT_EVERY_MS = 20000; // repeat the "come look" wave while something is waiting
const ERROR_EVERY_MS = 30000; // repeat a gentle worried look while something is errored
const REPORT_POLL_MS = 200; // so at most 5 reports per second

// Pet state (pet.js) -> action name used by analogg.
const ACTIONS = {
  idle: "idle", blink: "idle", look: "idle", yawn: "idle",
  side: "idle", sit: "idle", shy: "idle", drum: "idle", walk: "walk", sleep: "sleep",
  happy: "happy", eat: "happy", pat: "happy", spin: "happy",
  drag: "hop", fall: "hop", startled: "hop", wave: "call", worried: "error",
};

// What each reaction does: [state, duration ms, bubble text].
const REACTIONS = {
  summon: { priority: 4, state: "wave", ms: 1800, text: "♪" },
  error: { priority: 3, state: "worried", ms: 1600, text: "!" },
  errorAgain: { priority: 3, state: "worried", ms: 1000, text: "" },
  waiting: { priority: 2, state: "wave", ms: 1800, text: (c) => String(c.waiting) },
  done: { priority: 1, state: "happy", ms: 900, text: "✓" },
};

export function petInfo(p) {
  const m = /^(art|v|hd)-(.+)$/.exec(p.id);
  const style = !m ? "mono" : { art: "painted", v: "vector", hd: "hd" }[m[1]];
  return { pet: m ? m[2] : p.id, name: p.name ?? "", style };
}

// api: { pet, look, setState, floatText, isHidden } from pet.js
export function initAnalogg(api) {
  const tauri = window.__TAURI__;
  if (!tauri) return;

  let counts = { waiting: 0, error: 0, done: 0, idle: 0 };
  let lastUpdate = 0; // 0 = analogg not seen (or gone)
  let lastReact = -Infinity;
  let lastMs = 0; // how long the last reaction runs, so the next one doesn't cut it off
  const pending = new Set(); // reactions waiting for their turn; the strongest goes first
  let nextWait = 0;
  let nextError = 0;

  const fresh = () => lastUpdate > 0 && performance.now() - lastUpdate < STALE_MS;
  const busy = () => api.isHidden() || api.pet.mode === "motion" || api.pet.mode === "reminder" ||
    (api.pet.mode === "action" && api.pet.state !== "sleep");

  function queue(name) {
    // error and errorAgain are the same reaction; keep only the louder one
    if (name === "errorAgain" && pending.has("error")) return;
    if (name === "error") pending.delete("errorAgain");
    pending.add(name);
  }

  function onAgents(p = {}) {
    const n = (v) => Math.max(0, Math.floor(Number(v) || 0));
    const next = { waiting: n(p.waiting), error: n(p.error), done: n(p.done), idle: n(p.idle) };
    const now = performance.now();
    const wasFresh = fresh();
    const prev = wasFresh ? counts : { waiting: 0, error: 0, done: next.done, idle: 0 }; // first contact: `done` is just a baseline
    counts = next;
    lastUpdate = now;
    if (next.done > prev.done) queue("done");
    if (next.error > prev.error) {
      queue("error");
      nextError = now + ERROR_EVERY_MS;
    }
    if (next.waiting > prev.waiting) {
      queue("waiting");
      nextWait = now + WAIT_EVERY_MS;
    }
    if (next.error === 0) {
      nextError = 0;
      pending.delete("error");
      pending.delete("errorAgain");
    }
    if (next.waiting === 0) {
      nextWait = 0;
      pending.delete("waiting");
    }
  }

  function onSummon() {
    // a summon is a one-off: it does not count as a heartbeat for the agent counts
    queue("summon");
  }

  function react(name) {
    const r = REACTIONS[name];
    if (!api.setState(r.state, r.ms, "action")) return;
    pending.delete(name);
    const text = typeof r.text === "function" ? r.text(counts) : r.text;
    if (text) api.floatText(text, "badge");
    lastReact = performance.now();
    lastMs = r.ms;
  }

  // Runs a few times a second: stale check, periodic reminders, and delivering queued reactions.
  setInterval(() => {
    const now = performance.now();
    if (lastUpdate && !fresh()) {
      // analogg went quiet: forget everything and act normally again
      counts = { waiting: 0, error: 0, done: 0, idle: 0 };
      lastUpdate = 0;
      nextWait = nextError = 0;
      for (const name of pending) if (name !== "summon") pending.delete(name);
    }
    if (fresh()) {
      if (counts.waiting > 0 && nextWait && now >= nextWait) {
        queue("waiting");
        nextWait = now + WAIT_EVERY_MS;
      }
      if (counts.error > 0 && nextError && now >= nextError) {
        queue("errorAgain");
        nextError = now + ERROR_EVERY_MS;
      }
    }
    if (pending.size && !busy() && now - lastReact >= Math.max(MIN_GAP_MS, lastMs + 300)) {
      const name = [...pending].sort((a, b) => REACTIONS[b].priority - REACTIONS[a].priority)[0];
      react(name);
    }
  }, 250);

  // Report the pet (which one, what it is doing) whenever it changes.
  let lastKey = "";
  const report = () => {
    const info = petInfo(api.look.pet);
    const action = ACTIONS[api.pet.state] ?? "idle";
    const key = `${info.pet}|${info.style}|${action}`;
    if (key === lastKey) return;
    lastKey = key;
    Promise.resolve(tauri.core.invoke("report_pet_state", { state: { ...info, action } })).catch(() => {
      lastKey = ""; // retry on the next tick
    });
  };
  setInterval(report, REPORT_POLL_MS);
  report();

  tauri.event.listen("pixkin://agents", (e) => onAgents(e.payload));
  tauri.event.listen("pixkin://summon", () => onSummon());
}
