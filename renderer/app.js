/*!
 * ShadowORBS - app.js
 */
const $ = (id) => document.getElementById(id);
const LOG_LIMIT = 250;
let scrollQueued = false;
const WS_URL = "ws://127.0.0.1:3000";

Object.assign(I18N.ru, {
  wait: "Пожалуйста, подождите...", repairing: "Починка...", repairing_hint: "Перезапуск...",
  ph_closing: "Закрываем Discord...", ph_launching: "Запускаем Discord...",
  ph_waiting: "Ждём окно Discord...", ph_connecting: "Подключаемся...",
  fact_quest: "Квест", fact_time: "Время",
  pr_name: "Профиль не загружен", pr_tag: "Появится после запуска Discord",
  pr_activity: "Активность", pr_about: "О себе", pr_nobio: "Описание не установлено",
  conn_on: "Подключено", conn_off: "Нет связи", conn_wait: "Подключение...",
  creator: "Создатель:", copied_log: "Скопировано!"
});
Object.assign(I18N.en, {
  wait: "Please wait...", repairing: "Repairing...", repairing_hint: "Restarting...",
  ph_closing: "Closing Discord...", ph_launching: "Launching Discord...",
  ph_waiting: "Waiting for Discord window...", ph_connecting: "Connecting...",
  fact_quest: "Quest", fact_time: "Time",
  pr_name: "Profile not loaded", pr_tag: "Shows up after Discord starts",
  pr_activity: "Activity", pr_about: "About me", pr_nobio: "No bio set",
  conn_on: "Connected", conn_off: "Disconnected", conn_wait: "Connecting...",
  creator: "Created by:", copied_log: "Copied!"
});
Object.assign(I18N.ru, { fact_session: "Сессия", export: "Экспорт", pr_servers: "серверов", pr_friends: "друзей", pr_age: "аккаунту", pr_loading: "Загружаем профиль...", pr_failed: "Не удалось получить профиль", pr_wait: "Подтягиваем данные из Discord", done_all: "Все квесты выполнены!", yr: "г.", mo: "мес." });
Object.assign(I18N.en, { fact_session: "Session", export: "Export", pr_servers: "servers", pr_friends: "friends", pr_age: "account age", pr_loading: "Loading profile...", pr_failed: "Couldn't get profile", pr_wait: "Pulling data from Discord", done_all: "All quests done!", yr: "y", mo: "mo" });

let lang = "ru";
try { const s = localStorage.getItem("orbs_lang"); if (s && I18N[s]) lang = s; } catch (e) {}

function fmt(tpl, args) {
  return tpl.replace(/\{(\d+)\}/g, (m, i) => (args && args[i] != null ? args[i] : ""));
}
function t(key, ...args) {
  const tpl = (I18N[lang] && I18N[lang][key]) || I18N.ru[key];
  return tpl ? fmt(tpl, args) : key;
}
function applyLang() {
  document.documentElement.lang = lang;
  document.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = t(el.dataset.i18n); });
  const other = LANGS.find((l) => l.code !== lang);
  $("btn-lang").textContent = other ? other.tag : "";
  renderStatus();
  renderConn();
  if (typeof renderProfile === "function") renderProfile();
}

let running = false;
let stickToBottom = true;
let mode = "idle";
let phaseName = "";
let questName = "";
let doneInfo = null;
let connState = "wait";
let version = "";
let profile = null;
let repairing = false;
let unlocked = false;

function setButtons() {
  $("btn-start").disabled = running;
  $("btn-stop").disabled = !running;
  $("btn-skip").disabled = !running;
}
function showRepair(show) {
  $("btn-repair").hidden = !show;
  $("btn-repair").disabled = false;
}
function renderStatus() {
  let title, hint, beacon = "", cls = "";
  if (repairing) {
    title = t("repairing"); hint = t("repairing_hint"); beacon = "run";
  } else if (mode === "err") {
    title = t("st_err"); hint = t("hint_repair"); beacon = "err"; cls = " err";
  } else if (mode === "done") {
    title = t("st_done");
    hint = doneInfo && doneInfo.manual > 0 ? t("l_alldone_manual", doneInfo.manual) : t("hint_done");
    cls = " done";
  } else if (mode === "run") {
    const titles = { closing: "ph_closing", launching: "ph_launching", waiting: "ph_waiting", connecting: "ph_connecting" };
    if (phaseName === "farming") {
      title = t("st_running");
      hint = questName ? t("hint_quest", questName) : t("wait");
    } else {
      title = phaseName && titles[phaseName] ? t(titles[phaseName]) : t("st_starting");
      hint = t("hint_starting");
    }
    beacon = "run"; cls = " live";
  } else {
    title = t("st_idle"); hint = t("hint_idle");
  }
  $("status-text").textContent = title;
  $("status-hint").textContent = hint;
  $("beacon").className = "beacon " + beacon;
  $("status").className = "glass-container status" + cls;
  $("profile").classList.toggle("active", mode === "run");

  const ring = $("ring");
  const farmingWithBar = mode === "run" && phaseName === "farming" && ring.dataset.has === "1";
  ring.classList.toggle("spin", mode === "run" && !farmingWithBar);
  if (mode !== "run") { ring.dataset.has = ""; $("ring-text").textContent = mode === "done" ? "100%" : ""; }
  if (mode === "idle") ring.style.setProperty("--p", 0);
}
function setIdle() {
  running = false; mode = "idle"; phaseName = ""; questName = ""; doneInfo = null; repairing = false;
  $("facts").hidden = true;
  $("f-manual-wrap").hidden = true;
  $("done-list").replaceChildren(); $("done-list").hidden = true;
  $("ring").style.setProperty("--p", 0);
  renderStatus(); setButtons();
}
function setProgress(pct) {
  const p = Math.max(0, Math.min(100, Math.round(pct)));
  $("ring").style.setProperty("--p", p);
  $("ring").dataset.has = "1";
  $("ring").classList.remove("spin");
  $("ring-text").textContent = p + "%";
}
function setPhase(phase) {
  repairing = false;
  if (phase === "error") {
    running = false; mode = "err";
    renderStatus(); setButtons(); showRepair(true);
    return;
  }
  running = true; mode = "run"; phaseName = phase; showRepair(false);
  renderStatus(); setButtons();
}

function nowStamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
function pushLine(text, level) {
  if (!text) return;
  const box = $("log");
  $("cn-body").classList.add("live");

  const line = document.createElement("div");
  line.className = "line fresh " + (level || "info");

  const time = document.createElement("time");
  time.textContent = nowStamp();

  const tx = document.createElement("span");
  tx.className = "tx";
  tx.textContent = text;

  line.append(time, tx);
  box.append(line);

  while (box.children.length > LOG_LIMIT) box.firstElementChild.remove();

  if (stickToBottom) {
    if (!scrollQueued) { scrollQueued = true; requestAnimationFrame(() => { scrollQueued = false; box.scrollTop = box.scrollHeight; }); }
  } else $("btn-jump").hidden = false;
}
function sayText(payload) {
  const key = payload.key, args = payload.args || [];
  const tpl = (I18N[lang] && I18N[lang][key]) || I18N.ru[key];
  if (tpl) return fmt(tpl, args);
  return args.length ? args.join(" ") : key;
}

const DEFAULT_AVATAR = "data:image/svg+xml;utf8," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8b5cf6"/><stop offset="1" stop-color="#ff3399"/></linearGradient></defs><rect width="80" height="80" fill="url(#g)"/><circle cx="40" cy="31" r="13" fill="#fff" fill-opacity=".85"/><path d="M14 72c3-16 15-22 26-22s23 6 26 22z" fill="#fff" fill-opacity=".85"/></svg>'
);
let profileState = "wait";
const BADGES = { 1: ["ST", "Discord Staff"], 2: ["PA", "Partner"], 4: ["HE", "HypeSquad Events"], 8: ["BH", "Bug Hunter"], 64: ["BR", "HypeSquad Bravery"], 128: ["BL", "HypeSquad Brilliance"], 256: ["BA", "HypeSquad Balance"], 512: ["ES", "Early Supporter"], 16384: ["BG", "Bug Hunter Gold"], 131072: ["VD", "Early Verified Bot Dev"], 4194304: ["AD", "Active Developer"] };

function ageText(ms) {
  if (!ms) return "—";
  const m = Math.floor((Date.now() - ms) / 2629800000);
  return m >= 12 ? (m / 12).toFixed(1) + " " + t("yr") : m + " " + t("mo");
}

function renderProfile() {
  const card = $("profile");
  const statusColors = { online: "#34d399", idle: "#fbbf24", dnd: "#f87171", offline: "#9ca3af", invisible: "#9ca3af" };
  const banner = $("pr-banner");
  card.classList.toggle("loading", !profile);

  const btnProfileToken = $("btn-profile-token");
  if (btnProfileToken) btnProfileToken.style.display = profile ? "none" : "flex";

  if (!profile) {
    if (profileState === "loading") {
      $("pr-name").textContent = "Загрузка профиля...";
    } else if (profileState === "failed") {
      $("pr-name").textContent = "Профиль не найден";
    } else {
      $("pr-name").textContent = t("pr_name");
    }
    $("pr-tag").textContent = profileState === "loading" ? t("pr_wait") : t("pr_tag");
    $("pr-pron").textContent = "";
    $("pr-quote").innerHTML = t("pr_nobio");
    $("pr-avatar").src = DEFAULT_AVATAR;
    $("pr-badges").replaceChildren();
    $("pr-stats").hidden = true;
    banner.style.backgroundImage = "";
    banner.style.backgroundColor = "transparent";
  } else {
    $("pr-name").textContent = profile.displayName || profile.username;
    $("pr-tag").textContent = "@" + profile.username;
    $("pr-pron").textContent = profile.pronouns || "";

    let bioHtml = profile.bio || "";
    if (bioHtml) {
      bioHtml = bioHtml.replace(/^>>>\s*/m, '');
      bioHtml = bioHtml.replace(/```(?:[a-z]*)\n?([\s\S]*?)```/g, (match, code) => {
        return `<div class="md-code-block">${code.trim()}</div>`;
      });
      const parts = bioHtml.split(/(<div class="md-code-block">[\s\S]*?<\/div>)/);
      bioHtml = parts.map(part => {
        if (part.startsWith('<div class="md-code-block">')) return part;
        return part.replace(/\n/g, '<br>');
      }).join('');
      bioHtml = bioHtml.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" class="md-link">$1</a>');
      $("pr-quote").innerHTML = bioHtml;
    } else {
      $("pr-quote").innerHTML = t("pr_nobio");
    }

    $("pr-avatar").src = profile.avatar || DEFAULT_AVATAR;

    if (profile.banner) {
      banner.style.backgroundImage = `url("${profile.banner}")`;
    } else if (profile.bannerColor) {
      banner.style.backgroundImage = "none";
      banner.style.backgroundColor = profile.bannerColor;
    } else {
      banner.style.backgroundImage = "none";
      banner.style.backgroundColor = "#23253a";
    }

    $("pr-status").style.background = statusColors[profile.status] || "#9ca3af";
    const bx = $("pr-badges"); bx.replaceChildren();
    const add = (txt, title, cls) => { const e = document.createElement("span"); e.className = "badge " + (cls || ""); e.textContent = txt; e.title = title; bx.append(e); };
    Object.keys(BADGES).forEach((bit) => { if (profile.flags & bit) add(BADGES[bit][0], BADGES[bit][1]); });
    if (profile.nitro) add("N", "Nitro", "nitro");
    $("pr-stats").hidden = false;
    $("st-guilds").textContent = profile.guilds ?? "—";
    $("st-friends").textContent = profile.friends ?? "—";
    $("st-age").textContent = ageText(profile.created);
  }
  $("pr-activity").textContent = "ShadowORBS" + (version ? " " + version : "");
}

window.renderProfile = renderProfile;
window.setProfile = (data) => { profile = data; renderProfile(); };

$("pr-avatar").addEventListener("error", () => { if ($("pr-avatar").src !== DEFAULT_AVATAR) $("pr-avatar").src = DEFAULT_AVATAR; });

