// Helpers for the browser end-to-end checks: start the Worker locally (wrangler dev against a
// throwaway D1 directory), put a small proxy in front of it that injects a probe script into
// the served page, and run that page in headless Chrome. No Cloudflare login is needed.
import http from "node:http";
import { spawn, execFile, spawnSync } from "node:child_process";
import { promisify } from "node:util";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const run = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));
const appDir = join(here, "..", "..", "app");
const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
export const UP = "http://localhost:8799";
const PROXY_PORT = 8800;

let wrangler = null;
let proxy = null;
let state = null;
let probe = "";
let head = "";
let beforeHost = "";

// Starts wrangler dev and the proxy. Call stop() when done. vars are extra Worker variables, by name.
export async function start(vars = {}) {
  state = mkdtempSync(join(tmpdir(), "ts-e2e-"));
  const migrate = spawnSync("npx", ["wrangler", "d1", "migrations", "apply", "terminal-state", "--local", "--persist-to", state], { cwd: appDir, encoding: "utf8" });
  if (migrate.status !== 0) throw new Error("migrations failed: " + migrate.stderr + migrate.stdout);
  wrangler = spawn("npx", ["wrangler", "dev", "--port", "8799", "--local", "--persist-to", state, ...Object.entries(vars).flatMap(([k, v]) => ["--var", `${k}:${v}`])], { cwd: appDir, stdio: ["ignore", "pipe", "pipe"], detached: true });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("wrangler dev did not become ready")), 60000);
    const onData = (d) => { if (/Ready on/.test(String(d))) { clearTimeout(timer); resolve(); } };
    wrangler.stdout.on("data", onData);
    wrangler.stderr.on("data", onData);
    wrangler.on("exit", () => reject(new Error("wrangler dev exited")));
  });
  proxy = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const r = await fetch(UP + req.url, { method: req.method, headers: { "x-link-token": req.headers["x-link-token"] ?? "", "content-type": "application/json" }, body: chunks.length ? Buffer.concat(chunks) : undefined });
    let body = Buffer.from(await r.arrayBuffer());
    if (req.url === "/") {
      let html = body.toString();
      if (head) html = html.replace("<head>", () => "<head>" + head);
      if (beforeHost) html = html.replace("<script>\n(function () {\n  var SAVE_DELAY_MS", (m) => beforeHost + m);
      html = html.replace(/<\/body>(?![\s\S]*<\/body>)/, () => probe + "</body>");
      body = Buffer.from(html);
    }
    res.writeHead(r.status, { "content-type": r.headers.get("content-type") ?? "text/plain" });
    res.end(body);
  });
  await new Promise((r) => proxy.listen(PROXY_PORT, r));
}

export function stop() {
  if (proxy) proxy.close();
  if (wrangler) { try { process.kill(-wrangler.pid); } catch { /* already gone */ } }
  if (state) rmSync(state, { recursive: true, force: true });
}

// Loads http://localhost:8800/<hash> in headless Chrome, runs `code` (async, with `o` as the result
// object) 1.5 s after load, and returns `o`. opts.head is a script injected into <head>, before the sheet runs;
// opts.beforeHost runs after the sheet but before the host script.
export async function dump(hash, code, opts = {}) {
  head = opts.head ? `<script>${opts.head}</script>` : "";
  beforeHost = opts.beforeHost ? `<script>${opts.beforeHost}</script>` : "";
  probe = `<script>setTimeout(async()=>{const o={};try{${code}}catch(e){o.err=String(e)};{const pe=document.createElement("pre");pe.id="out";pe.textContent=JSON.stringify(o);document.body.appendChild(pe)}},1500)</script>`;
  const profile = mkdtempSync(join(tmpdir(), "ts-chrome-"));
  try {
    const r = await run(CHROME, ["--headless=new", "--disable-gpu", "--no-sandbox", "--user-data-dir=" + profile, "--virtual-time-budget=" + (opts.budget ?? 60000), "--dump-dom", `http://localhost:${PROXY_PORT}/${hash}`], { maxBuffer: 1 << 27 }).catch((e) => e);
    const m = /<pre id="out">([\s\S]*?)<\/pre>/.exec(r.stdout || "");
    return m ? JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")) : { error: (r.stderr || "").slice(0, 500) };
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
}

// Direct API helper for setting up and checking server state.
export async function api(method, path, token, body) {
  const res = await fetch(UP + path, { method, headers: { "x-link-token": token ?? "", "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
export const tokenOf = (link) => link.split("#")[1].split("=")[1];

export async function campaign(name) {
  const c = (await api("POST", "/api/campaigns", undefined, { name })).body;
  return { gm: tokenOf(c.gmLink), join: tokenOf(c.joinLink) };
}
export async function character(gm, sheet) {
  const made = (await api("POST", "/api/roster/characters", gm)).body;
  await api("PUT", `/api/roster/characters/${made.id}`, gm, { sheet, overwrite: true });
  return { id: made.id, edit: tokenOf(made.editLink) };
}

// Tiny assertion collector: check(name, condition, detail) then finish().
const results = [];
export function check(name, condition, detail) {
  results.push(condition);
  console.log((condition ? "PASS " : "FAIL ") + name + (condition ? "" : " got " + JSON.stringify(detail)));
}
export function finish() {
  const bad = results.filter((x) => !x).length;
  console.log(`${results.length - bad} passed, ${bad} failed`);
  return bad === 0;
}
