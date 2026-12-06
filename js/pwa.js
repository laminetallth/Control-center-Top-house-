// Rende il Gestionale TOP HOUSE installabile come app (PC, Android, iPhone).
(function () {
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    });
  }

  const isStandalone =
    window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
  if (isStandalone) return;

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  };

  const css = `
    .th-install{position:fixed;right:18px;bottom:18px;z-index:9999;display:flex;align-items:center;gap:10px;
      background:linear-gradient(135deg,#d90429 0%,#f3462b 45%,#ff7b00 80%,#ff9f1c 100%);color:#fff;
      border:0;border-radius:999px;padding:12px 18px;font:600 15px/1.2 system-ui,-apple-system,Segoe UI,sans-serif;
      box-shadow:0 10px 30px rgba(217,4,41,.35);cursor:pointer}
    .th-install img{width:22px;height:22px;border-radius:6px;background:#fff;padding:2px}
    .th-install-x{margin-left:4px;opacity:.85;font-size:18px;line-height:1;background:none;border:0;color:#fff;cursor:pointer}
    .th-ios-tip{position:fixed;left:12px;right:12px;bottom:14px;z-index:9999;background:#0f172a;color:#fff;
      border-radius:16px;padding:14px 16px;font:14px/1.45 system-ui,-apple-system,sans-serif;box-shadow:0 14px 40px rgba(0,0,0,.3)}
    .th-ios-tip b{color:#ff9f1c}
    .th-ios-tip button{float:right;background:none;border:0;color:#fff;font-size:20px;line-height:1;cursor:pointer}
    @media print{.th-install,.th-ios-tip{display:none!important}}`;
  const style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);

  // Chrome / Edge / Android: pulsante "Installa app"
  let deferred = null;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e;
    if (store.get("th-install-dismissed") === "1") return;
    showButton();
  });

  function showButton() {
    if (document.querySelector(".th-install")) return;
    const btn = document.createElement("button");
    btn.className = "th-install";
    btn.type = "button";
    btn.innerHTML = '<img src="assets/app-icons/icon-192.png" alt="">Installa app<span class="th-install-x" aria-label="Chiudi">×</span>';
    btn.addEventListener("click", async (ev) => {
      if (ev.target.classList.contains("th-install-x")) {
        store.set("th-install-dismissed", "1");
        btn.remove();
        return;
      }
      if (!deferred) return;
      deferred.prompt();
      await deferred.userChoice.catch(() => {});
      deferred = null;
      btn.remove();
    });
    document.body.appendChild(btn);
  }

  window.addEventListener("appinstalled", () => {
    document.querySelector(".th-install")?.remove();
  });

  // iPhone / iPad (Safari): spiegazione una tantum
  const ua = navigator.userAgent;
  const isIOS = /iPhone|iPad|iPod/.test(ua) || (ua.includes("Macintosh") && "ontouchend" in document);
  if (isIOS && store.get("th-ios-tip-dismissed") !== "1") {
    window.addEventListener("load", () => {
      const tip = document.createElement("div");
      tip.className = "th-ios-tip";
      tip.innerHTML = '<button type="button" aria-label="Chiudi">×</button>Installa il gestionale: tocca <b>Condividi</b> ' +
        '(il quadrato con la freccia) e poi <b>Aggiungi a schermata Home</b>.';
      tip.querySelector("button").addEventListener("click", () => {
        store.set("th-ios-tip-dismissed", "1");
        tip.remove();
      });
      document.body.appendChild(tip);
    });
  }
})();
