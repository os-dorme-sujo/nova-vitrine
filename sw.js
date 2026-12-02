// NOVA Vitrine: service worker.
// Arquivos estáticos locais: cache primeiro, com atualização em segundo plano.
// Recursos externos (SDK do Firebase na gstatic, etc.): rede primeiro, cache só como reserva offline.
// Firestore e Auth não passam por aqui: o próprio SDK cuida do offline (IndexedDB) e nunca serve preço velho do cache do SW.
const VERSION = 'nv-v3';
const STATIC_CACHE = `${VERSION}-static`;
const RUNTIME_CACHE = `${VERSION}-runtime`;
const RUNTIME_MAX_ENTRIES = 60;
const NETWORK_TIMEOUT_MS = 4000;
const INDEX = './';

const SHELL = [
  INDEX, 'manifest.webmanifest', 'css/styles.css',
  'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
  'js/app.js', 'js/pwa.js', 'js/sdk.js', 'js/firebase.js', 'js/firebase-config.js',
  'js/util.js', 'js/state.js', 'js/router.js',
  'js/views/auth.js', 'js/views/shop.js', 'js/views/admin.js',
];

const OFFLINE_HTML = `<!doctype html>
<html lang="pt-BR"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#1A1A1A">
<title>Sem conexão · NOVA Vitrine</title>
<style>
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:max(1.5rem,env(safe-area-inset-top)) 1.5rem max(1.5rem,env(safe-area-inset-bottom));background:#1A1A1A;color:#F9F5EC;font:400 1rem/1.5 "Liberation Sans",Arimo,Arial,Helvetica,sans-serif;text-align:center}
main{max-width:360px}
svg{width:64px;height:64px;margin-bottom:1.25rem}
h1{margin:0 0 .5rem;font:600 1.6rem/1.15 "URW Gothic Demi","URW Gothic","Century Gothic","Trebuchet MS",sans-serif}
p{margin:0 0 1.5rem;color:rgba(249,245,236,.78)}
button{min-height:48px;padding:.7rem 1.6rem;border:0;border-radius:8px;background:#2F5BDB;color:#F9F5EC;font:700 1rem "Liberation Sans",Arimo,Arial,sans-serif;cursor:pointer}
button:focus-visible{outline:3px solid #F9F5EC;outline-offset:3px}
</style></head>
<body><main>
<svg viewBox="258 252 508 520" aria-hidden="true"><path d="M258 252 466 344V654L258 772Z" fill="#2F5BDB"/><path d="M766 252 558 344V654L766 772Z" fill="#F9F5EC"/></svg>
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
  // Sem skipWaiting aqui: a versão nova espera o usuário tocar em "Atualizar agora" (mensagem SKIP_WAITING).
  // cache: 'reload' evita copiar arquivos velhos do cache HTTP do navegador para o cache novo.
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => cache.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' })))),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = new Set([STATIC_CACHE, RUNTIME_CACHE]);
    const names = await caches.keys();
    await Promise.all(names.filter((name) => !keep.has(name)).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

// Só guarda respostas válidas. Em hospedagem com rewrite de SPA, um arquivo inexistente volta como HTML 200;
// isso não pode ir para o cache no lugar de um script ou ícone.
const cacheable = (res, allowHtml) =>
  res.status === 200 && !res.redirected && (allowHtml || !(res.headers.get('content-type') || '').includes('text/html'));

async function staleWhileRevalidate(event, target, cacheKey, allowHtml) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(cacheKey);
  const refresh = fetch(target)
    .then((res) => {
      if (cacheable(res, allowHtml)) cache.put(cacheKey, res.clone());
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
    // Com cópia local, a rede tem 4 s para responder. Sem cópia, espera o quanto precisar.
    const res = cached ? await fetchWithTimeout(request, NETWORK_TIMEOUT_MS) : await fetch(request);
    if (res.ok) event.waitUntil(cache.put(request, res.clone()).then(() => trim(cache, RUNTIME_MAX_ENTRIES)));
    return res;
  } catch {
    return cached ?? Response.error();
  }
}

const isBackendHost = (hostname) => /(^|\.)(googleapis\.com|firebaseio\.com|firebaseapp\.com|cloudfunctions\.net)$/.test(hostname);

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (url.origin === self.location.origin) {
    if (request.mode === 'navigate') {
      // O app é uma SPA com rotas por hash: toda navegação abre o mesmo index em cache.
      event.respondWith(staleWhileRevalidate(event, INDEX, INDEX, true).then((res) => res ?? offlineResponse()));
    } else {
      event.respondWith(staleWhileRevalidate(event, request, request, false).then((res) => res ?? Response.error()));
    }
    return;
  }

  if (isBackendHost(url.hostname)) return;
  event.respondWith(networkFirst(event, request));
});
