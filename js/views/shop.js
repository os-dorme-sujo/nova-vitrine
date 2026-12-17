import { db, auth } from '../firebase.js';
import { collection, doc, getDoc, onSnapshot, query, where, writeBatch, serverTimestamp } from '../sdk.js';
import { session, cart, lineKey, coupons, discountFor } from '../state.js';
import {
  esc, safeImg, brl, toast, UserError, bindForm, fmtDate, markSvg, effPrice, discountPct,
  digits, icon, STATUS_LABEL, notFoundHtml, errorHtml, storeInfoHtml,
} from '../util.js';
import { go } from '../router.js';
import { flags } from '../flags.js';
import { favButton } from '../wishlist.js';
import { mountShipping, estimateShipping, shippingNoteHtml, fmtCep } from '../shipping.js';
import { renderOrderSuccess } from '../pix.js';
import { timelineHtml } from '../timeline.js';
import { buyAgain } from '../rebuy.js';
import { mountRecent } from '../recentbar.js';
import { pulse } from '../interactions.js';

const STYLE_LABEL = { Masculina: 'Moda masculina', Feminina: 'Moda feminina', Ambos: 'Moda masculina e feminina' };
const placeholder = `<div class="ph">${markSvg('mark')}</div>`;
const media = (url, alt) =>
  url ? `<img src="${esc(url)}" alt="${esc(alt)}" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : placeholder;
const list = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));
const errorBox = '<p class="form-error" role="alert" tabindex="-1" hidden></p>';

/* ---------- Lojas ---------- */

export function storesView(ctx) {
  const { root } = ctx;
  root.innerHTML = `
    <section class="page">
      <div class="page-head"><h1>Lojas</h1><p class="muted">Escolha uma loja e explore a vitrine.</p></div>
      <div id="recent" class="section"></div>
      <div class="toolbar">
        <label class="field search"><span class="sr-only">Buscar loja</span><input id="q" type="search" placeholder="Buscar loja"></label>
        <div class="chips" role="group" aria-label="Filtrar por estilo">
          ${['Todas', 'Masculina', 'Feminina'].map((s, i) => `<button class="chip" type="button" data-style="${s}" aria-pressed="${i === 0}">${s}</button>`).join('')}
        </div>
      </div>
      <div id="list" class="grid grid-stores" aria-live="polite"><p class="loading">Carregando lojas...</p></div>
    </section>`;

  const page = root.firstElementChild;
  const listEl = page.querySelector('#list');
  mountRecent(page.querySelector('#recent'), ctx);
  let stores = [];
  let style = 'Todas';
  let term = '';

  const draw = () => {
    const t = term.trim().toLowerCase();
    const items = stores.filter((s) =>
      (style === 'Todas' || s.style === style || s.style === 'Ambos') && (!t || s.name.toLowerCase().includes(t)));
    listEl.innerHTML = items.length
      ? items.map((s) => `
        <a class="card store" href="#/loja/${esc(s.id)}" aria-haspopup="dialog">
          ${safeImg(s.logo)
            ? `<img class="store-logo" src="${esc(safeImg(s.logo))}" alt="" loading="lazy" referrerpolicy="no-referrer">`
            : `<span class="monogram" aria-hidden="true">${esc(s.name.charAt(0).toUpperCase())}</span>`}
          <h3>${esc(s.name)}</h3>
          <p class="muted small">${esc(STYLE_LABEL[s.style] ?? s.style)}</p>
          <span class="link">Ver vitrine</span>
        </a>`).join('')
      : '<p class="muted">Nenhuma loja encontrada.</p>';
  };

  page.querySelector('#q').addEventListener('input', (e) => { term = e.target.value; draw(); });
  page.querySelector('.chips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-style]');
    if (!b) return;
    style = b.dataset.style;
    page.querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-pressed', String(c === b)));
    draw();
  });

  const unsub = onSnapshot(collection(db, 'stores'), (snap) => {
    if (!ctx.isCurrent()) return;
    stores = list(snap).filter((s) => s.active !== false).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    draw();
  }, (e) => { console.error(e); listEl.innerHTML = '<p class="muted">Não foi possível carregar as lojas.</p>'; });
  ctx.onCleanup(unsub);
}

/* ---------- Vitrine ---------- */

export function productCard(storeId, p, opts = {}) {
  const eff = effPrice(p);
  const promo = eff < p.price;
  const href = `#/produto/${esc(storeId)}/${esc(p.id)}`;
  const inStock = (p.stock ?? 0) > 0;
  return `
    <article class="card product">
      ${favButton(storeId, p.id)}
      <a class="card-media" href="${href}" aria-haspopup="dialog" aria-label="${esc(p.name)}">${media(safeImg(p.thumb || p.images?.[0]), p.name)}${promo ? `<span class="badge">-${discountPct(p)}%</span>` : ''}</a>
      <div class="card-body">
        <p class="muted small">${esc(p.category)}${opts.storeName ? ` · ${esc(opts.storeName)}` : ''}</p>
        <h3><a href="${href}" aria-haspopup="dialog">${esc(p.name)}</a></h3>
        <p class="price">${brl(eff)}${promo ? `<s>${brl(p.price)}</s>` : ''}</p>
        ${inStock
          ? `<button class="btn btn-primary btn-block" type="button" data-kind="product" data-store="${esc(storeId)}" data-add="${esc(p.id)}">Adicionar ao carrinho</button>`
          : '<button class="btn btn-secondary btn-block" type="button" disabled>Esgotado</button>'}
      </div>
    </article>`;
}

