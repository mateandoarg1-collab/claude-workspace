// Service worker del reproductor MDP: guarda la página, la lista y los videos dentro de la tele
// para que sigan pasando aunque se corte el WiFi. Con internet, solo baja lo nuevo.
const PAGINA = 'pantalla-pagina-v2';
const VIDEOS = 'pantalla-videos';

self.addEventListener('install', e => {
  e.waitUntil(caches.open(PAGINA).then(c => c.addAll(['/'])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;

  // Videos/fotos: si ya están guardados, desde la tele; si no, se bajan y se guardan
  if (url.hostname.endsWith('blob.vercel-storage.com')) {
    e.respondWith(caches.open(VIDEOS).then(async c => {
      const hit = await c.match(url.href);
      if (hit) return hit;
      const r = await fetch(url.href);
      // Se guarda aparte: si la memoria de la tele está llena, el video igual pasa
      if (r.ok) { const copia = r.clone(); e.waitUntil(c.put(url.href, copia).catch(() => {})); }
      return r;
    }));
    return;
  }

  // Lista: con internet la más nueva (y borra los videos que Nacho sacó); sin internet la última guardada
  if (url.pathname === '/api/list') {
    e.respondWith((async () => {
      const c = await caches.open(PAGINA);
      try {
        const r = await fetch(e.request);
        if (r.ok) {
          await c.put(url.pathname + url.search, r.clone());
          const lista = await r.clone().json();
          const vigentes = new Set(lista.flatMap(x => [x.cont || x.url, x.poster, /\.(jpe?g|png|webp|gif)$/i.test(x.nombre) && x.url]).filter(Boolean));
          const v = await caches.open(VIDEOS);
          for (const req of await v.keys()) if (!vigentes.has(req.url)) await v.delete(req);
        }
        return r;
      } catch (err) {
        return (await c.match(url.pathname + url.search)) || new Response('[]', { headers: { 'content-type': 'application/json' } });
      }
    })());
    return;
  }

  // Página: con internet la más nueva; sin internet la guardada
  if (url.origin === location.origin && (url.pathname === '/' || url.pathname === '/index.html' || url.pathname === '/palermo' || url.pathname === '/mostrador')) {
    e.respondWith((async () => {
      const c = await caches.open(PAGINA);
      try { const r = await fetch(e.request); if (r.ok) await c.put(url.pathname, r.clone()); return r; }
      catch (err) { return (await c.match(url.pathname)) || Response.error(); }
    })());
  }
});
