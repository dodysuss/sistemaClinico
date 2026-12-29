/*
 * Pulso no celular. Guarda só os arquivos do programa (/assets, com nome que muda a cada versão) e a página de
 * "sem internet". Nunca guarda /api: dado de paciente não fica salvo no aparelho.
 */
const CACHE = "pulso-app-1";
const OFFLINE = "/sem-internet.html";

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.add(OFFLINE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith("pulso-app-") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

async function programa(req) {
  const cache = await caches.open(CACHE);
  const salvo = await cache.match(req);
  if (salvo) return salvo;
  const r = await fetch(req);
  // Arquivo que sumiu numa atualização volta como página HTML: isso não se guarda.
  if (r.ok && !(r.headers.get("content-type") || "").includes("text/html")) {
    await cache.put(req, r.clone());
    const todos = (await cache.keys()).filter((k) => !k.url.endsWith(OFFLINE));
    await Promise.all(todos.slice(0, Math.max(0, todos.length - 150)).map((k) => cache.delete(k)));
  }
  return r;
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/assets/")) e.respondWith(programa(e.request));
  else if (e.request.mode === "navigate") e.respondWith(fetch(e.request).catch(() => caches.match(OFFLINE)));
});
