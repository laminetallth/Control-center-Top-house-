// Service worker del Gestionale TOP HOUSE.
// Strategia "prima la rete": i dati e le pagine sono sempre aggiornati quando c'è connessione;
// la copia in cache serve solo per aprire l'app quando la rete manca.
// Le chiamate a Firebase e agli altri domini non passano mai dalla cache.

const CACHE = "th-gestionale-v1";
const SHELL = [
  "./",
  "./index.html",
  "./login.html",
  "./manifest.webmanifest",
  "./css/style.css",
  "./css/theme.css",
  "./assets/logo-casa.png",
  "./assets/app-icons/icon-192.png",
  "./assets/app-icons/icon-512.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Firebase, CDN, ecc.: sempre dalla rete

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok && res.type === "basic") {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(async () => {
        const cached = await caches.match(req, { ignoreSearch: true });
        if (cached) return cached;
        if (req.mode === "navigate") {
          const home = await caches.match("./index.html");
          if (home) return home;
        }
        return new Response("Sei offline: il gestionale ha bisogno di connessione per caricare i dati.", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" }
        });
      })
  );
});