export function comboCard(storeId, c, parts) {
  const sum = parts.reduce((s, p) => s + effPrice(p), 0);
  const save = sum - c.price;
  const href = `#/combo/${esc(storeId)}/${esc(c.id)}`;
  return `
    <article class="card combo">
      <a class="card-media" href="${href}" aria-haspopup="dialog" aria-label="${esc(c.name)}">${media(safeImg(c.image), c.name)}${save > 0 ? `<span class="badge">Economize ${brl(save)}</span>` : ''}</a>
      <div class="card-body">
        <p class="muted small">Super Combo · ${parts.length} peças</p>
        <h3><a href="${href}" aria-haspopup="dialog">${esc(c.name)}</a></h3>
        <p class="price">${brl(c.price)}${save > 0 ? `<s>${brl(sum)}</s>` : ''}</p>
        <button class="btn btn-primary btn-block" type="button" data-kind="combo" data-add="${esc(c.id)}">Adicionar combo</button>
      </div>
    </article>`;
}

export function addToCart(store, kind, item, qty) {
  const key = `${store.id}:${kind}:${item.id}`;
  const existing = cart.lines().find((l) => lineKey(l) === key)?.qty ?? 0;
  if (kind === 'product') {
    const max = Math.min(item.stock ?? 0, 99);
    if (existing + qty > max) { toast(`Estoque disponível: ${max}.`, 'error'); return false; }
  }
  const image = safeImg(kind === 'combo' ? item.image : item.thumb || item.images?.[0]);
  cart.add({
    storeId: store.id, storeName: store.name, kind, id: item.id, name: item.name,
    image: image.length > 40_000 ? '' : image,
    price: kind === 'combo' ? item.price : effPrice(item), qty,
  });
  toast('Adicionado ao carrinho.');
  return true;
}

