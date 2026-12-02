import { firebaseConfig } from './firebase-config.js';
import { markSvg, esc } from './util.js';
import { installMode, promptInstall, registerServiceWorker } from './pwa.js';

const header = document.getElementById('header');
const main = document.getElementById('main');

registerServiceWorker();

if (firebaseConfig.apiKey.startsWith('COLE_')) {
  header.innerHTML = `<div class="bar"><span class="brand">${markSvg()}<span>NOVA VITRINE</span></span></div>`;
  main.innerHTML = `<section class="page empty"><h1>Configure o Firebase</h1><p>Edite <code>js/firebase-config.js</code> com os dados do seu projeto e recarregue a página.</p></section>`;
} else {
  boot();
}

async function boot() {
  const [{ auth }, sdk, state, router, authViews, shop, admin] = await Promise.all([
    import('./firebase.js'), import('./sdk.js'), import('./state.js'), import('./router.js'),
    import('./views/auth.js'), import('./views/shop.js'), import('./views/admin.js'),
  ]);
  const { session, onSession, cart, startSession } = state;
  const { route, render } = router;

  route('login', authViews.loginView, 'guest');
  route('cadastro', authViews.signupView, 'guest');
  route('lojista', authViews.merchantSignupView, 'guest');
  route('', shop.storesView);
  route('loja/:storeId', shop.storefrontView);
  route('produto/:storeId/:id', (ctx) => shop.itemView(ctx, 'product'));
  route('combo/:storeId/:id', (ctx) => shop.itemView(ctx, 'combo'));
  route('carrinho', shop.cartView);
  route('checkout/:storeId', shop.checkoutView);
  route('pedidos', shop.ordersView);
  route('admin', admin.adminView, 'merchant');
  route('admin/:tab', admin.adminView, 'merchant');

  const renderHeader = () => {
    const brand = `<a class="brand" href="#/">${markSvg()}<span>NOVA VITRINE</span></a>`;
    let nav = '';
    if (session.user && session.store) {
      nav = `<a href="#admin">Painel</a><a href="#/">Vitrines</a><button type="button" data-logout>Sair</button>`;
    } else if (session.user) {
      const n = cart.count();
      nav = `<a href="#/">Lojas</a><a href="#/pedidos">Meus pedidos</a><a href="#/carrinho">Carrinho${n ? ` <span class="cart-count" aria-label="${n} itens">${n}</span>` : ''}</a><button type="button" data-logout>Sair</button>`;
    }
    if (installMode()) nav += '<button type="button" class="install-btn" data-install>Instalar App</button>';
    header.innerHTML = `<div class="bar">${brand}<nav aria-label="Principal">${nav}</nav></div>`;
  };

  header.addEventListener('click', (e) => {
    if (e.target.closest('[data-logout]')) sdk.signOut(auth).catch((err) => console.error(err));
    if (e.target.closest('[data-install]')) promptInstall();
  });
  window.addEventListener('cart:changed', renderHeader);
  window.addEventListener('pwa:changed', renderHeader);
  onSession(() => { renderHeader(); render(); });

  await startSession();
}

window.addEventListener('unhandledrejection', (e) => console.error('Erro não tratado:', esc(e.reason?.message ?? e.reason)));
