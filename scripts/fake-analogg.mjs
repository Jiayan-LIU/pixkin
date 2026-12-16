#!/usr/bin/env node
// Pretend to be analogg, to try the Pixkin bridge by hand (node 22, no dependencies).
//   node scripts/fake-analogg.mjs hello
//   node scripts/fake-analogg.mjs pet
//   node scripts/fake-analogg.mjs agents <waiting> <error> <done> <idle>
//   node scripts/fake-analogg.mjs summon
//   node scripts/fake-analogg.mjs demo
// Add --port N to pick a port. Otherwise bridge.json in the app data dir, then 47815.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const ID = "io.github.jiayanliu.pixkin";
const args = process.argv.slice(2);
let port;
const pi = args.indexOf("--port");
if (pi >= 0) port = Number(args.splice(pi, 2)[1]);

function discover() {
  const dirs = [
    process.env.APPDATA && join(process.env.APPDATA, ID),
    join(homedir(), "Library", "Application Support", ID),
    join(process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share"), ID),
  ].filter(Boolean);
  for (const d of dirs) {
    try {
      const j = JSON.parse(readFileSync(join(d, "bridge.json"), "utf8"));
      if (j.app === "pixkin" && j.port) return j.port;
    } catch {}
  }
  return 47815;
}

async function call(method, path, body) {
  port ??= discover();
  const res = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers: { "X-Pixkin-Client": "fake-analogg", ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(3000),
  });
  const text = await res.text();
  console.log(`${method} ${path} -> ${res.status} ${text}`);
  return res.ok;
}

const agents = (waiting, error, done, idle) => call("POST", "/v1/agents", { waiting, error, done, idle, source: "fake-analogg" });
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));

async function demo() {
  const steps = [
    ["all quiet: pet behaves normally", () => agents(0, 0, 0, 3), 4],
    ["2 conversations waiting: pet waves, bubble '2', repeats every ~20s", () => agents(2, 0, 0, 1), 6],
    ["a task finished (done 0 -> 1): pet hops with a check mark", () => agents(2, 0, 1, 1), 4],
    ["an agent errored: pet looks worried, bubble '!'", () => agents(2, 1, 1, 0), 5],
    ["waiting cleared, error remains: gentle worried look every ~30s", () => agents(0, 1, 1, 0), 5],
    ["summon (knob long-press): pet wakes, waves, bubble note", () => call("POST", "/v1/summon"), 4],
    ["everything cleared: back to normal", () => agents(0, 0, 1, 3), 3],
  ];
  for (const [what, run, wait] of steps) {
    console.log(`\n# ${what}`);
    await run();
    await call("GET", "/v1/pet");
    await sleep(wait);
  }
  console.log("\n# demo finished. (Stop sending and after 60s the pet treats analogg as gone.)");
}

const [cmd, ...rest] = args;
try {
  switch (cmd) {
    case "hello": await call("GET", "/v1/hello"); break;
    case "pet": await call("GET", "/v1/pet"); break;
    case "agents": await agents(...[0, 1, 2, 3].map((i) => Number(rest[i] ?? 0))); break;
    case "summon": await call("POST", "/v1/summon"); break;
    case "demo": await demo(); break;
    default:
      console.log("usage: fake-analogg.mjs [--port N] hello | pet | agents <waiting> <error> <done> <idle> | summon | demo");
      process.exitCode = 2;
  }
} catch (e) {
  console.error(`cannot reach Pixkin on port ${port ?? 47815}: ${e.cause?.code ?? e.message}  (is Pixkin running?)`);
  process.exitCode = 1;
}