export async function storefrontView(ctx) {
  const { root, params: { storeId } } = ctx;
  const storeSnap = await getDoc(doc(db, 'stores', storeId));
  if (!storeSnap.exists() || storeSnap.data().active === false) { root.innerHTML = notFoundHtml; return; }
  let store = { id: storeSnap.id, ...storeSnap.data() };

  root.innerHTML = `
    <section class="page">
      <a class="back" href="#/">&larr; Lojas</a>
      <div class="page-head" id="store-head"></div>
      <div id="combos" class="section"></div>
      <div id="cats" class="chips" role="group" aria-label="Categorias"></div>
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

  ctx.onCleanup(onSnapshot(doc(db, 'stores', storeId), (snap) => {
    if (!ctx.isCurrent()) return;
    if (!snap.exists() || snap.data().active === false) { root.innerHTML = notFoundHtml; return; }
    store = { id: snap.id, ...snap.data() };
    drawStoreHead();
  }));

  let products = [];
  let combos = [];
  let cat = 'Todas';
  let loaded = false;

  const draw = () => {
    if (!loaded) return;
    const byId = new Map(products.map((p) => [p.id, p]));
    const validCombos = (flags.get('combos') ? combos : [])
      .map((c) => ({ c, parts: (c.productIds ?? []).map((id) => byId.get(id)).filter(Boolean) }))
      .filter(({ c, parts }) => parts.length === (c.productIds ?? []).length && parts.length >= 2 && parts.every((p) => (p.stock ?? 0) > 0));
    page.querySelector('#combos').innerHTML = validCombos.length
      ? `<h2>Super Combos</h2><div class="grid grid-wide">${validCombos.map(({ c, parts }) => comboCard(store.id, c, parts)).join('')}</div>`
      : '';

    const cats = ['Todas', ...new Set(products.map((p) => p.category).filter(Boolean))];
    if (!cats.includes(cat)) cat = 'Todas';
    page.querySelector('#cats').innerHTML = cats.length > 2
      ? cats.map((c) => `<button class="chip" type="button" data-cat="${esc(c)}" aria-pressed="${c === cat}">${esc(c)}</button>`).join('')
      : '';
    const shown = products.filter((p) => cat === 'Todas' || p.category === cat).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    page.querySelector('#products').innerHTML = shown.length ? shown.map((p) => productCard(store.id, p)).join('') : '<p class="muted">Esta loja ainda não publicou produtos.</p>';
  };

  let pending = 2;
  const sub = (name, set) => {
    const u = onSnapshot(collection(db, 'stores', storeId, name), (snap) => {
      if (!ctx.isCurrent()) return;
      set(list(snap).filter((x) => x.active !== false));
      if (pending > 0) pending -= 1;
      if (pending === 0) loaded = true;
      draw();
    }, (e) => { console.error(e); toast('Falha ao carregar a vitrine.', 'error'); });
    ctx.onCleanup(u);
  };
  sub('products', (v) => { products = v; });
  sub('combos', (v) => { combos = v; });
  window.addEventListener('flags:changed', draw);
  ctx.onCleanup(() => window.removeEventListener('flags:changed', draw));

  page.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-cat]');
    if (chip) { cat = chip.dataset.cat; draw(); return; }
    const b = e.target.closest('[data-add]');
    if (!b) return;
    const kind = b.dataset.kind;
    const item = (kind === 'combo' ? combos : products).find((x) => x.id === b.dataset.add);
    if (item) addToCart(store, kind, item, 1);
  });
}

/* ---------- Produto e combo ---------- */

export async function itemView(ctx, kind) {
  const { root, params: { storeId, id } } = ctx;
  const [storeSnap, itemSnap] = await Promise.all([
    getDoc(doc(db, 'stores', storeId)),
    getDoc(doc(db, 'stores', storeId, kind === 'combo' ? 'combos' : 'products', id)),
  ]);
  if (!storeSnap.exists() || !itemSnap.exists() || itemSnap.data().active === false) { root.innerHTML = notFoundHtml; return; }
  const store = { id: storeSnap.id, ...storeSnap.data() };
  const item = { id: itemSnap.id, ...itemSnap.data() };

  let parts = [];
  if (kind === 'combo') {
    const snaps = await Promise.all((item.productIds ?? []).map((pid) => getDoc(doc(db, 'stores', storeId, 'products', pid))));
    parts = snaps.filter((s) => s.exists() && s.data().active !== false).map((s) => ({ id: s.id, ...s.data() }));
  }

  const images = (kind === 'combo' ? [item.image] : item.images ?? []).map(safeImg).filter(Boolean);
  const eff = kind === 'combo' ? item.price : effPrice(item);
  const regular = kind === 'combo' ? parts.reduce((s, p) => s + effPrice(p), 0) : item.price;
  const stock = kind === 'combo' ? (parts.length && parts.every((p) => (p.stock ?? 0) > 0) ? 99 : 0) : item.stock ?? 0;
  const maxQty = Math.min(stock, 10);

  root.innerHTML = `
    <section class="page detail">
      <a class="back" href="#/loja/${esc(storeId)}">&larr; ${esc(store.name)}</a>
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
              <label class="field" for="qty"><span>Qtd.</span><select id="qty">${Array.from({ length: maxQty }, (_, i) => `<option>${i + 1}</option>`).join('')}</select></label>
              <button class="btn btn-primary" type="button" id="add">Adicionar ao carrinho</button>
            </div>` : '<p><strong>Indisponível no momento.</strong></p>'}
          <a class="btn btn-secondary" href="#/loja/${esc(storeId)}">Continuar explorando a loja</a>
        </div>
      </div>
    </section>`;

  const page = root.firstElementChild;
  page.addEventListener('click', (e) => {
    const t = e.target.closest('[data-img]');
    if (t) page.querySelector('.gallery-main').innerHTML = media(t.dataset.img, item.name);
    if (e.target.closest('#add')) addToCart(store, kind, item, Number(page.querySelector('#qty').value));
  });
}