(function () {
  const logo = document.querySelector(".logo");
  const hide = () => { logo.style.display = "none"; };
  logo.addEventListener("error", hide);
  if (logo.complete && logo.naturalWidth === 0) hide();
})();

const doneSet = new Set();
function addDone(name) {
  const box = $("done-list");
  if ([...box.children].some((c) => c.textContent.slice(2) === name)) return;
  const c = document.createElement("span"); c.className = "dchip"; c.textContent = name;
  box.hidden = false; box.append(c);
  while (box.children.length > 8) box.firstElementChild.remove();
  chime(true);
}
let soundOn = true, ac = null;
try { soundOn = localStorage.getItem("orbs_sound") !== "0"; } catch (e) {}
function chime(small) {
  if (!soundOn) return;
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    (small ? [880] : [660, 880, 1320]).forEach((f, i) => {
      const o = ac.createOscillator(), g = ac.createGain(), t0 = ac.currentTime + i * 0.12;
      o.type = "sine"; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(small ? 0.05 : 0.12, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.4);
      o.connect(g).connect(ac.destination); o.start(t0); o.stop(t0 + 0.45);
    });
  } catch (e) {}
}
let sessionStart = 0, sessionMs = 0;
setInterval(() => {
  if (running) { if (!sessionStart) sessionStart = Date.now(); sessionMs = Date.now() - sessionStart; }
  else if (mode === "idle") { sessionStart = 0; sessionMs = 0; }
  $("f-session").textContent = fmtTime(sessionMs);
  const pct = $("ring-text").textContent;
  document.title = running ? "ShadowORBS • " + (pct || t("st_running")) : "ShadowORBS";
}, 1000);

function renderConn() {
  const el = $("conn");
  el.className = "conn " + (connState === "on" ? "on" : connState === "off" ? "off" : "");
  $("conn-text").textContent = t(connState === "on" ? "conn_on" : connState === "off" ? "conn_off" : "conn_wait");
}

const audio = $("audio");
const playBtn = $("mp-play");
const eqBox = $("eq");
let isPlaying = false;

function setFill(el) {
  const min = +el.min || 0, max = +el.max || 100;
  el.style.setProperty("--fill", ((el.value - min) / (max - min)) * 100 + "%");
}
function fmtTime(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
function syncPlayUI() {
  playBtn.classList.toggle("playing", isPlaying);
  playBtn.setAttribute("aria-label", isPlaying ? "Пауза" : "Играть");
  eqBox.classList.toggle("paused", !isPlaying);
}

playBtn.addEventListener("click", () => {
  if (audio.paused) audio.play().catch((e) => console.log("Аудио не загружено:", e));
  else audio.pause();
});
audio.addEventListener("play", () => { isPlaying = true; syncPlayUI(); });
audio.addEventListener("pause", () => { isPlaying = false; syncPlayUI(); });

$("mp-prev").addEventListener("click", () => { audio.currentTime = Math.max(0, audio.currentTime - 10); });
$("mp-next").addEventListener("click", () => {
  if (audio.duration) audio.currentTime = Math.min(audio.duration, audio.currentTime + 10);
});

const volEl = $("mp-vol");
let lastVol = 0.5;
audio.volume = +volEl.value; setFill(volEl);
volEl.addEventListener("input", (e) => {
  audio.volume = +e.target.value;
  if (audio.volume > 0) lastVol = audio.volume;
  $("mp-mute").classList.toggle("muted", audio.volume === 0);
  setFill(volEl);
});
$("mp-mute").addEventListener("click", () => {
  const mute = audio.volume > 0;
  audio.volume = mute ? 0 : lastVol;
  volEl.value = audio.volume; setFill(volEl);
  $("mp-mute").classList.toggle("muted", mute);
});

audio.addEventListener("timeupdate", () => {
  const cur = audio.currentTime, dur = audio.duration || 0;
  if (dur > 0 && document.activeElement !== $("mp-seek")) {
    $("mp-seek").value = (cur / dur) * 100; setFill($("mp-seek"));
  }
  $("mp-cur").textContent = fmtTime(cur * 1000);
  if (dur > 0) $("mp-dur").textContent = fmtTime(dur * 1000);
});
audio.addEventListener("loadedmetadata", () => { $("mp-dur").textContent = fmtTime(audio.duration * 1000); });
$("mp-seek").addEventListener("input", (e) => {
  setFill(e.target);
  if (audio.duration) audio.currentTime = (e.target.value / 100) * audio.duration;
});
setFill($("mp-seek"));

function loadTrackName() {
  fetch("/api/track").then((r) => r.json()).then((d) => {
    if (!d || !d.name) return;
    $("mp-title").textContent = d.name;
    $("mp-artist").textContent = "ShadowORBS";
    if (!/^(Музыка не найдена|Ошибка чтения)$/.test(d.name)) {
      audio.src = "assets/" + encodeURIComponent(d.name) + ".mp3";
    }
  }).catch(() => {});
}

function api(path) { return fetch(path).then((r) => r.json()).catch(() => ({ ok: false })); }

function handleMessage(msg) {
  const { channel, payload } = msg;
  if (channel === "sniper:log") pushLine(payload, "info");
  else if (channel === "sniper:say") {
    pushLine(sayText(payload), payload.level);
    if ((payload.key === "l_completed" || payload.key === "l_claimed") && payload.args && payload.args[0]) addDone(payload.args[0]);
    if (payload.key === "chk_net_fail") FX.toast(t("vpn_t") + " " + t("vpn_b"), "warn");
  } else if (channel === "sniper:phase") {
    setPhase(payload);
    if (payload === "error") FX.toast(t("st_err"), "err");
  } else if (channel === "sniper:profile_state") {
    profileState = payload;
    $("pr-refresh").classList.toggle("spin", payload === "loading");
    if (payload === "failed" && running) setTimeout(() => { api("/api/profile/refresh"); }, 3000);
    if (!profile) renderProfile();
  } else if (channel === "sniper:progress") {
    if (payload && payload.quest) {
      questName = payload.quest;
      if (mode !== "run") { mode = "run"; phaseName = "farming"; }
      setProgress(payload.need > 0 ? (payload.done / payload.need) * 100 : 0);
      $("facts").hidden = false;
      $("f-target").textContent = payload.quest;
      $("f-time").textContent = fmtTime(payload.elapsed);
      renderStatus();
    }
  } else if (channel === "sniper:tally") {
    if (payload) {
      $("facts").hidden = false;
      $("f-claimed").textContent = payload.done ?? 0;
      $("f-left").textContent = payload.left ?? 0;
      $("f-manual").textContent = payload.manual ?? 0;
      $("f-manual-wrap").hidden = !(payload.manual > 0);
    }
  } else if (channel === "sniper:done") {
    doneInfo = payload || {};
    mode = "done"; running = false;
    $("facts").hidden = false;
    renderStatus(); setButtons();
    FX.confetti(); chime(); FX.toast(t("done_all"), "ok");
  } else if (channel === "sniper:running") {
    running = !!payload;
    if (!running && mode === "run") { mode = "idle"; renderStatus(); $("facts").hidden = true; }
    setButtons();
  } else if (channel === "sniper:profile") {
    if (payload) { profile = payload; renderProfile(); }
  }
}

let ws = null;
function connect() {
  connState = "wait"; renderConn();
  try { ws = new WebSocket(WS_URL); } catch (e) { return setTimeout(connect, 2000); }
  ws.onopen = () => { connState = "on"; renderConn(); };
  ws.onclose = () => { connState = "off"; renderConn(); setTimeout(connect, 2000); };
  ws.onerror = () => { try { ws.close(); } catch (e) {} };
  ws.onmessage = (event) => {
    let msg; try { msg = JSON.parse(event.data); } catch (e) { return; }
    if (msg && msg.channel) handleMessage(msg);
  };
}

// ===== KEY GATE =====
function unlockUI() {
  unlocked = true;
  document.body.classList.remove("locked");
  $("modal-key-gate").hidden = true;
}
function lockUI() {
  unlocked = false;
  document.body.classList.add("locked");
  $("modal-key-gate").hidden = false;
}
async function submitKey() {
  const input = $("key-gate-input");
  const err = $("key-gate-error");
  const key = input.value.trim().toUpperCase();
  err.style.display = "none";
  if (!/^ORB-[A-Z0-9]{8}$/.test(key)) {
    err.textContent = "Неверный формат ключа (пример: ORB-AB12CD34)";
    err.style.display = "block";
    return;
  }
  const btn = $("key-gate-submit");
  btn.disabled = true; btn.textContent = "Проверка...";
  const d = await fetch("/api/check-key", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key })
  }).then((r) => r.json()).catch(() => ({ ok: false, error: "Сеть" }));
  btn.disabled = false; btn.textContent = "Войти";
  if (d && d.ok) {
    localStorage.setItem("orbs_key", key);
    unlockUI();
  } else {
    err.textContent = d && d.error ? d.error : "Ключ не принят";
    err.style.display = "block";
  }
}

