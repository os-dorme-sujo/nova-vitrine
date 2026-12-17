// O empacotador gera a lista fechada de arquivos estáticos e a versão por conteúdo.
const VERSION = 'nv-v24-__HASH__';
const STATIC_CACHE = VERSION + '-static';
const SHELL = /*__SHELL__*/ [];
const urls = new Set(SHELL.map(path => new URL(path, self.registration.scope).href));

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
<a href="./" style="color:#fff">Tentar novamente</a>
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

self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        const names = await caches.keys();
        await Promise.all(names.filter(name => /^nv-v\d+(-[a-f0-9]+)?-(static|runtime)$/.test(name) && name !== STATIC_CACHE)
            .map(name => caches.delete(name)));
        await self.clients.claim();
    })());
});

self.addEventListener('message', event => {
    if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', event => {
    const { request } = event;
    if (request.method !== 'GET' || request.headers.has('Authorization')) return;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin || url.search) return;
    const key = url.pathname === '/' ? new URL('index.html', self.registration.scope).href : url.href;
    if (!urls.has(key)) return;
    event.respondWith((async () => {
        const cached = await (await caches.open(STATIC_CACHE)).match(key);
        if (cached) return cached;
        try { return await fetch(request); } catch {
            return request.mode === 'navigate' ? offlineResponse() : Response.error();
        }
    })());
});