/* ---------- Cupons e carrinho ---------- */

export async function validateCoupon(storeId, rawCode, subtotal) {
  const code = String(rawCode).trim().toUpperCase();
  if (!/^[A-Z0-9]{3,20}$/.test(code)) throw new UserError('Código de cupom inválido.');
  const snap = await getDoc(doc(db, 'stores', storeId, 'coupons', code));
  if (!snap.exists() || !snap.data().active) throw new UserError('Cupom não encontrado ou inativo.');
  const c = snap.data();
  if (c.expiresAt && c.expiresAt.toMillis() < Date.now()) throw new UserError('Este cupom expirou.');
  if (c.minOrder && subtotal < c.minOrder) throw new UserError(`Pedido mínimo de ${brl(c.minOrder)} para este cupom.`);
  const usage = await getDoc(doc(db, 'stores', storeId, 'coupons', code, 'redemptions', auth.currentUser.uid));
  const used = usage.exists() ? usage.data().count : 0;
  if (used >= c.maxPerCustomer) throw new UserError('Você já atingiu o limite de uso deste cupom.');
  return { code, type: c.type, value: c.value, minOrder: c.minOrder ?? 0, maxPerCustomer: c.maxPerCustomer, used };
}

export function cartView(ctx) {
  const { root } = ctx;
  let drawn = false;
  const draw = () => {
    root.classList.toggle('no-anim', drawn);
    drawn = true;
    const lines = cart.lines();
    if (!lines.length) {
      root.innerHTML = '<section class="page empty"><h1>Seu carrinho está vazio</h1><p>Explore as lojas e adicione produtos.</p><a class="btn btn-primary" href="#/">Ver lojas</a></section>';
      return;
    }
    const groups = new Map();
    lines.forEach((l) => groups.set(l.storeId, [...(groups.get(l.storeId) ?? []), l]));

    root.innerHTML = `<section class="page"><h1>Carrinho</h1>${[...groups].map(([sid, ls]) => {
      const subtotal = ls.reduce((s, l) => s + l.price * l.qty, 0);
      const coupon = flags.get('coupons') ? coupons.get(sid) ?? null : null;
      const discount = discountFor(coupon, subtotal);
      return `
        <div class="cart-group" data-store="${esc(sid)}">
          <h2><a href="#/loja/${esc(sid)}">${esc(ls[0].storeName)}</a></h2>
          <div class="cart-lines">
          ${ls.map((l) => {
            const key = lineKey(l);
            return `
            <div class="cart-line">
              <div class="thumb-img">${media(safeImg(l.image), l.name)}</div>
              <div class="line-info">
                <strong class="line-name">${esc(l.name)}</strong>
                <p class="muted small line-unit">${l.kind === 'combo' ? 'Super Combo · ' : ''}${brl(l.price)} cada</p>
                <div class="line-controls">
                  <div class="qty" role="group" aria-label="Quantidade de ${esc(l.name)}">
                    <button type="button" data-qty="${esc(key)}" data-delta="-1" aria-label="Diminuir quantidade">&minus;</button>
                    <span aria-live="polite">${l.qty}</span>
                    <button type="button" data-qty="${esc(key)}" data-delta="1" aria-label="Aumentar quantidade">+</button>
                  </div>
                  <button type="button" class="linkbtn" data-remove="${esc(key)}">Remover</button>
                </div>
              </div>
              <strong class="line-price">${brl(l.price * l.qty)}</strong>
            </div>`;
          }).join('')}
          </div>
          <aside class="cart-side">
          <div class="ship-box" data-ship="${esc(sid)}"></div>
          ${!flags.get('coupons') ? '' : coupon
            ? `<p>Cupom <strong>${esc(coupon.code)}</strong> aplicado. <button type="button" class="linkbtn" data-remove-coupon>Remover cupom</button></p>
               ${coupon.minOrder && subtotal < coupon.minOrder ? `<p class="muted small">O pedido mínimo deste cupom é ${brl(coupon.minOrder)}.</p>` : ''}`
            : `<form class="coupon" data-store="${esc(sid)}">
                 <label class="field" for="c-${esc(sid)}"><span>Cupom de desconto</span><input id="c-${esc(sid)}" name="code" maxlength="20" autocomplete="off"></label>
                 <button class="btn btn-secondary" type="submit">Aplicar</button>
                 ${errorBox}
               </form>`}
          <div class="summary">
            <div><span>Subtotal</span><span>${brl(subtotal)}</span></div>
            ${discount ? `<div><span>Desconto</span><span>-${brl(discount)}</span></div>` : ''}
            <div class="total"><span>Total</span><span>${brl(subtotal - discount)}</span></div>
          </div>
          <a class="btn btn-primary btn-block" href="#/checkout/${esc(sid)}">Finalizar compra</a>
          </aside>
        </div>`;
    }).join('')}
      <a class="back" href="#/">&larr; Continuar explorando lojas</a></section>`;

    const page = root.firstElementChild;
    page.addEventListener('click', (e) => {
      const q = e.target.closest('[data-qty]');
      if (q) {
        const cur = cart.lines().find((l) => lineKey(l) === q.dataset.qty);
        if (cur) cart.setQty(q.dataset.qty, cur.qty + Number(q.dataset.delta));
        draw();
        // O total e os controles são redesenhados juntos. Mantém o foco na mesma ação.
        const next = [...root.querySelectorAll('[data-qty]')].find((button) =>
          button.dataset.qty === q.dataset.qty && button.dataset.delta === q.dataset.delta);
        next?.focus({ preventScroll: true });
        pulse(next);
        return;
      }
      const r = e.target.closest('[data-remove]');
      if (r) { cart.remove(r.dataset.remove); draw(); return; }
      const rc = e.target.closest('[data-remove-coupon]');
      if (rc) { coupons.delete(rc.closest('.cart-group').dataset.store); draw(); }
    });
    page.querySelectorAll('[data-ship]').forEach((box) => mountShipping(box, ctx, box.dataset.ship));
    page.querySelectorAll('form.coupon').forEach((form) => {
      bindForm(form, async (fd) => {
        const sid = form.dataset.store;
        const subtotal = cart.lines().filter((l) => l.storeId === sid).reduce((s, l) => s + l.price * l.qty, 0);
        coupons.set(sid, await validateCoupon(sid, fd.get('code'), subtotal));
        toast('Cupom aplicado.');
        draw();
      });
    });
  };
  draw();
  window.addEventListener('flags:changed', draw);
  ctx.onCleanup(() => window.removeEventListener('flags:changed', draw));
}

