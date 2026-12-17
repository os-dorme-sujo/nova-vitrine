// Experiência do comprador: vitrine com filtros, página do produto, busca global e favoritos.
import { store as readStore, stores as loadStores, catalog, observe } from '../data.js';
import { esc, safeImg, brl, markSvg, effPrice, icon, toast, notFoundHtml, errorHtml, storeInfoHtml } from '../util.js';
import { flags } from '../flags.js';
import { productCard, comboCard, addToCart } from './shop.js';
import { favButton, wishlist } from '../wishlist.js';
import { recent } from '../recent.js';
import { mountRecent } from '../recentbar.js';
import { applyFilters, filtersHtml, bindFilters, drawCats, newFilters } from '../filters.js';
import { mountShipping } from '../shipping.js';
import { mountReviews, mountQuestions } from './social.js';
import { itemUrl, whatsappUrl, copyText } from '../share.js';

const STYLE_LABEL = { Masculina: 'Moda masculina', Feminina: 'Moda feminina', Ambos: 'Moda masculina e feminina' };
const media = (url, alt) => (url
  ? `<img src="${esc(url)}" alt="${esc(alt)}" loading="lazy" decoding="async" referrerpolicy="no-referrer">`
  : `<div class="ph">${markSvg('mark')}</div>`);
