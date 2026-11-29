/*!
 * ShadowORBS - app.js (Full Version)
 */
const $ = (id) => document.getElementById(id);
const LOG_LIMIT = 400;

let running = false;
let stickToBottom = true;

// --- СТАТУС И КНОПКИ ---
function setButtons() {
  $("btn-start").disabled = running;
  $("btn-stop").disabled = !running;
  $("btn-skip").disabled = !running;
}
function showRepair(show) { 
  $("btn-repair").hidden = !show; 
  $("btn-repair").disabled = false; 
}
function setBeacon(cls) { 
  $("beacon").className = "beacon " + cls; 
}
function setStatus(title, hint, beacon, stateCls) {
  $("status-text").textContent = title;
  $("status-hint").textContent = hint;
  setBeacon(beacon || "");
  $("status").className = "glass-container status" + (stateCls ? " " + stateCls : "");
}
function setIdle() {
  running = false;
  setStatus("Готов к запуску", "Нажми «Начать» — Discord перезапустится.", "", "");
  $("bar").hidden = true; 
  $("facts").hidden = true;
  setButtons();
}
function setProgress(pct) {
  $("bar").hidden = false;
  $("bar").value = pct;
}
function setPhase(phase) {
  if (phase === "error") {
    running = false;
    setStatus("Ошибка", "Попробуйте нажать «Починить».", "err", "err");
    setButtons(); showRepair(true); return;
  }
  running = true; showRepair(false);
  const title = phase === "farming" ? "Фарминг..." : "Запуск...";
  setStatus(title, "Пожалуйста, подождите...", "run", "");
  setButtons();
}

// --- КОНСОЛЬ ---
function nowStamp() {
  const d = new Date(); 
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
}
function pushLine(text, level) {
  if (!text) return;
  const box = $("log");
  $("cn-body").classList.add("live");
  
  const line = document.createElement("div");
  line.className = "line " + (level || "info");
  
  const time = document.createElement("time");
  time.textContent = nowStamp();
  
  const tx = document.createElement("span");
  tx.className = "tx";
  tx.textContent = text;
  
  line.append(time, tx);
  box.append(line);
  
  while (box.children.length > LOG_LIMIT) box.firstElementChild.remove();
  
  if (stickToBottom) {
    box.scrollTop = box.scrollHeight;
  }
}

// --- МУЗЫКАЛЬНЫЙ ПЛЕЕР ---
const audio = $("audio");
const playBtn = $("mp-play");
const eqBox = $("eq");
let isPlaying = false;

if(playBtn) {
  playBtn.addEventListener("click", () => {
    if (isPlaying) {
      audio.pause();
      playBtn.textContent = "▶";
      eqBox.classList.add("paused");
    } else {
      audio.play().catch(e => console.log("Аудио не загружено:", e));
      playBtn.textContent = "⏸";
      eqBox.classList.remove("paused");
    }
    isPlaying = !isPlaying;
  });
}

// Анимация эквалайзера
setInterval(() => {
  if (isPlaying) {
    document.querySelectorAll(".eq-bar").forEach(bar => {
      bar.style.height = Math.floor(Math.random() * 80 + 20) + "%";
    });
  }
}, 100);

// Громкость
if($("mp-vol")) {
  $("mp-vol").addEventListener("input", (e) => {
    audio.volume = e.target.value;
  });
}

// Перемотка
function fmtTime(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
if(audio) {
  audio.addEventListener("timeupdate", () => {
    const cur = audio.currentTime;
    const dur = audio.duration || 0;
    if (dur > 0) {
      $("mp-seek").value = (cur / dur) * 100;
      $("mp-cur").textContent = fmtTime(cur * 1000);
      $("mp-dur").textContent = fmtTime(dur * 1000);
    }
  });
}
if($("mp-seek")) {
  $("mp-seek").addEventListener("input", (e) => {
    if (audio.duration) audio.currentTime = (e.target.value / 100) * audio.duration;
  });
}

// --- ЗАПУСК И WEB-SOCKET ---
document.addEventListener("DOMContentLoaded", () => {
  setIdle();

  fetch('/api/version').then(r => r.json()).then(data => { if (data.version) $("tb-ver").textContent = data.version; }).catch(() => {});

  const socket = new WebSocket('ws://127.0.0.1:3000');
  
  socket.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    const { channel, payload } = msg;
    
    if (channel === "sniper:log") {
      pushLine(payload, "info");
    } 
    else if (channel === "sniper:say") {
      const text = payload.args && payload.args.length > 0 ? payload.args.join(" ") : payload.key;
      pushLine(text, payload.level);
    } 
    else if (channel === "sniper:phase") {
      setPhase(payload);
    } 
    else if (channel === "sniper:progress") {
       if (payload && payload.quest) {
         setProgress(payload.need > 0 ? (payload.done / payload.need) * 100 : 0);
         $("facts").hidden = false;
         $("f-target").textContent = payload.quest;
         $("f-time").textContent = fmtTime(payload.elapsed);
       }
    }
    else if (channel === "sniper:running") { 
      running = payload; 
      setButtons(); 
    }
    // ПРИЕМ ПРОФИЛЯ
    else if (channel === "sniper:profile") {
      if (payload) {
        $("pr-name").textContent = payload.displayName || payload.username;
        $("pr-tag").textContent = "@" + payload.username;
        $("pr-quote").textContent = payload.bio ? `«${payload.bio}»` : "Описание не установлено";
        
        if (payload.avatar) $("pr-avatar").src = payload.avatar;
        
        if (payload.banner) {
          $("pr-banner").style.backgroundImage = `url(${payload.banner})`;
          $("pr-banner").style.backgroundSize = "cover";
          $("pr-banner").style.backgroundPosition = "center";
        } else {
          $("pr-banner").style.backgroundImage = "linear-gradient(135deg, var(--neon-purple), var(--neon-pink))";
        }

        const statusColors = { online: "#34d399", idle: "#fbbf24", dnd: "#f87171", offline: "#9ca3af" };
        $("pr-status").style.background = statusColors[payload.status] || "#9ca3af";
      }
    }
  };

  // Кнопки управления
  $("btn-start").addEventListener("click", () => {
    running = true;
    setStatus("Запуск...", "Пожалуйста, подождите...", "run", "");
    setButtons();
    fetch('/api/start');
  });

  $("btn-stop").addEventListener("click", async () => {
    await fetch('/api/stop');
    setIdle(); 
    pushLine("Остановлено пользователем", "info");
  });

  $("btn-skip").addEventListener("click", () => {
    fetch('/api/skip'); 
    pushLine("Квест пропущен", "info");
  });

  $("btn-repair").addEventListener("click", async () => {
    $("btn-repair").disabled = true;
    running = true;
    setStatus("Починка...", "Перезапуск...", "run", "");
    const res = await fetch('/api/repair'); 
    const data = await res.json();
    if (!data.ok) { 
      running = false; 
      setButtons(); 
      showRepair(true); 
    }
  });

  $("btn-clearlog").addEventListener("click", () => {
    $("log").replaceChildren(); 
    $("cn-body").classList.remove("live");
  });

  // Скролл логов
  $("log").addEventListener("scroll", () => {
    const box = $("log");
    stickToBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 24;
  });

  // Ссылки
  $("lnk-tg").addEventListener("click", () => window.open("https://t.me/desochka_official", "_blank"));
});