/* ---------- Checkout ---------- */

export async function checkoutView(ctx) {
  const { root, params: { storeId } } = ctx;
  const lines = cart.lines().filter((l) => l.storeId === storeId);
  if (!lines.length) { go('carrinho'); return; }
  const uid = auth.currentUser.uid;

  const resolved = await Promise.all(lines.map(async (l) => {
    const snap = await getDoc(doc(db, 'stores', storeId, l.kind === 'combo' ? 'combos' : 'products', l.id));
    const d = snap.exists() ? snap.data() : null;
    const ok = !!d && d.active !== false && (l.kind === 'combo' || (d.stock ?? 0) >= l.qty);
    const unit = !d ? 0 : l.kind === 'combo' ? d.price : effPrice(d);
    return { line: l, ok, unit, name: d?.name ?? l.name };
  }));
  const storeSnap = await getDoc(doc(db, 'stores', storeId));
  const storeInfo = storeSnap.exists() ? storeSnap.data() : {};
  const blocked = resolved.some((r) => !r.ok);
  const subtotal = resolved.reduce((s, r) => s + r.unit * r.line.qty, 0);

  let coupon = flags.get('coupons') ? coupons.get(storeId) ?? null : null;
  if (coupon) {
    try {
      coupon = await validateCoupon(storeId, coupon.code, subtotal);
      coupons.set(storeId, coupon);
    } catch {
      coupons.delete(storeId);
      coupon = null;
      toast('O cupom não é mais válido e foi removido.', 'error');
    }
  }
  const discount = discountFor(coupon, subtotal);
  const total = subtotal - discount;
  const storeName = lines[0].storeName;
  const p = session.profile ?? {};

  root.innerHTML = `
    <section class="page">
      <a class="back" href="#/carrinho">&larr; Voltar ao carrinho</a>
      <h1>Finalizar compra</h1>
      <div class="checkout">
        <form class="panel" id="order">
          <h2>Entrega</h2>
          ${errorBox}
          <label class="field" for="o-name"><span>Nome</span><input id="o-name" name="name" required maxlength="100" value="${esc(p.name ?? '')}"></label>
          <label class="field" for="o-phone"><span>Telefone</span><input id="o-phone" name="phone" type="tel" required value="${esc(p.phone ?? '')}"></label>
          <label class="field" for="o-address"><span>Endereço</span><input id="o-address" name="address" required maxlength="200" value="${esc(p.address ?? '')}"></label>
          <label class="field" for="o-cep"><span>CEP (para estimar o prazo)</span><input id="o-cep" name="cep" inputmode="numeric" maxlength="9" autocomplete="postal-code" placeholder="00000-000" value="${esc(fmtCep(p.cep ?? ''))}"></label>
          <details class="disclosure">
            <summary>Adicionar observação <span class="disclosure-icon" aria-hidden="true"></span></summary>
            <label class="field" for="o-note"><span class="sr-only">Observação (opcional)</span><textarea id="o-note" name="note" rows="2" maxlength="300"></textarea></label>
          </details>
          <p class="muted small">O pagamento é combinado diretamente com a loja após a confirmação do pedido.</p>
          <button class="btn btn-primary btn-block" type="submit" ${blocked || flags.get('maintenance') ? 'disabled' : ''}>Confirmar pedido</button>
          ${blocked ? '<p class="flag">Alguns itens ficaram indisponíveis. Ajuste o carrinho para continuar.</p>' : ''}
          ${flags.get('maintenance') ? '<p class="flag">Novos pedidos estão suspensos por manutenção.</p>' : ''}
        </form>
        <aside class="panel">
          <h2>${esc(storeName)}</h2>
          <ul class="items-list">
            ${resolved.map((r) => `<li><span>${r.line.qty} x ${esc(r.name)}${r.ok ? '' : ' <span class="flag">(indisponível)</span>'}</span><span>${brl(r.unit * r.line.qty)}</span></li>`).join('')}
          </ul>
          <div class="summary">
            <div><span>Subtotal</span><span>${brl(subtotal)}</span></div>
            ${discount ? `<div><span>Desconto (${esc(coupon.code)})</span><span>-${brl(discount)}</span></div>` : ''}
            <div class="total"><span>Total</span><span>${brl(total)}</span></div>
          </div>
          <div id="ship-note" class="ship-note"></div>
        </aside>
      </div>
    </section>`;

  const cepInput = root.querySelector('#o-cep');
  const shipNote = root.querySelector('#ship-note');
  const drawShip = () => { shipNote.innerHTML = shippingNoteHtml(storeInfo.cep, cepInput.value); };
  cepInput.addEventListener('input', drawShip);
  drawShip();

  bindForm(root.querySelector('#order'), async (fd) => {
    if (flags.get('maintenance')) throw new UserError('Novos pedidos estão suspensos por manutenção.');
    const name = String(fd.get('name')).trim();
    const phone = digits(fd.get('phone'));
    const address = String(fd.get('address')).trim();
    if (name.length < 3) throw new UserError('Informe o nome.');
    if (phone.length < 10 || phone.length > 11) throw new UserError('Informe um telefone com DDD.');
    if (address.length < 8) throw new UserError('Informe o endereço completo.');

    const ship = estimateShipping(storeInfo.cep, fd.get('cep'));
    const orderRef = doc(collection(db, 'orders'));
    const batch = writeBatch(db);
    batch.set(orderRef, {
      storeId, storeName, customerId: uid,
      customer: { name, phone, address, cep: digits(fd.get('cep')).slice(0, 8) },
      items: resolved.map((r) => ({ kind: r.line.kind, id: r.line.id, name: r.name, qty: r.line.qty, unitPrice: r.unit })),
      subtotal, discount, total,
      shippingEstimate: ship,
      couponCode: coupon?.code ?? null,
      note: String(fd.get('note')).trim(),
      status: 'pendente',
      createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    });
    if (coupon) {
      batch.set(doc(db, 'stores', storeId, 'coupons', coupon.code, 'redemptions', uid), {
        count: coupon.used + 1, updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    cart.clearStore(storeId);

    renderOrderSuccess(root, { code: orderRef.id.slice(0, 8).toUpperCase(), storeName, store: storeInfo, total, ship });
  });
}

/* ---------- Pedidos do cliente ---------- */

export function statusBadge(status) {
  const cls = status === 'cancelado' ? 'is-off' : status === 'entregue' ? 'is-done' : status === 'pendente' ? '' : 'is-active';
  return `<span class="status ${cls}">${esc(STATUS_LABEL[status] ?? status)}</span>`;
}

export function ordersView(ctx) {
  const { root } = ctx;
  root.innerHTML = '<section class="page"><h1>Meus pedidos</h1><div id="orders"><p class="loading">Carregando pedidos...</p></div></section>';
  const box = root.querySelector('#orders');
  let current = [];
  box.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-rebuy]');
    if (!btn) return;
    const order = current.find((o) => o.id === btn.dataset.rebuy);
    if (!order) return;
    btn.disabled = true;
    try { await buyAgain(order); } catch (ex) { console.error(ex); toast('Não foi possível adicionar os itens.', 'error'); } finally { btn.disabled = false; }
  });
  const q = query(collection(db, 'orders'), where('customerId', '==', auth.currentUser.uid));
  const unsub = onSnapshot(q, (snap) => {
    if (!ctx.isCurrent()) return;
    const orders = list(snap).sort((a, b) => (b.createdAt?.toMillis?.() ?? Infinity) - (a.createdAt?.toMillis?.() ?? Infinity));
    current = orders;
    box.innerHTML = orders.length ? orders.map((o) => {
      return `
        <article class="order-card">
          <div class="order-head">
            <div><strong>#${esc(o.id.slice(0, 8).toUpperCase())}</strong> · ${esc(o.storeName)}<br><span class="muted small">${esc(fmtDate(o.createdAt))}</span></div>
            ${statusBadge(o.status)}
          </div>
          ${timelineHtml(o)}
          <ul class="items-list">${o.items.map((i) => `<li><span>${i.qty} x ${esc(i.name)}</span><span>${brl(i.unitPrice * i.qty)}</span></li>`).join('')}</ul>
          <div class="summary"><div class="total"><span>Total</span><span>${brl(o.total)}</span></div></div>
          ${o.shippingEstimate ? `<p class="muted small">Frete estimado: ${brl(o.shippingEstimate.cents)}, de ${o.shippingEstimate.minDays} a ${o.shippingEstimate.maxDays} dias. Valor final combinado com a loja.</p>` : ''}
          <div class="order-actions"><button type="button" class="btn btn-secondary btn-small" data-rebuy="${esc(o.id)}">${icon('repeat')}<span>Comprar novamente</span></button></div>
        </article>`;
    }).join('') : '<div class="empty"><p>Você ainda não fez pedidos.</p><a class="btn btn-primary" href="#/">Explorar lojas</a></div>';
  }, (e) => { console.error(e); box.innerHTML = errorHtml; });
  ctx.onCleanup(unsub);
}
