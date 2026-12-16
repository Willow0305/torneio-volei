/* Service worker: guarda o app no aparelho para funcionar sem internet. */
const CACHE = 'volei-v23';
const FILES = [
  './',
  './index.html',
  './css/styles.css',
  './js/boot.js',
  './js/engine.js',
  './js/pdf.js',
  './js/conta.js',
  './js/app.js',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png',
  './manifest.webmanifest',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Rede primeiro (para pegar atualizações), mas sem esperar demais: com internet fraca, depois de
// alguns segundos usa a cópia guardada (a resposta da rede, se chegar, fica guardada para a próxima vez).
// Só respostas boas (200) substituem a cópia: um erro do servidor não estraga o app sem internet.
const WAIT_MS = 2500;
let slowUntil = 0; // rede lenta há pouco: usa a cópia logo, sem esperar de novo

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const cached = () => caches.match(e.request, { ignoreSearch: true })
    .then((r) => r || (e.request.mode === 'navigate' ? caches.match('./index.html') : undefined));
  const network = fetch(e.request).then((res) => {
    if (res.ok && res.type === 'basic') {
      const copy = res.clone();
      return caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {}).then(() => res);
    }
    return res;
  });
  e.waitUntil(network.catch(() => {})); // mantém o worker vivo até a cópia nova ser guardada
  e.respondWith(new Promise((resolve) => {
    let done = false;
    const finish = (r) => { if (!done && r) { done = true; resolve(r); } };
    const fallback = () => cached().then((r) => { if (r) finish(r); return r; });
    const timer = setTimeout(() => { slowUntil = Date.now() + 30000; fallback(); }, Date.now() < slowUntil ? 0 : WAIT_MS);
    network.then((res) => {
      clearTimeout(timer);
      if (res.ok) { if (!done) slowUntil = 0; return finish(res); }
      return fallback().then((r) => finish(r || res)); // erro do servidor: prefere a cópia guardada
    }).catch(() => {
      clearTimeout(timer);
      fallback().then((r) => finish(r || Response.error()));
    });
  }));
});