const sortedCats = (items) => [...new Set(items.map((p) => p.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));

function bindAdd(page, find) {
  page.addEventListener('click', (e) => {
    const b = e.target.closest('[data-add]');
    if (!b) return;
    const hit = find(b.dataset.kind, b.dataset.add, b.dataset.store);
    if (hit) addToCart(hit.store, b.dataset.kind, hit.item, 1);
  });
}

/* ---------- Vitrine da loja ---------- */

export async function storefrontView(ctx) {
  const { root, params: { storeId } } = ctx;
  let store = await readStore(storeId);
  if (!ctx.isCurrent()) return;
  if (!store) { root.innerHTML = notFoundHtml; return; }
  const f = newFilters();

  root.innerHTML = `
    <section class="page">
      ${ctx.preview ? '' : '<a class="back" href="#/">&larr; Lojas</a>'}
      <div class="page-head" id="store-head"></div>
      ${ctx.preview ? '' : '<div id="recent" class="section"></div>'}
      <div id="combos" class="section"></div>
      ${filtersHtml(f)}
      <p id="count" class="muted small result-count" aria-live="polite"></p>
      <div id="products" class="grid" aria-live="polite"><p class="loading">Carregando produtos...</p></div>
    </section>`;
  const page = root.firstElementChild;

  const drawStoreHead = () => {
    const logo = safeImg(store.logo);
    page.querySelector('#store-head').innerHTML = `
      <div class="store-head">
        ${logo ? `<img class="store-logo store-logo-lg" src="${esc(logo)}" alt="Logotipo de ${esc(store.name)}" referrerpolicy="no-referrer">` : ''}
        <div>
          <h1>${esc(store.name)}</h1>
          <p class="muted">${esc(STYLE_LABEL[store.style] ?? '')}</p>
          ${store.description ? `<p>${esc(store.description)}</p>` : ''}
          ${storeInfoHtml(store)}
        </div>
      </div>`;
  };
  drawStoreHead();
  mountRecent(page.querySelector('#recent'), ctx);

  ctx.onCleanup(observe(() => readStore(storeId), (current) => {
    if (!ctx.isCurrent()) return;
    if (!current) { root.innerHTML = notFoundHtml; return; }
    store = current;
    drawStoreHead();
  }));

  let products = [];
  let combos = [];
  let loaded = false;

  const draw = () => {
    if (!loaded) return;
    const byId = new Map(products.map((p) => [p.id, p]));
    const validCombos = (flags.get('combos') ? combos : [])
      .map((c) => ({ c, parts: (c.productIds ?? []).map((id) => byId.get(id)).filter(Boolean) }))
      .filter(({ c, parts }) => parts.length === (c.productIds ?? []).length && parts.length >= 2 && parts.every((p) => p.available));
    page.querySelector('#combos').innerHTML = validCombos.length
      ? `<h2>Super Combos</h2><div class="grid grid-wide">${validCombos.map(({ c, parts }) => comboCard(store.id, c, parts)).join('')}</div>`
      : '';
    drawCats(page, f, sortedCats(products));
    const shown = applyFilters(products, f);
    page.querySelector('#count').textContent = products.length ? `${shown.length} de ${products.length} produtos` : '';
    page.querySelector('#products').innerHTML = shown.length
      ? shown.map((p) => productCard(store.id, p)).join('')
      : `<p class="muted">${products.length ? 'Nenhum produto com esses filtros.' : 'Esta loja ainda não publicou produtos.'}</p>`;
  };

  let pending = 2;
  const sub = (name, set) => {
    ctx.onCleanup(observe(() => catalog(name, storeId), (items) => {
      if (!ctx.isCurrent()) return;
      set(items);
      if (pending > 0) pending -= 1;
      if (pending === 0) loaded = true;
      draw();
    }, (e) => { toast('Falha ao carregar a vitrine.', 'error'); }));
  };
  sub('products', (v) => { products = v; });
  sub('combos', (v) => { combos = v; });
  window.addEventListener('flags:changed', draw);
  ctx.onCleanup(() => window.removeEventListener('flags:changed', draw));

  bindFilters(page, f, draw);
  bindAdd(page, (kind, id) => {
    const item = (kind === 'combo' ? combos : products).find((x) => x.id === id);
    return item ? { store, item } : null;
  });
}

/* ---------- Produto e combo ---------- */

export async function itemView(ctx, kind) {
  const { root, params: { storeId, id } } = ctx;
  const [store, item] = await Promise.all([
    readStore(storeId),
    catalog(kind === 'combo' ? 'combos' : 'products', storeId, id),
  ]);
  if (!ctx.isCurrent()) return;
  if (!store || !item) { root.innerHTML = notFoundHtml; return; }
  if (kind === 'product') recent.add(storeId, id);

  let parts = [];
  if (kind === 'combo') {
    parts = await Promise.all(item.productIds.map(pid => catalog('products', storeId, pid)));
    if (!ctx.isCurrent()) return;
    if (parts.some(p => !p)) { root.innerHTML = notFoundHtml; return; }
  }

  const images = (kind === 'combo' ? [item.image] : item.images ?? []).map(safeImg).filter(Boolean);
  const eff = kind === 'combo' ? item.price : effPrice(item);
  const regular = kind === 'combo' ? parts.reduce((s, p) => s + effPrice(p), 0) : item.price;
  const stock = kind === 'combo' ? (parts.length && parts.every((p) => p.available) ? 99 : 0) : item.available ? 99 : 0;
  const maxQty = Math.min(stock, 10);
  const url = itemUrl(kind, storeId, id);
  const shareText = `${item.name} por ${brl(eff)} na ${store.name}\n${url}`;
  const prefix = ctx.preview ? 'preview-' : '';

  root.innerHTML = `
    <section class="page detail">
      ${ctx.preview ? '' : `<a class="back" href="#/loja/${esc(storeId)}">&larr; ${esc(store.name)}</a>`}
      <div class="detail-grid">
        <div class="gallery">
          <div class="gallery-main">${media(images[0], item.name)}</div>
          ${images.length > 1 ? `<div class="thumbs">${images.map((u, i) => `<button type="button" class="thumb" data-img="${esc(u)}" aria-label="Ver imagem ${i + 1}"><img src="${esc(u)}" alt="" referrerpolicy="no-referrer"></button>`).join('')}</div>` : ''}
        </div>
        <div class="info">
          <p class="muted small">${kind === 'combo' ? 'Super Combo' : esc(item.category)}</p>
          <h1>${esc(item.name)}</h1>
          <p class="price price-lg">${brl(eff)}${regular > eff ? `<s>${brl(regular)}</s>` : ''}</p>
          <p class="desc">${esc(item.description)}</p>
          ${kind === 'combo' ? `<h2>Neste combo</h2><ul class="includes">${parts.map((p) => `<li><a href="#/produto/${esc(storeId)}/${esc(p.id)}">${esc(p.name)}</a></li>`).join('')}</ul>` : ''}
          ${stock > 0 ? `
            <div class="buy">
              <label class="field"><span>Qtd.</span><select id="${prefix}qty">${Array.from({ length: maxQty }, (_, i) => `<option>${i + 1}</option>`).join('')}</select></label>
              <button class="btn btn-primary" type="button" id="${prefix}add">Adicionar ao carrinho</button>
              ${kind === 'product' ? favButton(storeId, id, true) : ''}
            </div>` : `<p><strong>Indisponível no momento.</strong></p>${kind === 'product' ? `<div class="buy">${favButton(storeId, id, true)}</div>` : ''}`}
          <details class="disclosure">
            <summary>${icon('share')} Compartilhar <span class="disclosure-icon" aria-hidden="true"></span></summary>
            <div class="share-row">
              <a class="btn btn-secondary btn-small" href="${esc(whatsappUrl(shareText))}" target="_blank" rel="noopener noreferrer">WhatsApp</a>
              <button class="btn btn-secondary btn-small" type="button" id="${prefix}share-copy">${icon('copy')}<span>Copiar link</span></button>
              ${navigator.share ? `<button class="btn btn-secondary btn-small" type="button" id="${prefix}share-native">Mais opções</button>` : ''}
            </div>
          </details>
          <div id="${prefix}ship" class="ship-box"></div>
          ${ctx.fromStore
            ? '<button type="button" class="btn btn-secondary" data-close>Continuar explorando a loja</button>'
            : `<a class="btn btn-secondary" href="#/loja/${esc(storeId)}">Continuar explorando a loja</a>`}
        </div>
      </div>
      ${kind === 'product' ? `<section class="social" id="${prefix}reviews"></section><section class="social" id="${prefix}qa"></section>` : ''}
      ${ctx.preview ? '' : '<div id="recent" class="section"></div>'}
    </section>`;

  const page = root.firstElementChild;
  page.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-img]');
    if (t) page.querySelector('.gallery-main').innerHTML = media(t.dataset.img, item.name);
    if (e.target.closest('#' + prefix + 'add')) addToCart(store, kind, item, Number(page.querySelector('#' + prefix + 'qty').value));
    if (e.target.closest('#' + prefix + 'share-copy')) toast((await copyText(url)) ? 'Link copiado.' : 'Não foi possível copiar o link.', 'info');
    if (e.target.closest('#' + prefix + 'share-native')) {
      try { await navigator.share({ title: item.name, text: `${item.name} por ${brl(eff)}`, url }); } catch { /* o usuário fechou o menu de compartilhar */ }
    }
  });

  mountShipping(page.querySelector('.ship-box'), ctx, storeId);
  mountRecent(page.querySelector('#recent'), ctx, `${storeId}:${id}`);
  if (kind === 'product') {
    mountReviews(page.querySelector('#' + prefix + 'reviews'), ctx, store, item);
    mountQuestions(page.querySelector('#' + prefix + 'qa'), ctx, store, item);
  }
}

