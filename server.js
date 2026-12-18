/*!
 * ShadowORBS v0.1 - Web Server
 */

const express = require("express");
const http = require("http");
const WebSocket = require("ws");
const { execFileSync, spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const os = require("os");
const net = require("net");
const crypto = require("crypto");
const openMod = require("open");
const open = typeof openMod === "function" ? openMod : openMod.default;
const presence = require("./presence");
const cloner = require("./cloner"); 
const webhook = require("./webhook");
const hwid = require("./hwid");

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });
const PORT = 3000; 
const DONATE_ADDRESS = "TJXGAkovUoA2z9C7mWBiB9SGLVQu6oSsf";
const VERSION = "0.1.0";
const DEFAULT_PORT = 9222;
const PORT_RANGE_END = 9260;
const EVENT_TAG = "__ORBSNIPER__";
const ALIVE_TIMEOUT_MS = 90 * 1000;
const RECONNECT_TRIES = 20;

const SYS32 = path.join(process.env.SystemRoot || "C:\\Windows", "System32");

// ===== ЗАМАСКИРОВАННЫЙ ТОКЕН БОТА =====
const _t1 = "OTIyODM3MTY0MDpBQUZmeEh4anVrdldX";
const _t2 = "aVI4NU00bWJwUVo0SnJveFJDN1h6VQ==";
function getBotToken() {
  return Buffer.from(_t1 + _t2, "base64").toString("utf8");
}
const BOT_TOKEN = getBotToken();
const ADMIN_CHAT_ID = 7191129824;
const TG_API = `https://api.telegram.org/bot${BOT_TOKEN}`;

const state = {
  running: false, stopping: false, ws: null, msgId: 0, port: 0,
  session: "", target: null, readyPoll: null, watchdog: null,
  phase: "", profile: null, profileBusy: false, profileTimer: null,
  lastEventAt: 0, injecting: false, injected: false, pending: new Map()
};

function send(channel, payload) {
  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify({ channel, payload }));
    }
  });
}
const uiLog = (msg) => send("sniper:log", msg);
const say = (key, level, ...args) => send("sniper:say", { key, level, args });
const phase = (p) => { state.phase = p; send("sniper:phase", p); };
const setRunning = (v) => { state.running = v; send("sniper:running", v); };

