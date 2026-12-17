import { firebaseConfig } from './firebase-config.js';
import { markSvg, esc, icon } from './util.js';
import { initConnectionStatus, installMode, promptInstall, registerServiceWorker } from './pwa.js';
import { installTelemetry } from './telemetry.js';
import { renderFooter } from './legal.js';
import { installInteractions } from './interactions.js';
import { installCardPreviews } from './card-preview.js';

const header = document.getElementById('header');
const main = document.getElementById('main');

installTelemetry();
installInteractions(header);
initConnectionStatus();
registerServiceWorker();
renderFooter();

if (firebaseConfig.apiKey.startsWith('COLE_')) {
  header.innerHTML = `<div class="bar"><span class="brand">${markSvg()}<span>NOVA VITRINE</span></span></div>`;
  main.innerHTML = `<section class="page empty"><h1>Configure o Firebase</h1><p>Edite <code>js/firebase-config.js</code> com os dados do seu projeto e recarregue a página.</p></section>`;
} else {
  boot().catch((error) => {
    console.error('Falha ao iniciar a aplicação', error);
    main.innerHTML = `<section class="page startup">
      <h1>Não foi possível carregar</h1>
      <p class="muted">Verifique sua conexão e tente novamente.</p>
      <button class="btn btn-primary" type="button">Tentar novamente</button>
    </section>`;
    main.querySelector('button').addEventListener('click', () => window.location.reload());
  });
}