/* ---------- Busca global ---------- */

const SEARCH_LIMIT = 150;
async function loadCatalog() {
  const [stores, products] = await Promise.all([loadStores(), catalog('products')]);
  const names = new Map(stores.map(s => [s.id, s.name]));
  const items = products.filter(p => names.has(p.storeId)).map(p => ({ ...p, storeName: names.get(p.storeId) }));
  return { items, capped: products.length >= SEARCH_LIMIT };
}

export async function searchView(ctx) {
  const { root, params: { q = '' } } = ctx;
  const f = newFilters(q.trim());
  root.innerHTML = `
    <section class="page">
      <div class="page-head"><h1 id="s-title">Busca</h1><p class="muted">Resultados de todas as lojas da plataforma.</p></div>
      <div id="recent" class="section"></div>
      ${filtersHtml(f)}
      <p id="count" class="muted small result-count" aria-live="polite"></p>
      <div id="products" class="grid" aria-live="polite"><p class="loading">Buscando em todas as lojas...</p></div>
    </section>`;
  const page = root.firstElementChild;
  page.querySelector('#s-title').textContent = f.q ? `Resultados para "${f.q}"` : 'Todos os produtos';
  mountRecent(page.querySelector('#recent'), ctx);

  let data;
  try { data = await loadCatalog(); } catch { if (ctx.isCurrent()) root.innerHTML = errorHtml; return; }
  if (!ctx.isCurrent()) return;

  const draw = () => {
    drawCats(page, f, sortedCats(data.items));
    const shown = applyFilters(data.items, f);
    page.querySelector('#count').textContent = `${shown.length} ${shown.length === 1 ? 'produto' : 'produtos'}${data.capped ? `. Busca nos primeiros ${SEARCH_LIMIT} produtos da plataforma.` : ''}`;
    page.querySelector('#products').innerHTML = shown.length
      ? shown.map((p) => productCard(p.storeId, p, { storeName: p.storeName })).join('')
      : '<p class="muted">Nenhum produto encontrado. Tente outras palavras ou limpe os filtros.</p>';
  };
  draw();
  bindFilters(page, f, draw);
  bindAdd(page, (kind, pid, sid) => {
    const item = data.items.find((x) => x.id === pid && x.storeId === sid);
    return item ? { store: { id: item.storeId, name: item.storeName }, item } : null;
  });
}

/* ---------- Favoritos ---------- */

export async function wishlistView(ctx) {
  const { root } = ctx;
  root.innerHTML = `
    <section class="page">
      <div class="page-head"><h1>Favoritos</h1><p class="muted">Produtos que você salvou para ver depois.</p></div>
      <div id="products" class="grid" aria-live="polite"><p class="loading">Carregando favoritos...</p></div>
    </section>`;
  const page = root.firstElementChild;
  const box = page.querySelector('#products');
  const products = new Map();
  const stores = new Map();

  const refresh = async () => {
    if (!wishlist.loaded()) return;
    const refs = wishlist.items().slice(0, 60);
    await Promise.all(refs.map(async (r) => {
      if (!products.has(r.key)) {
        products.set(r.key, await catalog('products', r.storeId, r.productId).catch(() => null));
      }
      if (!stores.has(r.storeId)) stores.set(r.storeId, await readStore(r.storeId).catch(() => null));
    }));
    if (!ctx.isCurrent()) return;
    const shown = refs.map((r) => products.get(r.key)).filter((p) => p && stores.get(p.storeId));
    box.innerHTML = shown.length
      ? shown.map((p) => productCard(p.storeId, p, { storeName: stores.get(p.storeId).name })).join('')
      : '<div class="empty"><p>Você ainda não favoritou produtos.</p><a class="btn btn-primary" href="#/">Explorar lojas</a></div>';
  };
  window.addEventListener('wishlist:changed', refresh);
  ctx.onCleanup(() => window.removeEventListener('wishlist:changed', refresh));
  refresh();

  bindAdd(page, (kind, pid, sid) => {
    const item = [...products.values()].find((p) => p && p.id === pid && p.storeId === sid);
    return item && stores.get(sid) ? { store: stores.get(sid), item } : null;
  });
}