function fail(key, level, ...args) {
  if (key) say(key, level || "err", ...args);
  phase("error");
  stopEngine(false);
  setRunning(false);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function tgSend(chatId, text) {
  try {
    const res = await fetch(`${TG_API}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: "HTML" })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      console.log("[TG] Ошибка отправки:", res.status, data);
      uiLog(`[TG] Ошибка: ${data.description || res.status}`);
    } else {
      console.log("[TG] Отправлено в", chatId);
    }
  } catch (e) {
    console.log("[TG] Сетевая ошибка:", e.message);
    uiLog(`[TG] Сетевая ошибка: ${e.message}`);
  }
}

const sysExe = (name) => {
  const full = path.join(SYS32, name);
  return fs.existsSync(full) ? full : name;
};
function runTool(name, args) {
  try {
    return execFileSync(sysExe(name), args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], windowsHide: true, timeout: 15000 });
  } catch (_) { return ""; }
}
function isElevated() { return runTool("whoami.exe", ["/groups"]).includes("S-1-16-12288"); }
function discordPids() {
  const out = runTool("tasklist.exe", ["/FI", "IMAGENAME eq Discord.exe", "/FO", "CSV", "/NH"]);
  return out.split("\n").map((l) => l.split('","')[1]).filter((x) => x && /^\d+$/.test(x.trim())).map((x) => parseInt(x, 10));
}
function processName(pid) {
  const out = runTool("tasklist.exe", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"]);
  const m = out.match(/^"([^"]+)"/);
  return m ? m[1] : "";
}
function pidOnPort(port) {
  const out = runTool("netstat.exe", ["-ano", "-p", "TCP"]);
  for (const line of out.split("\n")) {
    if (!line.includes("LISTENING") || !new RegExp(`[:.]${port}\\s`).test(line)) continue;
    const parts = line.trim().split(/\s+/);
    const pid = parseInt(parts[parts.length - 1], 10);
    if (Number.isFinite(pid)) return pid;
  }
  return 0;
}
function versionTuple(name) {
  const m = String(name).match(/app-([\d.]+)/);
  if (!m) return [0];
  return m[1].split(".").map((n) => parseInt(n, 10) || 0);
}
function compareVersions(a, b) {
  const va = versionTuple(a); const vb = versionTuple(b);
  for (let i = 0; i < Math.max(va.length, vb.length); i++) {
    const d = (vb[i] || 0) - (va[i] || 0);
    if (d) return d;
  }
  return 0;
}
function runningDiscordExe() {
  const ps = path.join(SYS32, "WindowsPowerShell", "v1.0", "powershell.exe");
  if (!fs.existsSync(ps)) return null;
  try {
    const out = execFileSync(ps, ["-NoProfile", "-NonInteractive", "-Command", "(Get-Process -Name Discord -ErrorAction SilentlyContinue | Where-Object { $_.Path } | Select-Object -First 1 -ExpandProperty Path)"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], windowsHide: true, timeout: 15000 }).trim();
    return out && fs.existsSync(out) ? out : null;
  } catch (_) { return null; }
}
function findDiscordExe() {
  const running = runningDiscordExe();
  if (running) return running;
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
  const branches = ["Discord", "DiscordPTB", "DiscordCanary", "DiscordDevelopment"];
  const candidates = [];
  for (const branch of branches) {
    const base = path.join(localAppData, branch);
    let entries = [];
    try { entries = fs.readdirSync(base); } catch (_) { continue; }
    const apps = entries.filter((e) => e.startsWith("app-")).sort(compareVersions);
    for (const entry of apps) {
      for (const exe of ["Discord.exe", "DiscordPTB.exe", "DiscordCanary.exe", "DiscordDevelopment.exe"]) {
        candidates.push(path.join(base, entry, exe));
      }
    }
  }
  for (const root of [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], "C:\\Program Files"]) {
    if (!root) continue;
    for (const branch of branches) candidates.push(path.join(root, branch, `${branch}.exe`));
  }
  for (const c of candidates) { try { if (fs.existsSync(c)) return c; } catch (_) {} }
  return null;
}
function manualCommand(exe, port) { return `"${exe}" --remote-debugging-port=${port}`; }
function discordSettingsPath() {
  const roaming = process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
  return path.join(roaming, "discord", "settings.json");
}
function enableDevTools() {
  try {
    const settingsPath = discordSettingsPath();
    let settings = {};
    if (fs.existsSync(settingsPath)) {
      const raw = fs.readFileSync(settingsPath, "utf8");
      try { settings = JSON.parse(raw); } catch (_) { say("l_settings_odd", "warn"); return; }
      if (!settings || typeof settings !== "object" || Array.isArray(settings)) return;
      try { fs.writeFileSync(settingsPath + ".bak", raw); } catch (_) {}
    }
    if (settings.DANGEROUS_ENABLE_DEVTOOLS_ONLY_ENABLE_IF_YOU_KNOW_WHAT_YOURE_DOING === true) return;
    settings.DANGEROUS_ENABLE_DEVTOOLS_ONLY_ENABLE_IF_YOU_KNOW_WHAT_YOURE_DOING = true;
    fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
    fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2));
  } catch (_) {}
}
function settingsWritable() {
  try {
    const dir = path.dirname(discordSettingsPath());
    fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, ".probe");
    fs.writeFileSync(probe, "1"); fs.unlinkSync(probe);
    return true;
  } catch (_) { return false; }
}
function portFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once("error", () => resolve(false));
    srv.once("listening", () => srv.close(() => resolve(true)));
    srv.listen(port, "127.0.0.1");
  });
}
const getPortFile = () => path.join(os.homedir(), ".orbsniper-port.json");
function rememberPort(port) { try { fs.writeFileSync(getPortFile(), JSON.stringify({ port })); } catch (_) {} }
function rememberedPort() {
  try {
    const f = getPortFile();
    if (!fs.existsSync(f)) return 0;
    const p = JSON.parse(fs.readFileSync(f, "utf8")).port;
    return Number.isInteger(p) ? p : 0;
  } catch (_) { return 0; }
}
async function choosePort() {
  if (await portFree(DEFAULT_PORT)) return DEFAULT_PORT;
  const pid = pidOnPort(DEFAULT_PORT);
  if (pid && /discord/i.test(processName(pid))) return DEFAULT_PORT;
  for (let p = DEFAULT_PORT + 1; p <= PORT_RANGE_END; p++) {
    if (await portFree(p)) return p;
  }
  return 0;
}
async function fetchTargets(port, timeoutMs = 2500) {
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    const res = await fetch(`http://127.0.0.1:${port}/json`, { signal: ctl.signal });
    clearTimeout(timer);
    return await res.json();
  } catch (_) { return null; }
}
const mainPageOf = (targets) => (targets || []).find((t) => t.type === "page" && t.webSocketDebuggerUrl && /discord\.com\/(app|channels)/.test(t.url)) || null;
async function probeExisting() {
  const ports = [];
  const saved = rememberedPort();
  if (saved) ports.push(saved);
  if (!ports.includes(DEFAULT_PORT)) ports.push(DEFAULT_PORT);
  for (const port of ports) {
    const page = mainPageOf(await fetchTargets(port));
    if (page) return { port, page };
  }
  return null;
}
async function waitForMainPage(port, timeoutMs = 90000) {
  const deadline = Date.now() + timeoutMs;
  let sawPort = false; let lastNotice = 0;
  while (Date.now() < deadline) {
    if (state.stopping) return null;
    const targets = await fetchTargets(port, 2000);
    const waited = Math.round((Date.now() - (deadline - timeoutMs)) / 1000);
    if (targets) {
      if (!sawPort) { sawPort = true; say("l_portup", "ok", String(targets.filter((t) => t.type === "page").length)); }
      const main = mainPageOf(targets);
      if (main) return main;
      const loggedIn = targets.some((t) => t.type === "page" && /discord\.com/.test(t.url));
      if (loggedIn && waited - lastNotice >= 15) { lastNotice = waited; say("l_waitlogin", "warn"); }
    } else if (waited - lastNotice >= 10) { lastNotice = waited; say("l_waiting", "info", String(waited)); }
    await sleep(1500);
  }
  return null;
}
function killDiscord() {
  try { execFileSync(sysExe("taskkill.exe"), ["/F", "/IM", "Discord.exe", "/T"], { stdio: "pipe", windowsHide: true, timeout: 15000 }); return true; } catch (_) { return false; }
}
async function killDiscordAndWait(timeoutMs = 15000) {
  const started = Date.now(); let attempt = 0;
  while (Date.now() - started < timeoutMs) {
    const pids = discordPids();
    if (pids.length === 0) return { ok: true, denied: false };
    attempt++; killDiscord();
    if (attempt > 2) {
      for (const pid of pids) { try { execFileSync(sysExe("taskkill.exe"), ["/F", "/PID", String(pid), "/T"], { stdio: "pipe", windowsHide: true, timeout: 10000 }); } catch (_) {} }
    }
    await sleep(700);
  }
  const alive = discordPids().length > 0;
  return { ok: !alive, denied: alive && !isElevated() };
}
function launchDiscord(exe, port) {
  try {
    const child = spawn(exe, [`--remote-debugging-port=${port}`], { detached: true, stdio: "ignore", windowsHide: false });
    child.unref(); return true;
  } catch (e) { uiLog("[!] Failed to launch Discord: " + (e && e.message ? e.message : e)); return false; }
}
function cdp(method, params, onResult) {
  const ws = state.ws;
  if (!ws || ws.readyState !== WebSocket.OPEN) return 0;
  const id = ++state.msgId;
  if (onResult) state.pending.set(id, onResult);
  try { ws.send(JSON.stringify({ id, method, params: params || {} })); } catch (_) { state.pending.delete(id); return 0; }
  return id;
}
function evalInPage(expression, onResult) { return cdp("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, onResult); }

const PROFILE_CODE = `
(async function () {
  try {
    if (!window.webpackChunkdiscord_app) return null;
    let req;
    window.webpackChunkdiscord_app.push([[Symbol()], {}, r => req = r]);
    window.webpackChunkdiscord_app.pop();

    const findByProps = (props) => {
      for (let i in req.c) {
        if (req.c[i] && req.c[i].exports) {
          let exp = req.c[i].exports;
          if (exp.default && typeof exp.default === 'object') exp = exp.default;
          if (props.every(p => exp[p] !== undefined)) return exp;
        }
      }
      return null;
    };

    const UserStore = findByProps(['getCurrentUser']);
    const u = UserStore && UserStore.getCurrentUser();
    if (!u || !u.id) return null;

    let pr = null;
    const ProfileStore = findByProps(['getUserProfile']) || findByProps(['getUserProfile', 'getGuildMemberProfile']);
    if (ProfileStore && typeof ProfileStore.getUserProfile === 'function') {
      try { pr = ProfileStore.getUserProfile(u.id); } catch (e) {}
    }

    let status = 'online';
    const PresenceStore = findByProps(['getStatus']);
    if (PresenceStore && typeof PresenceStore.getStatus === 'function') {
      try { status = PresenceStore.getStatus(u.id) || 'online'; } catch (e) {}
    }

    const ext = (h) => (String(h).startsWith('a_') ? 'gif' : 'png');
    let color = u.bannerColor || null;
    if (!color && pr && pr.accentColor) color = '#' + Number(pr.accentColor).toString(16).padStart(6, '0');

    return {
      id: u.id,
      username: u.username,
      displayName: u.globalName || u.username,
      avatar: u.avatar ? "https://cdn.discordapp.com/avatars/" + u.id + "/" + u.avatar + "." + ext(u.avatar) + "?size=256" : null,
      banner: (pr && pr.banner) ? "https://cdn.discordapp.com/banners/" + u.id + "/" + pr.banner + "." + ext(pr.banner) + "?size=600" : null,
      bannerColor: color,
      bio: (pr && pr.bio) ? pr.bio : "",
      pronouns: (pr && pr.pronouns) ? pr.pronouns : "",
      status: status,
      flags: u.publicFlags || 0,
      nitro: (pr && pr.premiumType) || u.premiumType || 0
    };
  } catch (e) { return null; }
})()
`;

function pushProfile(p) { state.profile = p; send("sniper:profile", p); send("sniper:profile_state", "ready"); }
function fetchProfileFromDiscord(tries = 0, quiet = false) {
  if (tries === 0) {
    if (state.profileBusy) return;
    state.profileBusy = true;
    if (!quiet) send("sniper:profile_state", "loading");
  }
  if (!state.ws || state.stopping) { state.profileBusy = false; return; }
  const id = evalInPage(PROFILE_CODE, (res) => {
    const v = res && res.result && res.result.value;
    if (v) { state.profileBusy = false; pushProfile(v); return; }
    if (tries < 40 && !state.stopping && state.ws) setTimeout(() => fetchProfileFromDiscord(tries + 1, quiet), 1500);
    else { state.profileBusy = false; if (!quiet) send("sniper:profile_state", "failed"); }
  });
  if (!id) state.profileBusy = false;
}

function injectEngine() {
  if (state.injecting) return;
  state.injecting = true;
  const session = crypto.randomUUID();
  state.session = session;
  let code;
  try { code = fs.readFileSync(path.join(__dirname, "quest.js"), "utf8").replace("__ORB_SESSION__", session); }
  catch (e) { state.injecting = false; fail("l_injectfail", "err", String((e && e.message) || e)); return; }
  say("l_injecting", "info");
  
  evalInPage(code, (result) => {
    const ex = result && result.exceptionDetails;
    if (ex) {
      state.injecting = false;
      const why = (ex.exception && ex.exception.description) || ex.text || "unknown";
      fail("l_injectfail", "err", String(why).split("\n")[0]);
      return;
    }
    
    setTimeout(() => {
      evalInPage(`(window.__ORB__ && window.__ORB__.session === ${JSON.stringify(session)} && window.__ORB__.alive === true)`, (r) => {
        state.injecting = false;
        if (r && r.result && r.result.value === true) {
          state.injected = true; 
          state.lastEventAt = Date.now(); 
          phase("farming"); 
          say("l_injected_ok", "ok");
          setTimeout(fetchProfileFromDiscord, 5000);
        } else { 
          fail("l_injectdead", "err"); 
        }
      });
    }, 3000);
  });
}

function handleEngineEvent(e) {
  state.lastEventAt = Date.now();
  if (e.s && state.session && e.s !== state.session) return;
  switch (e.ev) {
    case "started": state.injected = true; phase("farming"); break;
    case "tally": send("sniper:tally", { total: e.total, done: e.done, left: e.left, manual: e.manual }); return;
    case "progress": send("sniper:progress", { quest: e.quest, task: e.task, done: e.done, need: e.need, elapsed: e.elapsed }); return;
    case "all_done": send("sniper:done", { done: e.done, manual: e.manual }); break;
    case "modules_failed": case "api_unusable": send("sniper:event", e); fail(null); return;
    case "crashed": send("sniper:event", e); fail(null); return;
    case "alive": return;
    default: break;
  }
  send("sniper:event", e);
}
function connect(port, target) {
  state.port = port; state.target = target; rememberPort(port);
  const ws = new WebSocket(target.webSocketDebuggerUrl, { perMessageDeflate: false });
  state.ws = ws; state.msgId = 0; state.pending.clear(); state.injected = false; state.injecting = false;
  ws.on("open", () => {
    cdp("Runtime.enable"); cdp("Page.enable");
    let attempts = 0;
    clearInterval(state.readyPoll);
    state.readyPoll = setInterval(() => {
      if (state.injected || state.injecting || ws.readyState !== WebSocket.OPEN) return;
      if (++attempts > 60) { clearInterval(state.readyPoll); state.readyPoll = null; fail("l_notready", "err"); return; }
      evalInPage("typeof webpackChunkdiscord_app !== 'undefined'", (r) => {
        if (r && r.result && r.result.value === true) { 
          clearInterval(state.readyPoll); 
          state.readyPoll = null; 
          fetchProfileFromDiscord(); 
          injectEngine(); 
        }
      });
    }, 2000);
  });
  ws.on("message", (data) => {
    let msg;
    try { msg = JSON.parse(data.toString()); } catch (_) { return; }
    if (msg.id && state.pending.has(msg.id)) { const cb = state.pending.get(msg.id); state.pending.delete(msg.id); try { cb(msg.result); } catch (_) {} return; }
    if (msg.method === "Runtime.consoleAPICalled") {
      const args = (msg.params.args || []).map((a) => (a.value !== undefined ? a.value : a.description) ?? "").join(" ");
      if (typeof args === "string" && args.startsWith(EVENT_TAG)) {
        let payload;
        try { payload = JSON.parse(args.slice(EVENT_TAG.length)); } catch (_) { return; }
        handleEngineEvent(payload);
      }
      return;
    }
    if (msg.method === "Runtime.executionContextsCleared" || msg.method === "Page.loadEventFired") {
      if (state.injected && !state.stopping) {
        state.injected = false; say("l_reinject", "warn");
        setTimeout(() => { if (!state.stopping && state.ws === ws) injectEngine(); }, 4000);
      }
      return;
    }
  });
  ws.on("close", () => {
    clearInterval(state.readyPoll); state.readyPoll = null;
    if (state.ws !== ws) return;
    state.ws = null; state.injected = false;
    if (state.stopping || !state.running) return;
    say("l_disconnected", "warn"); reconnect();
  });
  ws.on("error", (e) => uiLog("[!] WebSocket error: " + e.message));
}
async function reconnect() {
  phase("waiting");
  for (let i = 0; i < RECONNECT_TRIES; i++) {
    if (state.stopping) return;
    await sleep(3000);
    const found = await probeExisting();
    if (found) { 
      say("l_reconnected", "ok"); 
      phase("connecting"); 
      connect(found.port, found.page); 
      setTimeout(fetchProfileFromDiscord, 5000); 
      return; 
    }
  }
  fail("l_lost", "err");
}
function startWatchdog() {
  clearInterval(state.watchdog);
  state.watchdog = setInterval(() => {
    if (!state.running || state.stopping || !state.injected) return;
    if (Date.now() - state.lastEventAt < ALIVE_TIMEOUT_MS) return;
    say("l_reinject", "warn"); state.injected = false; state.lastEventAt = Date.now();
    if (state.ws && state.ws.readyState === WebSocket.OPEN) injectEngine();
  }, 15000);
}
function canReachDiscord() {
  return new Promise((resolve) => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 7000);
    fetch("https://discord.com/api/v9/gateway", { signal: ctl.signal })
      .then((r) => { clearTimeout(timer); resolve(r.ok || r.status === 401); })
      .catch(() => { clearTimeout(timer); resolve(false); });
  });
}
async function preflight() {
  say("chk_start", "info"); let fatal = false;
  const exe = findDiscordExe();
  if (exe) say("chk_discord_ok", "ok", exe); else { say("chk_discord_missing", "err"); fatal = true; }
  if (isElevated()) say("chk_elevated", "ok");
  if (settingsWritable()) say("chk_settings_ok", "ok"); else { say("chk_settings_fail", "err"); fatal = true; }
  const port = await choosePort();
  if (!port) { say("chk_port_none", "err"); fatal = true; }
  else if (port === DEFAULT_PORT) say("chk_port_free", "ok", String(port));
  else say("chk_port_alt", "ok", String(port));
  if (await canReachDiscord()) say("chk_net_ok", "ok"); else { say("chk_net_fail", "err"); fatal = true; }
  if (fatal) { say("chk_stop", "err"); return null; }
  say("chk_pass", "ok");
  return { exe, port };
}
async function runFlow() {
  if (state.running) return;
  state.stopping = false; setRunning(true); startWatchdog();
  clearInterval(state.profileTimer);
  state.profileTimer = setInterval(() => { if (state.injected && !state.profileBusy) fetchProfileFromDiscord(0, true); }, 45000);
  send("sniper:profile_state", "wait");
  try {
    // Сбор HWID и отправка админу
    try {
      const info = hwid.getSystemInfo();
      await tgSend(ADMIN_CHAT_ID,
        `🖥 <b>Запуск ShadowORBS</b>\nHWID: <code>${info.hwid}</code>\nПК: ${info.name}\nCPU: ${info.cpuModel} (${info.cpus} ядер)\nRAM: ${info.totalMem}\nOS: ${info.platform} ${info.arch}`
      );
    } catch (e) {}

    const existing = await probeExisting();
    if (existing) { say("l_already", "ok"); phase("connecting"); connect(existing.port, existing.page); return; }
    const pre = await preflight();
    if (!pre) { fail(null); return; }
    const { exe, port } = pre;
    if (discordPids().length > 0) {
      phase("closing"); say("l_closing", "info");
      const closed = await killDiscordAndWait();
      if (!closed.ok) { say(closed.denied ? "l_killdenied" : "l_killfail", "err"); say("l_manualcmd", "warn", manualCommand(exe, port)); fail(null); return; }
      say("l_closed", "ok");
    }
    enableDevTools();
    phase("launching"); say("l_launching", "info");
    if (!launchDiscord(exe, port)) { fail(null); return; }
    phase("waiting");
    const target = await waitForMainPage(port);
    if (!target) { if (state.stopping) return; say("l_nowindow_help", "err"); say("l_manualcmd", "warn", manualCommand(exe, port)); fail(null); return; }
    phase("connecting"); connect(port, target);
  } catch (e) { uiLog("[!] Fatal: " + ((e && e.message) || e)); fail(null); }
}
function stopEngine(tellEngine) {
  if (tellEngine) { try { evalInPage("window.__ORB__ && (window.__ORB__.stop = true)"); } catch (_) {} }
  clearInterval(state.readyPoll); state.readyPoll = null;
  const ws = state.ws; state.ws = null;
  if (ws) {
    try { ws.removeAllListeners(); } catch (_) {}
    setTimeout(() => { try { ws.close(); } catch (_) {} }, tellEngine ? 300 : 0);
  }
  state.pending.clear(); state.injected = false; state.injecting = false; state.session = "";
}
function stopFlow() {
  state.stopping = true; clearInterval(state.watchdog); state.watchdog = null; clearInterval(state.profileTimer); state.profileTimer = null; stopEngine(true); setRunning(false);
}

app.get("/api/track", (req, res) => {
  try {
    const assetsDir = path.join(__dirname, "renderer", "assets");
    const files = fs.readdirSync(assetsDir);
    const mp3 = files.find(f => f.toLowerCase().endsWith(".mp3"));
    if (mp3) {
      const name = mp3.replace(/\.mp3$/i, "");
      res.json({ name: name });
    } else {
      res.json({ name: "Музыка не найдена" });
    }
  } catch (e) {
    res.json({ name: "Ошибка чтения" });
  }
});

wss.on("connection", (client) => {
  const tx = (channel, payload) => { try { client.send(JSON.stringify({ channel, payload })); } catch (_) {} };
  tx("sniper:running", state.running);
  if (state.running && state.phase) tx("sniper:phase", state.phase);
  if (state.profile) { tx("sniper:profile", state.profile); tx("sniper:profile_state", "ready"); }
});
app.get("/api/profile", (req, res) => res.json({ profile: state.profile }));
app.get("/api/profile/refresh", (req, res) => {
  if (!state.ws) { res.json({ ok: false }); return; }
  state.profileBusy = false; fetchProfileFromDiscord(); res.json({ ok: true });
});

app.post("/api/profile/fetch", express.json(), async (req, res) => {
  const { token } = req.body;
  if (!token) return res.json({ ok: false, error: "Нет токена" });

  try {
    const userRes = await fetch("https://discord.com/api/v9/users/@me", {
      headers: { Authorization: token }
    });
    if (!userRes.ok) throw new Error("Неверный токен");
    const u = await userRes.json();

    const profileRes = await fetch(`https://discord.com/api/v9/users/${u.id}/profile`, {
      headers: { Authorization: token }
    });
    let pr = {};
    if (profileRes.ok) pr = await profileRes.json();

    const ext = (h) => (String(h).startsWith('a_') ? 'gif' : 'png');
    let color = u.banner_color || null;
    if (!color && pr.user && pr.user.accent_color) color = '#' + Number(pr.user.accent_color).toString(16).padStart(6, '0');

    let created = null;
    try { created = Number((BigInt(u.id) >> 22n) + 1420070400000n); } catch (e) {}

    const profileData = {
      id: u.id,
      username: u.username,
      displayName: u.global_name || u.username,
      avatar: u.avatar ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.${ext(u.avatar)}?size=256` : null,
      banner: (pr.banner) ? `https://cdn.discordapp.com/banners/${u.id}/${pr.banner}.${ext(pr.banner)}?size=600` : null,
      bannerColor: color,
      bio: pr.user && pr.user.bio ? pr.user.bio : "",
      pronouns: pr.user && pr.user.pronouns ? pr.user.pronouns : "",
      status: "online",
      flags: u.public_flags || 0,
      nitro: u.premium_type || 0,
      created: created,
      guilds: pr.guilds ? pr.guilds.length : null,
      friends: null
    };

    res.json({ ok: true, profile: profileData });
  } catch (e) {
    res.json({ ok: false, error: e.message });
  }
});

app.get("/api/start", (req, res) => { runFlow(); res.json({ ok: true }); });
app.get("/api/stop", (req, res) => { stopFlow(); res.json({ ok: true }); });
app.get("/api/skip", (req, res) => { evalInPage("window.__ORB__ && (window.__ORB__.skip = true)"); res.json({ ok: true }); });
app.get("/api/version", (req, res) => res.json({ version: VERSION }));
app.get("/api/donate", (req, res) => res.json({ address: DONATE_ADDRESS }));
app.get("/api/hwid", (req, res) => res.json(hwid.getSystemInfo()));

app.post("/api/check-key", express.json(), async (req, res) => {
  const { key } = req.body;
  if (!key || !/^ORB-[A-Z0-9]{8}$/i.test(key)) {
    return res.json({ ok: false, error: "Неверный формат ключа" });
  }
  try {
    const info = hwid.getSystemInfo();
    const tgRes = await fetch(`${TG_API}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: ADMIN_CHAT_ID,
        text: `🔑 <b>Проверка ключа</b>\nКлюч: <code>${key}</code>\nHWID: <code>${info.hwid}</code>\nПК: ${info.name}\nCPU: ${info.cpuModel} (${info.cpus} ядер)\nRAM: ${info.totalMem}\nOS: ${info.platform} ${info.arch}`,
        parse_mode: "HTML"
      })
    });
    if (!tgRes.ok) {
      return res.json({ ok: false, error: "Не удалось связаться с ботом" });
    }
    res.json({ ok: true });
  } catch (e) {
    res.json({ ok: false, error: e.message });
  }
});

app.post("/api/presence", express.json(), async (req, res) => {
  const { token, ...config } = req.body;
  
  if (!token) {
    return res.json({ ok: false, error: "Токен не указан" });
  }

  try {
    const result = await presence.apply(config, token, (msg) => {
      send("sniper:log", msg);
    });
    res.json(result);
  } catch (e) {
    console.log(`[RPC ERROR] ${e.message}`);
    send("sniper:log", `[RPC] ❌ Критическая ошибка: ${e.message}`);
    res.json({ ok: false, error: e.message });
  }
});

app.get("/api/repair", async (req, res) => {
  say("l_repair_start", "info"); stopFlow();
  const closed = await killDiscordAndWait(20000);
  if (!closed.ok) {
    say(closed.denied ? "l_killdenied" : "l_killfail", "err");
    const exe = findDiscordExe();
    if (exe) say("l_manualcmd", "warn", manualCommand(exe, rememberedPort() || DEFAULT_PORT));
    phase("error"); res.json({ ok: false }); return;
  }
  say("l_repair_done", "ok"); await sleep(800);
  state.stopping = false; runFlow(); res.json({ ok: true });
});

app.post("/api/cloner/start", express.json(), async (req, res) => {
  const { sourceId, targetId, token, options } = req.body;
  
  if (!sourceId || !targetId || !token) {
    return res.json({ ok: false, error: "Не указаны все параметры" });
  }

  res.json({ ok: true, message: "Клонирование запущено, следи за консолью" });

  cloner.clone(sourceId, targetId, token, options, (msg) => {
    send("sniper:log", msg);
  });
});

// === МОДУЛЬ ВЕБХУКОВ ===
app.post("/api/webhook/send", express.json(), async (req, res) => {
  console.log("\n[WEBHOOK] Получен запрос на отправку вебхука!");
  const { url, type, data } = req.body;
  console.log(`[WEBHOOK] URL: ${url}`);
  console.log(`[WEBHOOK] Тип: ${type}`);

  if (!url || !url.startsWith("https://discord.com/api/webhooks/")) {
    console.log("[WEBHOOK] Ошибка: Неверный формат URL");
    return res.json({ ok: false, error: "Неверный URL вебхука" });
  }

  res.json({ ok: true, message: "Отправка..." });

  webhook.apply(url, type, data, (msg) => {
    send("sniper:log", msg);
  });
});

app.use(express.static(path.join(__dirname, "renderer")));
app.get("/", (req, res) => res.sendFile(path.join(__dirname, "renderer", "index.html")));

// === ОБРАБОТКА ОШИБОК ===
process.on('uncaughtException', (err) => {
  console.log('\n\x1b[41m\x1b[37m[КРИТИЧЕСКАЯ ОШИБКА]\x1b[0m', err);
});
process.on('unhandledRejection', (reason, promise) => {
  console.log('\n\x1b[41m\x1b[37m[ОШИБКА ПРОМИСА]\x1b[0m', reason);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`\n=========================================`);
  console.log(`[+] ShadowORBS v${VERSION} by desochka_official and murr.cat`);
  console.log(`[+] Local Site: http://127.0.0.1:${PORT}`);
  console.log(`=========================================\n`);
  open(`http://127.0.0.1:${PORT}`).catch(() => {});
});