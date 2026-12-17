import { session, logout, refreshSession } from './state.js';
import { toast, notFoundHtml, errorHtml } from './util.js';

const routes = [];
let token = 0;
let cleanups = [];

// access: 'guest' (só deslogado), 'customer' (qualquer logado), 'merchant' (logado com loja), 'any' (público / rotas especiais)
export function route(path, view, access = 'customer') {
  routes.push({ segs: path.split('/').filter(Boolean), view, access });
}

export function go(path) {
  location.replace('#/' + path.replace(/^\/+/, ''));
}

function match(segs) {
  for (const r of routes) {
    if (r.segs.length !== segs.length) continue;
    const params = {};
    let ok = true;
    r.segs.forEach((s, i) => {
      if (s.startsWith(':')) {
        try { params[s.slice(1)] = decodeURIComponent(segs[i]); } catch { ok = false; }
      }
      else if (s !== segs[i]) ok = false;
    });
    if (ok) return { r, params };
  }
  return null;
}

export async function render() {
  const my = ++token;
  cleanups.splice(0).forEach((fn) => { try { fn(); } catch { /* view descartada */ } });
  if (!session.ready) return;

  const root = document.getElementById('main');
  root.replaceChildren();
  if (session.failed) {
    root.innerHTML = '<section class="page empty"><h1>Não foi possível validar a sessão</h1><button class="btn btn-primary" data-retry>Tentar de novo</button> <button class="btn btn-secondary" data-out>Sair</button></section>';
    root.querySelector('[data-retry]').onclick = () => refreshSession();
    root.querySelector('[data-out]').onclick = logout;
    return;
  }
  const segs = location.hash.slice(1).split('/').filter(Boolean);
  const m = match(segs);
  if (!m) { root.innerHTML = notFoundHtml; return; }

  const { r, params } = m;
  const authed = !!session.user;
  if (authed && !session.profile && !['any', 'onboarding', 'recovery'].includes(r.access)) {
    go(sessionStorage.getItem('nv:merchant') === 'yes' ? 'completar-loja' : 'completar');
    return;
  }
  if ((r.access === 'guest' && authed) || (r.access === 'onboarding' && session.profile)) {
    const next = sessionStorage.getItem('nv:next');
    sessionStorage.removeItem('nv:next');
    if (next && /^#\/?(?:loja|produto|combo|admin|busca|favoritos|carrinho|checkout|conta|pedidos|dev-painel|jheyriq)(?:\/[^#\s]*)?$/.test(next)) location.replace(next);
    else go(session.store ? 'admin' : '');
    return;
  }
  if (r.access !== 'guest' && r.access !== 'any' && !authed) {
    if (r.access !== 'recovery') sessionStorage.setItem('nv:next', location.hash);
    go('login');
    return;
  }
  if (r.access === 'merchant' && !session.store) {
    toast('Acesso restrito a lojistas.', 'error');
    go('');
    return;
  }

  const ctx = {
    root,
    params,
    isCurrent: () => my === token,
    onCleanup: (fn) => (my === token ? cleanups.push(fn) : fn()),
  };
  root.classList.remove('no-anim');
  root.innerHTML = '<p class="loading" role="status">Carregando...</p>';
  try {
    await r.view(ctx);
  } catch (e) {
    if (ctx.isCurrent()) root.innerHTML = errorHtml;
  }
  if (ctx.isCurrent()) window.scrollTo(0, 0);
}

window.addEventListener('hashchange', render);
export const refresh = render;
