/*!
 * ShadowORBS - profile.js
 */
document.addEventListener("DOMContentLoaded", () => {
  const $ = (id) => document.getElementById(id);
  const FX = window.FX;

  const btnProfileToken = $("btn-profile-token");
  if (!btnProfileToken) return;

  const openM = (id) => { $(id).hidden = false; };
  const closeM = () => document.querySelectorAll(".modal").forEach((m) => { m.hidden = true; });

  btnProfileToken.addEventListener("click", () => {
    $("prof-token-input").value = ""; 
    openM("modal-profile-token");
  });

  document.querySelectorAll(".modal").forEach((m) => m.addEventListener("click", (e) => {
    if (e.target === m || e.target.hasAttribute("data-close")) closeM();
  }));

  $("btn-prof-load").addEventListener("click", async () => {
    const token = $("prof-token-input").value.trim();
    if (!token) return FX.toast("Введите токен!", "warn");

    const btn = $("btn-prof-load");
    btn.textContent = "Загрузка...";
    btn.disabled = true;

    try {
      const res = await fetch("/api/profile/fetch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token })
      });
      const data = await res.json();

      if (data.ok && data.profile) {
        if (typeof window.setProfile === "function") {
          window.setProfile(data.profile);
        }
        closeM();
        FX.toast("Профиль успешно загружен!", "ok");
      } else {
        FX.toast("Ошибка: " + (data.error || "неверный токен"), "err");
      }
    } catch (e) {
      FX.toast("Ошибка сети", "err");
    } finally {
      btn.textContent = "Подтянуть";
      btn.disabled = false;
    }
  });
});