async function boot() {
  const [{ auth }, sdk, state, router, authViews, shop, admin, conta, flagsMod, wishMod, catalog] = await Promise.all([
    import('./firebase.js'), import('./sdk.js'), import('./state.js'), import('./router.js'),
    import('./views/auth.js'), import('./views/shop.js'), import('./views/admin.js'), import('./views/conta.js'),
    import('./flags.js'), import('./wishlist.js'), import('./views/catalog.js'),
  ]);
  const { session, onSession, cart, startSession } = state;
  const { route, render } = router;
  const closePreviews = installCardPreviews(catalog, session);

  route('login', authViews.loginView, 'guest');
  route('cadastro', authViews.signupView, 'guest');
  route('lojista', authViews.merchantSignupView, 'guest');
  route('conta', conta.contaView);
  route('', shop.storesView);
  route('loja/:storeId', catalog.storefrontView);
  route('produto/:storeId/:id', (ctx) => catalog.itemView(ctx, 'product'));
  route('combo/:storeId/:id', (ctx) => catalog.itemView(ctx, 'combo'));
  route('busca', catalog.searchView);
  route('busca/:q', catalog.searchView);
  route('favoritos', catalog.wishlistView);

  // Páginas legais públicas (também abrem sem login, a partir do rodapé e do cadastro).
  const lazyLegal = (name) => async (ctx) => (await import('./views/legal.js'))[name](ctx);
  route('termos', lazyLegal('termsView'), 'any');
  route('privacidade', lazyLegal('privacyView'), 'any');
  route('carrinho', shop.cartView);
  route('checkout/:storeId', shop.checkoutView);
  route('pedidos', shop.ordersView);
  route('admin', admin.adminView, 'merchant');
  route('admin/:tab', admin.adminView, 'merchant');

  // Rotas do painel dev (importação dinâmica)
  const lazyDev = (name) => async (ctx) => (await import('./views/dev.js'))[name](ctx);
  route('jheyriq', lazyDev('devLoginView'), 'any');
  route('dev-painel', lazyDev('devPanelView'), 'any');
  route('dev-painel/:tab', lazyDev('devPanelView'), 'any');

  const searchQ = () => {
    const part = location.hash.replace(/^#\/?/, '').split('/');
    if (part[0] !== 'busca' || !part[1]) return '';
    try { return decodeURIComponent(part[1]); } catch { return ''; }
  };

  const renderHeader = () => {
    const route = location.hash.replace(/^#\/?/, '').split('/')[0];
    const current = (...names) => (names.includes(route) ? ' aria-current="page"' : '');
    const link = (href, ico, label, cur, extra = '', aria = label) =>
      `<a class="nav-link" href="${href}"${cur} aria-label="${esc(aria)}">${icon(ico)}<span class="nav-text">${label}</span>${extra}</a>`;
    const action = (attr, ico, label, extraClass = '') =>
      `<button type="button" class="nav-link${extraClass}" ${attr} aria-label="${label}">${icon(ico)}<span class="nav-text">${label}</span></button>`;
    const brand = `<a class="brand" href="#/" aria-label="NOVA Vitrine">${markSvg()}<span>NOVA VITRINE</span></a>`;
    const shops = current('', 'loja', 'produto', 'combo');
    const acct = link('#/conta', 'user', 'Conta', current('conta'));
    let nav = '';
    if (session.user && session.store) {
      nav = link('#admin', 'dashboard', 'Painel', current('admin')) + link('#/', 'store', 'Vitrines', shops) + link('#/favoritos', 'heart', 'Favoritos', current('favoritos')) + acct + action('data-logout', 'logout', 'Sair');
    } else if (session.user) {
      const n = cart.count();
      const badge = n ? `<span class="cart-count" aria-hidden="true">${n}</span>` : '';
      const cartLabel = n ? `Carrinho, ${n} ${n === 1 ? 'item' : 'itens'}` : 'Carrinho';
      nav = link('#/', 'store', 'Lojas', shops) + link('#/pedidos', 'orders', 'Meus pedidos', current('pedidos'))
        + link('#/favoritos', 'heart', 'Favoritos', current('favoritos'))
        + link('#/carrinho', 'cart', 'Carrinho', current('carrinho', 'checkout'), badge, cartLabel) + acct + action('data-logout', 'logout', 'Sair');
    }
    if (installMode()) nav += action('data-install', 'download', 'Instalar App', ' install-btn');
    const active = document.activeElement;
    const typing = active?.id === 'hs-q' ? active.value : null;
    const search = session.user
      ? `<form class="header-search" role="search"><label class="sr-only" for="hs-q">Buscar produtos em todas as lojas</label><input id="hs-q" name="q" type="search" maxlength="80" autocomplete="off" placeholder="Buscar produtos" value="${esc(typing ?? searchQ())}"><button class="btn btn-primary btn-small" type="submit" aria-label="Buscar">${icon('search')}</button></form>`
      : '';
    header.innerHTML = `<div class="bar">${brand}${search}<nav aria-label="Principal">${nav}</nav></div>`;
    if (typing !== null) {
      const input = header.querySelector('#hs-q');
      input.focus();
      input.setSelectionRange?.(typing.length, typing.length);
    }
  };

  header.addEventListener('click', (e) => {
    if (e.target.closest('[data-logout]')) sdk.signOut(auth).catch((err) => console.error(err));
    if (e.target.closest('[data-install]')) promptInstall();
  });
  header.addEventListener('submit', (e) => {
    const form = e.target.closest('.header-search');
    if (!form) return;
    e.preventDefault();
    const q = String(new FormData(form).get('q') ?? '').trim();
    location.hash = q ? `#/busca/${encodeURIComponent(q)}` : '#/busca';
  });
  window.addEventListener('cart:changed', renderHeader);
  window.addEventListener('pwa:changed', renderHeader);
  window.addEventListener('hashchange', renderHeader);
  onSession(() => {
    closePreviews();
    renderHeader();
    if (session.user) {
      flagsMod.flags.start();
      wishMod.wishlist.start();
    } else {
      flagsMod.flags.stop();
      wishMod.wishlist.stop();
    }
    render();
  });

  await startSession();
}

window.addEventListener('unhandledrejection', (e) => console.error('Erro não tratado:', esc(e.reason?.message ?? e.reason)));