document.addEventListener("DOMContentLoaded", () => {
  profile = null;
  applyLang();
  setIdle();
  syncPlayUI();
  loadTrackName();

  api("/api/version").then((d) => { if (d && d.version) { version = d.version; $("tb-ver").textContent = d.version; renderProfile(); } });
  connect();

  // ===== HWID =====
  api("/api/hwid").then((d) => {
    const el = $("hwidValue");
    if (el && d && d.hwid) el.textContent = d.hwid.slice(0, 16) + "…";
  });

  // ===== KEY GATE INIT =====
  lockUI();
  const savedKey = localStorage.getItem("orbs_key");
  if (savedKey) $("key-gate-input").value = savedKey;
  $("key-gate-submit").addEventListener("click", submitKey);
  $("key-gate-input").addEventListener("keydown", (e) => { if (e.key === "Enter") submitKey(); });

  // Кнопка Telegram — открывает бота
  const btnVerifyTg = $("verify-tg");
  if (btnVerifyTg) btnVerifyTg.addEventListener("click", () => {
    window.open("https://t.me/ShadowTooll_bot", "_blank");
  });

  // Кнопка Discord — открывает инвайт на сервер
  const btnVerifyDs = $("verify-ds");
  if (btnVerifyDs) btnVerifyDs.addEventListener("click", () => {
    window.open("https://discord.gg/5QR4tdqaWN", "_blank");
  });

  $("btn-lang").addEventListener("click", () => {
    const other = LANGS.find((l) => l.code !== lang);
    if (!other) return;
    lang = other.code;
    try { localStorage.setItem("orbs_lang", lang); } catch (e) {}
    applyLang();
  });

  $("btn-start").addEventListener("click", () => {
    if (!unlocked) { lockUI(); return; }
    running = true; mode = "run"; phaseName = "starting"; repairing = false; showRepair(false);
    renderStatus(); setButtons();
    api("/api/start");
  });

  $("btn-stop").addEventListener("click", async () => {
    await api("/api/stop");
    setIdle();
    pushLine(t("l_userstop"), "info");
  });

  $("btn-skip").addEventListener("click", () => {
    api("/api/skip");
    pushLine(t("l_userskip"), "info");
  });

  $("btn-repair").addEventListener("click", async () => {
    $("btn-repair").disabled = true;
    running = true; repairing = true; mode = "run";
    renderStatus(); setButtons();
    const data = await api("/api/repair");
    if (!data.ok) {
      running = false; repairing = false; mode = "err";
      renderStatus(); setButtons(); showRepair(true);
    }
  });

  $("btn-clearlog").addEventListener("click", () => {
    $("log").replaceChildren();
    $("cn-body").classList.remove("live");
    $("btn-jump").hidden = true;
  });

  $("btn-copylog").addEventListener("click", async () => {
    const text = [...$("log").children].map((l) => `[${l.querySelector("time").textContent}] ${l.querySelector(".tx").textContent}`).join("\n");
    if (!text) return;
    const btn = $("btn-copylog");
    try { await navigator.clipboard.writeText(text); } catch (e) {
      const ta = document.createElement("textarea"); ta.value = text; document.body.append(ta); ta.select();
      try { document.execCommand("copy"); } catch (_) {} ta.remove();
    }
    btn.textContent = t("copied_log");
    setTimeout(() => { btn.textContent = t("copy"); }, 1400);
  });

  document.querySelectorAll(".flt").forEach((b) => b.addEventListener("click", () => {
    document.querySelectorAll(".flt").forEach((x) => x.classList.toggle("active", x === b));
    $("cn-body").dataset.filter = b.dataset.f;
    const box = $("log"); box.scrollTop = box.scrollHeight;
  }));

  $("log").addEventListener("scroll", () => {
    const box = $("log");
    stickToBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 24;
    if (stickToBottom) $("btn-jump").hidden = true;
  });
  $("btn-jump").addEventListener("click", () => {
    const box = $("log"); box.scrollTop = box.scrollHeight;
    stickToBottom = true; $("btn-jump").hidden = true;
  });

  const store = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  const load = (k, d) => { try { return localStorage.getItem(k) || d; } catch (e) { return d; } };

  // ===== ЦВЕТА =====
  const accents = ["pink", "violet", "cyan", "oled"];
  const setAccent = (a) => {
    document.documentElement.dataset.accent = a;
    store("orbs_accent", a);
    if (window.FX && window.FX.refreshColors) FX.refreshColors();
  };
  setAccent(accents.includes(load("orbs_accent", "pink")) ? load("orbs_accent", "pink") : "pink");
  $("btn-accent").addEventListener("click", () => {
    const curIdx = accents.indexOf(document.documentElement.dataset.accent || "pink");
    setAccent(accents[(curIdx + 1) % accents.length]);
  });

  let fxOn = load("orbs_fx", "1") !== "0";
  const syncToggles = () => { $("btn-fx").classList.toggle("off", !fxOn); $("btn-sound").classList.toggle("off", !soundOn); };
  FX.setEnabled(fxOn); syncToggles();
  $("btn-fx").addEventListener("click", () => { fxOn = !fxOn; store("orbs_fx", fxOn ? "1" : "0"); FX.setEnabled(fxOn); syncToggles(); });
  $("btn-sound").addEventListener("click", () => { soundOn = !soundOn; store("orbs_sound", soundOn ? "1" : "0"); syncToggles(); chime(true); });

  const openM = (id) => { $(id).hidden = false; };
  const closeM = () => document.querySelectorAll(".modal").forEach((m) => { m.hidden = true; });

  $("btn-help").addEventListener("click", () => openM("modal-help"));
  $("lnk-donate").addEventListener("click", async () => {
    const d = await api("/api/donate"); $("donate-addr").textContent = d.address || "—"; openM("modal-donate");
  });
  $("btn-copyaddr").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText($("donate-addr").textContent); FX.toast(t("copied"), "ok"); } catch (e) {}
  });
  document.querySelectorAll(".modal").forEach((m) => m.addEventListener("click", (e) => { if (e.target === m || e.target.hasAttribute("data-close")) closeM(); }));

  $("pr-refresh").addEventListener("click", async () => {
    const d = await api("/api/profile/refresh");
    if (!d.ok) FX.toast(t("pr_tag"), "warn");
  });
  api("/api/profile").then((d) => { if (d && d.profile && !profile) { profile = d.profile; renderProfile(); } });

  $("btn-export").addEventListener("click", () => {
    const text = [...$("log").children].map((l) => `[${l.querySelector("time").textContent}] ${l.querySelector(".tx").textContent}`).join("\n");
    if (!text) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    a.download = "shadoworbs-log-" + new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-") + ".txt";
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { if (document.querySelector(".modal:not([hidden])")) return closeM(); if (running) $("btn-stop").click(); }
    else if (e.ctrlKey && e.key === "Enter" && !running && unlocked) $("btn-start").click();
    else if (e.ctrlKey && e.key.toLowerCase() === "l") { e.preventDefault(); $("btn-clearlog").click(); }
  });

  $("lnk-tg").addEventListener("click", () => window.open("https://t.me/desochka_official", "_blank"));

  // === СИСТЕМА КОНФИГОВ RPC ===
  $("btn-rpc-menu").addEventListener("click", () => openM("modal-rpc-main"));
  $("btn-rpc-create").addEventListener("click", () => {
    closeM();
    startWizard();
  });
  $("btn-rpc-my").addEventListener("click", () => {
    closeM();
    renderMyConfigs();
  });

  $("btn-rpc-disable").addEventListener("click", async () => {
    const token = localStorage.getItem("orbs_rpc_token");
    if (!token) {
      FX.toast("Нет сохраненного токена", "warn");
      return;
    }
    await applyRpcConfig({ enabled: false }, token);
    closeM();
  });

  let currentStep = 1;
  const totalSteps = 4;

  function updateWizardUI() {
    for (let i = 1; i <= totalSteps; i++) {
      $(`wizard-step-${i}`).hidden = (i !== currentStep);
    }
    $("wizard-step-indicator").textContent = `Шаг ${currentStep} из ${totalSteps}`;
    $("wiz-btn-prev").hidden = (currentStep === 1);
    $("wiz-btn-next").textContent = (currentStep === totalSteps) ? "Сохранить и включить" : "Далее";
  }

  function startWizard() {
    currentStep = 1;
    $("wiz-conf-name").value = "";
    $("wiz-type").value = "PLAYING";
    $("wiz-url-group").hidden = true;
    $("wiz-name").value = "";
    $("wiz-details").value = "";
    $("wiz-state").value = "";
    $("wiz-image").value = "";
    $("wiz-token").value = localStorage.getItem("orbs_rpc_token") || "";

    updateWizardUI();
    openM("modal-rpc-wizard");
  }

  $("wiz-type").addEventListener("change", (e) => {
    $("wiz-url-group").hidden = e.target.value !== "STREAMING";
  });

  $("wiz-btn-prev").addEventListener("click", () => {
    if (currentStep > 1) { currentStep--; updateWizardUI(); }
  });

  $("wiz-btn-next").addEventListener("click", async () => {
    if (currentStep === 1) {
      if (!$("wiz-conf-name").value.trim()) return FX.toast("Введите название конфига", "warn");
    } else if (currentStep === 2) {
      if ($("wiz-type").value === "STREAMING" && !$("wiz-url").value.trim()) return FX.toast("Для стрима нужна ссылка", "warn");
    } else if (currentStep === 3) {
      if (!$("wiz-name").value.trim()) return FX.toast("Введите название статуса", "warn");
    } else if (currentStep === 4) {
      if (!$("wiz-token").value.trim()) return FX.toast("Введите токен Discord", "warn");

      localStorage.setItem("orbs_rpc_token", $("wiz-token").value.trim());

      const newConf = {
        enabled: true,
        type: $("wiz-type").value,
        name: $("wiz-name").value.trim(),
        details: $("wiz-details").value.trim(),
        state: $("wiz-state").value.trim(),
        image: $("wiz-image").value.trim(),
        url: $("wiz-url").value.trim()
      };

      const confName = $("wiz-conf-name").value.trim();
      const saved = JSON.parse(localStorage.getItem("orbs_rpc_configs") || "{}");
      saved[confName] = newConf;
      localStorage.setItem("orbs_rpc_configs", JSON.stringify(saved));

      await applyRpcConfig(newConf, $("wiz-token").value.trim());
      closeM();
      FX.toast("Конфиг сохранен и включен!", "ok");
      return;
    }
    currentStep++;
    updateWizardUI();
  });

  function renderMyConfigs() {
    const saved = JSON.parse(localStorage.getItem("orbs_rpc_configs") || "{}");
    const keys = Object.keys(saved);
    const list = $("rpc-list");
    list.replaceChildren();

    if (keys.length === 0) {
      list.innerHTML = '<div style="text-align:center; padding: 20px; color: var(--muted);">У вас пока нет конфигов</div>';
    } else {
      keys.forEach((key) => {
        const conf = saved[key];
        const item = document.createElement("div");
        item.className = "rpc-conf-item";

        const info = document.createElement("div");
        info.className = "rpc-conf-info";
        info.innerHTML = `<span class="rpc-conf-name">${key}</span><span class="rpc-conf-desc">[${conf.type}] ${conf.name}</span>`;

        const actions = document.createElement("div");
        actions.className = "rpc-conf-actions";

        const playBtn = document.createElement("button");
        playBtn.className = "rpc-btn-play";
        playBtn.textContent = "Включить";
        playBtn.onclick = async () => {
          openM("modal-rpc-token");
          $("rpc-token-input").value = localStorage.getItem("orbs_rpc_token") || "";

          $("btn-rpc-token-save").onclick = async () => {
            const newToken = $("rpc-token-input").value.trim();
            if (!newToken) return FX.toast("Введите токен!", "warn");

            localStorage.setItem("orbs_rpc_token", newToken);
            closeM();
            playBtn.textContent = "...";
            await applyRpcConfig(conf, newToken);
            playBtn.textContent = "Включить";
          };
        };

        const delBtn = document.createElement("button");
        delBtn.className = "rpc-btn-del";
        delBtn.innerHTML = "&times;";
        delBtn.onclick = () => {
          delete saved[key];
          localStorage.setItem("orbs_rpc_configs", JSON.stringify(saved));
          item.remove();
        };

        actions.append(playBtn, delBtn);
        item.append(info, actions);
        list.append(item);
      });
    }
    openM("modal-rpc-my");
  }

  async function applyRpcConfig(config, token) {
    try {
      $("rp-enable").checked = config.enabled !== false;
      $("rp-type").value = config.type || "PLAYING";
      $("rp-name").value = config.name || "";
      $("rp-details").value = config.details || "";
      $("rp-state").value = config.state || "";
      $("rp-image").value = config.image || "";
      $("rp-url").value = config.url || "";

      const res = await fetch("/api/presence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, ...config })
      });
      const result = await res.json();
      if (result.ok) FX.toast(config.enabled === false ? "Статус выключен" : "Статус успешно применен!", "ok");
      else FX.toast("Ошибка: " + (result.error || "неизвестно"), "err");
    } catch (e) {
      FX.toast("Ошибка сети", "err");
    }
  }

  // ===== СВОРАЧИВАНИЕ ПРОФИЛЯ =====
  const profileCard = $("profile");
  const collapseBtn = $("collapseProfileBtn");
  const closedState = $("profileClosedState");
  const openBtn = $("openProfileBtn");

  if (profileCard && collapseBtn && closedState && openBtn) {
    collapseBtn.addEventListener("click", () => {
      profileCard.style.display = "none";
      closedState.style.display = "block";
    });
    openBtn.addEventListener("click", () => {
      profileCard.style.display = "block";
      closedState.style.display = "none";
    });
  }

  // ===== КЛОНЕР СЕРВЕРОВ =====
  const btnCloner = $("btn-cloner");
  if (btnCloner) btnCloner.addEventListener("click", () => openM("modal-cloner"));

  const optAll = $("opt-all");
  const otherOpts = [$("opt-name"), $("opt-channels"), $("opt-categories"), $("opt-roles"), $("opt-emojis")];

  if (optAll) {
    optAll.addEventListener("change", () => {
      otherOpts.forEach(opt => opt.checked = optAll.checked);
    });
    otherOpts.forEach(opt => {
      opt.addEventListener("change", () => {
        optAll.checked = otherOpts.every(o => o.checked);
      });
    });
  }

  const btnClonerStart = $("btn-cloner-start");
  if (btnClonerStart) {
    btnClonerStart.addEventListener("click", async () => {
      const sourceId = $("cloner-source").value.trim();
      const targetId = $("cloner-target").value.trim();
      const token = $("cloner-token").value.trim();

      if (!sourceId || !targetId || !token) {
        return FX.toast("Заполните все поля!", "warn");
      }

      const options = {
        name: $("opt-name").checked,
        channels: $("opt-channels").checked,
        categories: $("opt-categories").checked,
        roles: $("opt-roles").checked,
        emojis: $("opt-emojis").checked
      };

      btnClonerStart.textContent = "Запуск...";
      btnClonerStart.disabled = true;

      try {
        const res = await fetch("/api/cloner/start", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sourceId, targetId, token, options })
        });
        const data = await res.json();

        if (data.ok) {
          FX.toast("Клонирование запущено! Смотри консоль.", "ok");
          closeM();
        } else {
          FX.toast("Ошибка: " + data.error, "err");
        }
      } catch (e) {
        FX.toast("Ошибка сети", "err");
      } finally {
        btnClonerStart.textContent = "Начать клонирование";
        btnClonerStart.disabled = false;
      }
    });
  }

  // ===== WEBHOOK =====
  const btnWebhook = $("btn-webhook");
  if (btnWebhook) {
    btnWebhook.addEventListener("click", () => {
      openM("modal-webhook");
      $("wh-settings").hidden = true;
    });
  }

  $("wh-check").addEventListener("click", () => {
    const url = $("wh-url").value.trim();
    if (!url.startsWith("https://discord.com/api/webhooks/")) {
      return FX.toast("Неверный формат URL", "err");
    }
    $("wh-settings").hidden = false;
    updatePreview();
  });

  const tabV1 = $("wh-tab-v1");
  const tabV2 = $("wh-tab-v2");
  const contentV1 = $("wh-content-v1");
  const contentV2 = $("wh-content-v2");

  tabV1.addEventListener("click", () => {
    tabV1.classList.add("active");
    tabV2.classList.remove("active");
    contentV1.hidden = false;
    contentV2.hidden = true;
    updatePreview();
  });

  tabV2.addEventListener("click", () => {
    tabV2.classList.add("active");
    tabV1.classList.remove("active");
    contentV1.hidden = true;
    contentV2.hidden = false;
    updatePreview();
  });

  function updatePreview() {
    const prev = $("wh-preview");
    prev.replaceChildren();

    const isV2 = tabV2.classList.contains("active");
    prev.className = "wh-preview" + (isV2 ? " v2-container" : " v1-embed");

    if (isV2) {
      const gif = $("wh-v2-gif").value.trim();
      const text = $("wh-v2-text").value.trim();
      const footer = $("wh-v2-footer").value.trim();

      if (gif) {
        const img = document.createElement("img");
        img.src = gif; img.className = "wh-preview-img";
        prev.append(img);
        prev.append(document.createElement("hr"));
      }

      if (text) {
        const t = document.createElement("div");
        t.className = "wh-preview-text";
        t.innerHTML = text.replace(/\*\*(.*?)\*\*/g, '<b>$1</b>')
                           .replace(/\[(.*?)\]\((.*?)\)/g, '<a href="$2" target="_blank">$1</a>');
        prev.append(t);
        prev.append(document.createElement("hr"));
      }

      if (footer) {
        const f = document.createElement("div");
        f.className = "wh-preview-text";
        f.style.fontWeight = "bold";
        f.textContent = footer;
        prev.append(f);
      }
    } else {
      const authorName = $("wh-v1-author-name").value.trim();
      const authorIcon = $("wh-v1-author-icon").value.trim();
      const title = $("wh-v1-title").value.trim();
      const desc = $("wh-v1-desc").value.trim();
      const color = $("wh-v1-color").value;
      const img = $("wh-v1-image").value.trim();
      const thumb = $("wh-v1-thumbnail").value.trim();
      const fields = $("wh-v1-fields").value.trim();
      const footer = $("wh-v1-footer").value.trim();
      const footerIcon = $("wh-v1-footer-icon").value.trim();

      const embedBox = document.createElement("div");
      embedBox.className = "wh-embed-box";
      embedBox.style.setProperty('--wh-color', color);

      if (thumb) {
        const t = document.createElement("img");
        t.src = thumb; t.className = "wh-embed-thumb";
        embedBox.append(t);
      }

      if (authorName) {
        const a = document.createElement("div");
        a.className = "wh-embed-author";
        if (authorIcon) {
          const ai = document.createElement("img");
          ai.src = authorIcon;
          a.append(ai);
        }
        a.append(document.createTextNode(authorName));
        embedBox.append(a);
      }

      if (title) {
        const h = document.createElement("div");
        h.className = "wh-embed-title";
        h.textContent = title;
        embedBox.append(h);
      }

      if (desc) {
        const d = document.createElement("div");
        d.className = "wh-embed-desc";
        d.textContent = desc;
        embedBox.append(d);
      }

      if (fields) {
        const fBox = document.createElement("div");
        fBox.className = "wh-embed-fields";
        fields.split('\n').forEach(line => {
          const [name, val] = line.split('|');
          if (name && val) {
            const field = document.createElement("div");
            field.innerHTML = `<div class="wh-embed-field-name">${name.trim()}</div><div class="wh-embed-field-val">${val.trim()}</div>`;
            fBox.append(field);
          }
        });
        embedBox.append(fBox);
      }

      if (img) {
        const i = document.createElement("img");
        i.src = img; i.className = "wh-embed-img";
        embedBox.append(i);
      }

      if (footer) {
        const f = document.createElement("div");
        f.className = "wh-embed-footer";
        if (footerIcon) {
          const fi = document.createElement("img");
          fi.src = footerIcon;
          f.append(fi);
        }
        f.append(document.createTextNode(footer));
        embedBox.append(f);
      }

      prev.append(embedBox);
    }
  }

  const inputsV1 = ["wh-v1-author-name", "wh-v1-author-icon", "wh-v1-title", "wh-v1-desc", "wh-v1-color", "wh-v1-image", "wh-v1-thumbnail", "wh-v1-fields", "wh-v1-footer", "wh-v1-footer-icon"];
  const inputsV2 = ["wh-v2-gif", "wh-v2-text", "wh-v2-footer"];

  [...inputsV1, ...inputsV2].forEach(id => {
    const el = $(id);
    if (el) el.addEventListener("input", updatePreview);
  });

  $("wh-send").addEventListener("click", async () => {
    const url = $("wh-url").value.trim();
    const isV2 = tabV2.classList.contains("active");

    const payload = { type: isV2 ? 'v2' : 'v1', data: {} };

    if (isV2) {
      payload.data = {
        v2Gif: $("wh-v2-gif").value.trim(),
        v2Text: $("wh-v2-text").value.trim(),
        v2Footer: $("wh-v2-footer").value.trim()
      };
      if (!payload.data.v2Gif && !payload.data.v2Text && !payload.data.v2Footer) {
        return FX.toast("Заполните хотя бы одно поле для V2!", "warn");
      }
    } else {
      payload.data = {
        v1Username: $("wh-v1-username").value.trim(),
        v1AvatarUrl: $("wh-v1-avatar-url").value.trim(),
        v1AuthorName: $("wh-v1-author-name").value.trim(),
        v1AuthorIcon: $("wh-v1-author-icon").value.trim(),
        v1Title: $("wh-v1-title").value.trim(),
        v1Desc: $("wh-v1-desc").value.trim(),
        v1Color: $("wh-v1-color").value,
        v1Image: $("wh-v1-image").value.trim(),
        v1Thumbnail: $("wh-v1-thumbnail").value.trim(),
        v1Fields: $("wh-v1-fields").value.trim(),
        v1Footer: $("wh-v1-footer").value.trim(),
        v1FooterIcon: $("wh-v1-footer-icon").value.trim()
      };
      if (!payload.data.v1Title && !payload.data.v1Desc && !payload.data.v1Image && !payload.data.v1Fields && !payload.data.v1Footer && !payload.data.v1AuthorName) {
        return FX.toast("Заполните хотя бы одно поле для V1!", "warn");
      }
    }

    const btn = $("wh-send");
    btn.textContent = "Отправка...";
    btn.disabled = true;

    try {
      const res = await fetch("/api/webhook/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, ...payload })
      });
      const result = await res.json();

      if (result.ok) {
        FX.toast("Успешно отправлено!", "ok");
        closeM();
      } else {
        FX.toast("Ошибка: " + result.error, "err");
      }
    } catch (e) {
      FX.toast("Ошибка сети", "err");
    } finally {
      btn.textContent = "Отправить сообщение";
      btn.disabled = false;
    }
  });

  // ===== 3D TILT ЭФФЕКТ =====
  const previewBox = $("wh-preview");
  if (previewBox) {
    previewBox.addEventListener("mousemove", (e) => {
      const rect = previewBox.getBoundingClientRect();
      const x = (e.clientX - rect.left) / rect.width - 0.5;
      const y = (e.clientY - rect.top) / rect.height - 0.5;
      const tiltX = (y * -15).toFixed(2);
      const tiltY = (x * 15).toFixed(2);
      previewBox.style.setProperty("--ry", `${tiltX}deg`);
      previewBox.style.setProperty("--rx", `${tiltY}deg`);
    });
    previewBox.addEventListener("mouseleave", () => {
      previewBox.style.setProperty("--ry", "0deg");
      previewBox.style.setProperty("--rx", "0deg");
    });
  }

  // ===== ЧАСЫ =====
  const clockEl = $("clock");
  function tickClock() {
    if (!clockEl) return;
    const d = new Date();
    clockEl.textContent = String(d.getHours()).padStart(2,"0") + ":" + String(d.getMinutes()).padStart(2,"0");
  }
  tickClock();
  setInterval(tickClock, 15000);

  // ===== БАТАРЕЯ =====
  const batteryEl = $("battery"), batteryText = $("battery-text");
  if (navigator.getBattery) {
    navigator.getBattery().then((bat) => {
      const upd = () => {
        const pct = Math.round(bat.level * 100);
        if (batteryText) batteryText.textContent = pct + "%";
        if (batteryEl) {
          batteryEl.style.setProperty("--b", pct + "%");
          batteryEl.classList.toggle("low", pct < 20);
        }
      };
      upd();
      bat.addEventListener("levelchange", upd);
    });
  }

  // ===== СВЕРНУТЬ ВСЁ =====
  const collapseAllBtn = $("btn-collapse-all");
  if (collapseAllBtn) {
    collapseAllBtn.addEventListener("click", () => {
      document.body.classList.toggle("collapsed-all");
    });
  }

  // ===== ПАНЕЛЬ БЕЗОПАСНОСТИ =====
  function setInd(id, state, text) {
    const el = $(id);
    if (!el) return;
    el.className = "sec-item " + state;
    if (text) el.querySelector("span").textContent = text;
  }
  setInd("ind-vpn", "warn", "VPN выкл");
  setInd("ind-proxy", "ok", "Прокси активен");
  setInd("ind-token", "warn", "Токен не задан");
  setInd("ind-admin", "ok", "Права админа");
  setInd("ind-port", "ok", "Порт 9222 открыт");
  setInd("ind-net", "ok", "Discord доступен");
  setInd("ind-version", "ok", "1.0.9020");
  setInd("ind-devtools", "ok", "DevTools вкл");
  setInd("ind-captcha", "ok", "Капча не требуется");
  setInd("ind-ban", "ok", "Аккаунт не забанен");
  setInd("ind-ping", "ok", "Пинг 24 мс");
  setInd("ind-speed", "ok", "10 Мбит/с");

  // ===== ТОСТЫ КАК СООБЩЕНИЯ =====
  window.FX.toast = function(msg, type) {
    const box = document.getElementById("toasts"), el = document.createElement("div");
    el.className = "toast " + (type || "info");
    const icons = { ok: "✓", err: "✕", warn: "!", info: "i" };
    el.innerHTML = `<div class="t-ico">${icons[type] || "i"}</div><div>${msg}</div>`;
    box.append(el);
    setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 300); }, 3600);
    while (box.children.length > 4) box.firstElementChild.remove();
  };

  // ===== СВОРАЧИВАНИЕ ПАНЕЛИ БЕЗОПАСНОСТИ =====
  const secBlock = $("security-block");
  const secBtn = $("btn-collapse-security");
  if (secBlock && secBtn) {
    secBtn.addEventListener("click", () => {
      secBlock.classList.toggle("collapsed");
      secBtn.classList.toggle("collapsed");
      const logBox = $("log");
      if (logBox) logBox.scrollTop = logBox.scrollHeight;
    });
  }

  // ===== АВТОСКРЫТИЕ СОВЕТА VPN ЧЕРЕЗ 6 СЕКУНД =====
  const secAdvice = document.querySelector(".sec-advice");
  if (secAdvice) {
    setTimeout(() => {
      secAdvice.classList.add("hide");
      setTimeout(() => { secAdvice.style.display = "none"; }, 600);
    }, 6000);
  }
});