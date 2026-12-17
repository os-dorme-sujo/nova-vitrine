// NOVA Vitrine: service worker.
const VERSION = 'nv-v22';
const STATIC_CACHE = `${VERSION}-static`;
const RUNTIME_CACHE = `${VERSION}-runtime`;
const RUNTIME_MAX_ENTRIES = 60;
const NETWORK_TIMEOUT_MS = 4000;
const INDEX = './';

const SHELL = [
  INDEX, 'manifest.webmanifest', 'css/theme-nova.css', 'css/styles.css', 'css/painel.css',
  'icons/nova-login.webp',
  'js/interactions.js', 'js/card-preview.js',
  'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
  'icons/icon-maskable-192.png', 'icons/icon-maskable-512.png',
  'js/app.js', 'js/pwa.js', 'js/sdk.js', 'js/firebase.js', 'js/firebase-config.js',
  'js/util.js', 'js/state.js', 'js/router.js', 'js/telemetry.js', 'js/flags.js', 'js/chaos.js', 'js/wishlist.js', 'js/recent.js', 'js/recentbar.js', 'js/filters.js', 'js/shipping.js', 'js/pix.js', 'js/share.js', 'js/timeline.js', 'js/rebuy.js',
  'js/views/auth.js', 'js/views/shop.js', 'js/views/admin.js', 'js/views/admin-perfil.js', 'js/views/conta.js', 'js/views/criar-loja.js',
  'js/views/dev.js', 'js/views/catalog.js', 'js/views/social.js', 'js/views/admin-perguntas.js', 'js/dev/access.js', 'js/dev/mirror.js', 'js/dev/seed.js', 'js/dev/tabs.js', 'js/dev/tools.js', 'js/dev/palette.js', 'js/dev/export.js', 'css/dev.css',
  'js/consent.js', 'js/legal-config.js', 'js/legal.js', 'js/views/legal.js',
  'js/dev/popularity.js', 'js/dev/ranking.js',
];

const OFFLINE_HTML = `<!doctype html>
<html lang="pt-BR"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#06141B">
<meta name="color-scheme" content="dark">
<title>Sem conexão · NOVA Vitrine</title>
<style>
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:max(1rem,env(safe-area-inset-top)) max(1rem,env(safe-area-inset-right)) max(1rem,env(safe-area-inset-bottom)) max(1rem,env(safe-area-inset-left));background:#06141B;color:#CCD0CF;font:400 1rem/1.55 "Segoe UI",system-ui,sans-serif;text-align:center}
main{max-width:400px;padding:clamp(1.25rem,5vw,2rem);background:#11212D;border:1px solid #344A59;border-radius:12px}
svg{width:64px;height:64px;margin-bottom:1.25rem}
h1{margin:0 0 .75rem;color:#F4F7FA;font-size:1.6rem;line-height:1.15;letter-spacing:-.035em}
p{margin:0 0 1.5rem;color:#B4C2CB}
button{width:100%;min-height:48px;padding:.7rem 1rem;border:0;border-radius:7px;background:#2F5BDB;color:#FFF;font:inherit;font-weight:650;cursor:pointer}
button:hover{background:#3866E1}
button:focus-visible{outline:3px solid #A4CAFF;outline-offset:3px}
button:active{background:#234BC1}
@media(prefers-reduced-motion:no-preference){button{transition:transform 140ms ease-out}button:active{transform:scale(.96)}}
</style></head>
<body><main>
<svg viewBox="258 252 508 520" aria-hidden="true"><path d="M258 252 466 344V654L258 772Z" fill="#2F5BDB"/><path d="M766 252 558 344V654L766 772Z" fill="#CCD0CF"/></svg>
<h1>Você está sem conexão</h1>
<p>Não foi possível carregar a NOVA Vitrine agora. Verifique sua internet e tente novamente.</p>
<button type="button" onclick="location.reload()">Tentar novamente</button>
</main></body></html>`;

const offlineResponse = () => new Response(OFFLINE_HTML, {
  status: 503,
  statusText: 'Offline',
  headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
});

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => cache.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' })))),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = new Set([STATIC_CACHE, RUNTIME_CACHE]);
    const names = await caches.keys();
    await Promise.all(names.filter((name) => /^nv-v\d+-(static|runtime)$/.test(name) && !keep.has(name)).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

const cacheable = (res, allowHtml) =>
  res.status === 200 && !res.redirected && (allowHtml || !(res.headers.get('content-type') || '').includes('text/html'));

async function staleWhileRevalidate(event, target, cacheKey, allowHtml) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(cacheKey);
  const refresh = fetch(target)
    .then(async (res) => {
      if (cacheable(res, allowHtml)) {
        try { await cache.put(cacheKey, res.clone()); } catch (error) { console.warn('Falha ao atualizar o cache', error); }
      }
      return res;
    })
    .catch(() => null);
  if (cached) {
    event.waitUntil(refresh);
    return cached;
  }
  return refresh;
}

function fetchWithTimeout(request, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return fetch(request, { signal: controller.signal }).finally(() => clearTimeout(timer));
}

async function trim(cache, max) {
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - max)).map((key) => cache.delete(key)));
}

async function networkFirst(event, request) {
  const cache = await caches.open(RUNTIME_CACHE);
  const cached = await cache.match(request);
  try {
    const res = cached ? await fetchWithTimeout(request, NETWORK_TIMEOUT_MS) : await fetch(request);
    if (res.ok) event.waitUntil(cache.put(request, res.clone()).then(() => trim(cache, RUNTIME_MAX_ENTRIES)));
    return res;
  } catch {
    return cached ?? Response.error();
  }
}

const isBackendHost = (hostname) => /(^|\.)(googleapis\.com|google\.com|firebaseio\.com|firebaseapp\.com|cloudfunctions\.net)$/.test(hostname);

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (url.origin === self.location.origin) {
    if (request.mode === 'navigate') {
      event.respondWith(staleWhileRevalidate(event, INDEX, INDEX, true).then((res) => res ?? offlineResponse()));
    } else {
      event.respondWith(staleWhileRevalidate(event, request, request, false).then((res) => res ?? Response.error()));
    }
    return;
  }

  if (isBackendHost(url.hostname)) return;
  event.respondWith(networkFirst(event, request));
});
