// Helpers for the browser end-to-end checks: start the Worker locally (wrangler dev against a
// throwaway D1 directory), put a small proxy in front of it that injects a probe script into
// the served page, and run that page in headless Chrome. No Cloudflare login is needed.
import http from "node:http";
import { spawn, execFile, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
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
let onResult = null;
let cookie = ""; // each page load is a new browser profile, so the proxy keeps the sign-in between them
export const forgetCookie = () => { cookie = ""; };
// Creating a Campaign needs a listed address, so every run starts with this one signed in. Pages are signed out until asReferee().
const REFEREE = "referee@example.com";
const REFEREE_COOKIE = "__Host-ts_session=referee";
export const asReferee = () => { cookie = REFEREE_COOKIE; };

// Starts wrangler dev and the proxy. Call stop() when done. vars are extra Worker variables, by name.
export async function start(vars = {}) {
  state = mkdtempSync(join(tmpdir(), "ts-e2e-"));
  const migrate = spawnSync("npx", ["wrangler", "d1", "migrations", "apply", "terminal-state", "--local", "--persist-to", state], { cwd: appDir, encoding: "utf8" });
  if (migrate.status !== 0) throw new Error("migrations failed: " + migrate.stderr + migrate.stdout);
  const session = `INSERT INTO session (token_hash, email, expires_at) VALUES ('${createHash("sha256").update("referee").digest("hex")}', '${REFEREE}', ${Date.now() + 86_400_000})`;
  const signedIn = spawnSync("npx", ["wrangler", "d1", "execute", "terminal-state", "--local", "--persist-to", state, "--command", session], { cwd: appDir, encoding: "utf8" });
  if (signedIn.status !== 0) throw new Error("signing in the Referee failed: " + signedIn.stderr + signedIn.stdout);
  wrangler = spawn("npx", ["wrangler", "dev", "--port", "8799", "--local", "--persist-to", state, ...Object.entries({ REFEREE_EMAILS: REFEREE, ...vars }).flatMap(([k, v]) => ["--var", `${k}:${v}`])], { cwd: appDir, stdio: ["ignore", "pipe", "pipe"], detached: true });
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
    if (req.url === "/__result") { res.end(); onResult?.(JSON.parse(Buffer.concat(chunks).toString())); return; }
    const r = await fetch(UP + req.url, { method: req.method, headers: { "x-link-token": req.headers["x-link-token"] ?? "", "x-campaign": req.headers["x-campaign"] ?? "", "x-character": req.headers["x-character"] ?? "", cookie, "content-type": "application/json" }, body: chunks.length ? Buffer.concat(chunks) : undefined });
    if (r.headers.has("set-cookie")) cookie = r.headers.get("set-cookie").split(";")[0];
    let body = Buffer.from(await r.arrayBuffer());
    if (req.url === "/" || req.url === "/solo") {
      let html = body.toString();
      if (head) html = html.replace("<head>", () => "<head>" + head);
      if (beforeHost) html = html.replace("<script>\n(function () {\n  var SAVE_DELAY_MS", (m) => beforeHost + m);
      html = html.replace(/<\/body>(?![\s\S]*<\/body>)/, () => probe + "</body>");
      body = Buffer.from(html);
    }
    if (r.status === 204) { res.writeHead(204).end(); return; }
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

async function realTime(url, profile) {
  const chrome = spawn(CHROME, ["--headless=new", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--no-sandbox", "--user-data-dir=" + profile, url], { stdio: "ignore", detached: true });
  const closed = new Promise((resolve) => chrome.on("close", resolve));
  let timer;
  try {
    return await new Promise((resolve) => {
      onResult = resolve;
      timer = setTimeout(() => resolve({ error: "no result in 60 s" }), 60000);
    });
  } finally {
    clearTimeout(timer);
    onResult = null;
    try { process.kill(-chrome.pid, "SIGKILL"); } catch { /* already gone */ } // its helper processes too
    await closed;
  }
}

// Loads http://localhost:8800/<hash> in headless Chrome, runs `code` (async, with `o` as the result
// object) 1.5 s after load, and returns `o`. opts.head is a script injected into <head>, before the sheet runs;
// opts.beforeHost runs after the sheet but before the host script. The clock is virtual and WebGL is off, so rolls
// show as words only; opts.page is another page, such as "solo"; opts.size is the window, "390,844" for a phone; opts.webgl runs in real time with software WebGL instead, for the 3D dice.
export async function dump(hash, code, opts = {}) {
  head = opts.head ? `<script>${opts.head}</script>` : "";
  beforeHost = opts.beforeHost ? `<script>${opts.beforeHost}</script>` : "";
  probe = `<script>setTimeout(async()=>{const o={};try{${code}}catch(e){o.err=String(e)};{const pe=document.createElement("pre");pe.id="out";pe.textContent=JSON.stringify(o);document.body.appendChild(pe)}},1500)</script>`;
  if (opts.webgl) probe = probe.replace('const pe=', 'await fetch("/__result",{method:"POST",body:JSON.stringify(o)});const pe=');
  const url = `http://localhost:${PROXY_PORT}/${opts.page ?? ""}${hash}`;
  const profile = mkdtempSync(join(tmpdir(), "ts-chrome-"));
  try {
    if (opts.webgl) return await realTime(url, profile);
    const r = await run(CHROME, ["--headless=new", "--disable-gpu", "--disable-3d-apis", "--no-sandbox", "--user-data-dir=" + profile, "--window-size=" + (opts.size ?? "1200,900"), "--virtual-time-budget=" + (opts.budget ?? 60000), "--dump-dom", url], { maxBuffer: 1 << 27 }).catch((e) => e);
    const m = /<pre id="out">([\s\S]*?)<\/pre>/.exec(r.stdout || "");
    return m ? JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")) : { error: (r.stderr || "").slice(0, 500) };
  } finally {
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

// Direct API helper for setting up and checking server state.
export async function api(method, path, token, body) {
  const res = await fetch(UP + path, { method, headers: { "x-link-token": token ?? "", "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
// A local server that stands in for Resend and keeps the emails. Start the Worker with MAIL_VARS to use it.
export const MAIL_VARS = { RESEND_API_KEY: "test", RESEND_API_URL: "http://localhost:8801" };
export async function mailbox() {
  const mails = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    mails.push(JSON.parse(Buffer.concat(chunks).toString()));
    res.writeHead(200, { "content-type": "application/json" });
    res.end('{"id":"1"}');
  });
  await new Promise((r) => server.listen(8801, r));
  return { mails, close: () => server.close() };
}
// Signs in without the pages, for checks that are not about signing in.
export async function signIn(email, mails) {
  await api("POST", "/api/sign-in/email", undefined, { email });
  const token = /#signin=(\S+)/.exec(mails.at(-1).text)[1];
  const res = await fetch(UP + "/api/sign-in", { method: "POST", headers: { "x-link-token": token } });
  cookie = res.headers.get("set-cookie").split(";")[0];
}
export const tokenOf = (link) => link.split("#")[1].split("=")[1];

// A Campaign on nobody's list, opened by its links.
export async function campaign(name) {
  const send = async (method, path, token, body) => {
    const res = await fetch(UP + path, { method, headers: { "x-link-token": token, cookie: REFEREE_COOKIE, "content-type": "application/json" }, body });
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status}`);
    return res.json();
  };
  const c = await send("POST", "/api/campaigns", "", JSON.stringify({ name }));
  await send("DELETE", "/api/saved", tokenOf(c.gmLink));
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
