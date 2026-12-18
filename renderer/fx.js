/* ShadowORBS FX (Optimized) */
(function () {
  const cv = document.getElementById("orbs"), cx = cv.getContext("2d");
  let W = 0, H = 0, on = true, last = 0, mx = 0.5, my = 0.5, pend = null;
  let cols = ["255,51,153", "139,92,246", "34,211,238"], sprites = [];
  const orbs = [], bits = [], probe = [];
  const rnd = (a, b) => a + Math.random() * (b - a);

  function resize() { W = innerWidth; H = innerHeight; cv.width = W; cv.height = H; }
  function readColors() {
    const s = getComputedStyle(document.documentElement);
    cols = [s.getPropertyValue("--acc").trim() || "255,51,153", s.getPropertyValue("--acc2").trim() || "139,92,246", "34,211,238"];
    sprites = cols.map((c) => {
      const o = document.createElement("canvas"); o.width = o.height = 64;
      const g = o.getContext("2d"), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      r.addColorStop(0, `rgba(${c},.9)`); r.addColorStop(1, `rgba(${c},0)`);
      g.fillStyle = r; g.fillRect(0, 0, 64, 64); return o;
    });
  }
  
  // Уменьшили количество орбов с 20 до 10
  for (let i = 0; i < 10; i++) orbs.push({ x: Math.random(), y: Math.random(), r: rnd(8, 26), d: rnd(.3, 1), vx: rnd(-.01, .01), vy: rnd(-.03, -.008), c: i % 7 === 0 ? 2 : i % 2 });

  function setLite(v) {
    on = !v; document.body.classList.toggle("lite", v); if (v) cx.clearRect(0, 0, W, H);
  }
  function frame(t) {
    requestAnimationFrame(frame);
    
    // Ограничиваем FPS до 30 (вместо 60), чтобы не жрать процессор
    if (t - last < 33 && !bits.length) return; 
    last = t;
    
    if (!on || document.hidden) return;
    
    cx.clearRect(0, 0, W, H);
    cx.globalCompositeOperation = "lighter";
    for (const o of orbs) {
      o.x += o.vx * .02 * o.d; o.y += o.vy * .02 * o.d;
      if (o.y < -.05) { o.y = 1.05; o.x = Math.random(); }
      const r = o.r * 2, px = o.x * W + (mx - .5) * 50 * o.d - r, py = o.y * H + (my - .5) * 30 * o.d - r;
      cx.globalAlpha = .55 * o.d; cx.drawImage(sprites[o.c], px, py, r * 2, r * 2);
    }
    cx.globalAlpha = 1; cx.globalCompositeOperation = "source-over";
    for (let i = bits.length - 1; i >= 0; i--) {
      const b = bits[i]; b.vy += .18; b.x += b.vx; b.y += b.vy; b.a += b.va; b.life--;
      if (b.life <= 0 || b.y > H + 20) { bits.splice(i, 1); continue; }
      cx.save(); cx.translate(b.x, b.y); cx.rotate(b.a); cx.globalAlpha = Math.min(1, b.life / 30);
      cx.fillStyle = b.c; cx.fillRect(-b.s / 2, -b.s / 4, b.s, b.s / 2); cx.restore();
    }
  }
  addEventListener("resize", resize);
  addEventListener("mousemove", (e) => {
    mx = e.clientX / W; my = e.clientY / H;
    if (pend) return; 
    pend = e; 
    requestAnimationFrame(() => {
      const ev = pend; pend = null;
      const c = ev.target.closest && ev.target.closest(".glass-container");
      if (c) { const r = c.getBoundingClientRect(); c.style.setProperty("--mx", ev.clientX - r.left + "px"); c.style.setProperty("--my", ev.clientY - r.top + "px"); }
    });
  }, { passive: true });
  resize(); readColors(); requestAnimationFrame(frame);

  const palette = ["#ff3399", "#8b5cf6", "#22d3ee", "#34d399", "#fbbf24", "#ffffff"];
  window.FX = {
    refreshColors: readColors,
    setEnabled(v) { document.body.classList.toggle("nofx", !v); setLite(!v); },
    confetti() {
      if (!on) return;
      // Уменьшили количество конфетти со 90 до 40
      for (let i = 0; i < 40; i++) bits.push({ x: W * rnd(.3, .7), y: H * .35, vx: rnd(-7, 7), vy: rnd(-13, -3), a: rnd(0, 6), va: rnd(-.3, .3), s: rnd(6, 12), c: palette[i % palette.length], life: rnd(80, 140) });
    },
    toast(msg, type) {
      const box = document.getElementById("toasts"), el = document.createElement("div");
      el.className = "toast " + (type || "info"); el.textContent = msg; box.append(el);
      setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 300); }, 3600);
      while (box.children.length > 4) box.firstElementChild.remove();
    }
  };
})();