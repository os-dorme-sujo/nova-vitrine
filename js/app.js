import { firebaseConfig } from './firebase-config.js';
import { markSvg, esc, icon } from './util.js';
import { installMode, promptInstall, registerServiceWorker } from './pwa.js';
import { installTelemetry } from './telemetry.js';

const header = document.getElementById('header');
const main = document.getElementById('main');

installTelemetry();
registerServiceWorker();

if (firebaseConfig.apiKey.startsWith('COLE_')) {
  header.innerHTML = `<div class="bar"><span class="brand">${markSvg()}<span>NOVA VITRINE</span></span></div>`;
  main.innerHTML = `<section class="page empty"><h1>Configure o Firebase</h1><p>Edite <code>js/firebase-config.js</code> com os dados do seu projeto e recarregue a página.</p></section>`;
} else {
  boot();
}

async function boot() {
  const [{ auth }, sdk, state, router, authViews, shop, admin, conta, flagsMod] = await Promise.all([
    import('./firebase.js'), import('./sdk.js'), import('./state.js'), import('./router.js'),
    import('./views/auth.js'), import('./views/shop.js'), import('./views/admin.js'), import('./views/conta.js'),
    import('./flags.js'),
  ]);
  const { session, onSession, cart, startSession } = state;
  const { route, render } = router;

  route('login', authViews.loginView, 'guest');
  route('cadastro', authViews.signupView, 'guest');
  route('lojista', authViews.merchantSignupView, 'guest');
  route('conta', conta.contaView);
  route('', shop.storesView);
  route('loja/:storeId', shop.storefrontView);
  route('produto/:storeId/:id', (ctx) => shop.itemView(ctx, 'product'));
  route('combo/:storeId/:id', (ctx) => shop.itemView(ctx, 'combo'));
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

  const renderHeader = () => {
    const route = location.hash.replace(/^#\/?/, '').split('/')[0];
    const current = (...names) => (names.includes(route) ? ' aria-current="page"' : '');
    const link = (href, ico, label, cur, extra = '', aria = label) =>
      `<a class="nav-link" href="${href}"${cur} aria-label="${esc(aria)}">${icon(ico)}<span class="nav-text">${label}</span>${extra}</a>`;
    const action = (attr, ico, label, extraClass = '') =>
      `<button type="button" class="nav-link${extraClass}" ${attr} aria-label="${label}">${icon(ico)}<span class="nav-text">${label}</span></button>`;
    const brand = `<a class="brand" href="#/">${markSvg()}<span>NOVA VITRINE</span></a>`;
    const shops = current('', 'loja', 'produto', 'combo');
    const acct = link('#/conta', 'user', 'Conta', current('conta'));
    let nav = '';
    if (session.user && session.store) {
      nav = link('#admin', 'dashboard', 'Painel', current('admin')) + link('#/', 'store', 'Vitrines', shops) + acct + action('data-logout', 'logout', 'Sair');
    } else if (session.user) {
      const n = cart.count();
      const badge = n ? `<span class="cart-count" aria-hidden="true">${n}</span>` : '';
      const cartLabel = n ? `Carrinho, ${n} ${n === 1 ? 'item' : 'itens'}` : 'Carrinho';
      nav = link('#/', 'store', 'Lojas', shops) + link('#/pedidos', 'orders', 'Meus pedidos', current('pedidos'))
        + link('#/carrinho', 'bag', 'Carrinho', current('carrinho', 'checkout'), badge, cartLabel) + acct + action('data-logout', 'logout', 'Sair');
    }
    if (installMode()) nav += action('data-install', 'download', 'Instalar App', ' install-btn');
    header.innerHTML = `<div class="bar">${brand}<nav aria-label="Principal">${nav}</nav></div>`;
  };

  header.addEventListener('click', (e) => {
    if (e.target.closest('[data-logout]')) sdk.signOut(auth).catch((err) => console.error(err));
    if (e.target.closest('[data-install]')) promptInstall();
  });
  window.addEventListener('cart:changed', renderHeader);
  window.addEventListener('pwa:changed', renderHeader);
  window.addEventListener('hashchange', renderHeader);
  onSession(() => {
    renderHeader();
    if (session.user) flagsMod.flags.start(); else flagsMod.flags.stop();
    render();
  });

  await startSession();
}

window.addEventListener('unhandledrejection', (e) => console.error('Erro não tratado:', esc(e.reason?.message ?? e.reason)));