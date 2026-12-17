import { productImages, managedList, managedStore, observe, command, orders as loadOrders } from '../data.js';
import { session } from '../state.js';
import {
  esc, icon, safeImg, parseMoney, bindMoney, imageFileToDataUrl, makeThumb, IMG_LIMITS, brl, toCents, fromCents, toast, UserError, bindForm, field, openModal, fmtDate,
  effPrice, friendly, markSvg, STATUS_ALL, STATUS_LABEL,
} from '../util.js';
import { statusBadge } from './shop.js';
import { tabPerfil } from './admin-perfil.js';
import { tabPerguntas } from './admin-perguntas.js';

const TABS = [
  ['resumo', 'Resumo', 'dashboard'], ['produtos', 'Produtos', 'package'], ['combos', 'Super Combos', 'layers'],
  ['cupons', 'Cupons', 'tag'], ['pedidos', 'Pedidos', 'orders'], ['perguntas', 'Perguntas', 'chat'], ['perfil', 'Perfil da loja', 'store'],
];
const sid = () => session.store.id;
const errorBox = '<p class="form-error" role="alert" tabindex="-1" hidden></p>';
const thumb = (url) => `<div class="thumb-img">${url ? `<img src="${esc(url)}" alt="" referrerpolicy="no-referrer">` : `<div class="ph">${markSvg('mark')}</div>`}</div>`;
const byName = (a, b) => a.name.localeCompare(b.name, 'pt-BR');

export async function adminView(ctx) {
  const storeId = sid();
  const shop = await managedStore(storeId);
  if (!ctx.isCurrent()) return;
  session.store = shop;
  const tabs = TABS.filter(([key]) => shop.role === 'owner' || !['perfil', 'cupons'].includes(key));
  const tab = tabs.some(([k]) => k === ctx.params.tab) ? ctx.params.tab : 'resumo';
  ctx.root.innerHTML = `
    <section class="page admin">
      <aside class="admin-nav">
        <p class="admin-store">${esc(session.store.name)}</p>
        <nav aria-label="Painel do lojista">${tabs.map(([k, l, ico]) => `<a href="#admin/${k}" ${k === tab ? 'aria-current="page"' : ''}>${icon(ico)}<span>${l}</span></a>`).join('')}</nav>
      </aside>
      <div class="admin-main" id="panel"></div>
    </section>`;
  ctx.onCleanup(observe(() => managedStore(storeId), current => {
    if (current.role !== shop.role) location.reload();
  }, () => {
    if (ctx.isCurrent()) {
      document.querySelectorAll('dialog[open]').forEach(d => d.close());
      ctx.root.innerHTML = '<section class="page empty"><h1>Não foi possível validar o acesso à loja.</h1><a href="#/conta">Voltar à conta</a></section>';
    }
  }));
  const panel = ctx.root.querySelector('#panel');
  ({
    resumo: tabResumo, produtos: tabProdutos, combos: tabCombos,
    cupons: tabCupons, pedidos: tabPedidos, perguntas: tabPerguntas, perfil: tabPerfil,
  })[tab](panel, ctx);
}

function watchOrders(ctx, cb) {
  const id = sid();
  let previous;
  ctx.onCleanup(observe(() => loadOrders(id), (items) => {
    if (!ctx.isCurrent()) return;
    if (previous && items.some(o => !previous.has(o.id))) toast('Novo pedido recebido.');
    previous = new Set(items.map(o => o.id));
    cb(items);
  }, () => { cb([]); toast('Falha ao carregar pedidos.', 'error'); }));
}

function watch(ctx, name, cb) {
  const id = sid();
  ctx.onCleanup(observe(() => managedList(name, id), items => {
    if (ctx.isCurrent()) cb(items);
  }, () => { cb([]); toast('Falha ao carregar dados.', 'error'); }));
}

async function remove(kind, item) {
  if (!confirm(`Excluir "${item.name ?? item.code}"? Esta ação não pode ser desfeita.`)) return;
  try {
    const key = kind === 'coupon' ? { code: item.code } : { id: item.id };
    await command('remove_' + kind, { storeId: sid(), ...key, version: item.version });
    toast('Item excluído.');
  } catch (e) { toast(friendly(e), 'error'); }
}

/* ---------- Resumo ---------- */

const compact = (cents) => {
  const r = cents / 100;
  return r >= 1000 ? `${(r / 1000).toFixed(1).replace('.', ',')} mil` : String(Math.round(r));
};

const barPath = (x, y, w, h) => {
  const r = Math.min(6, h, w / 2);
  return `M${x} ${y + h}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h}Z`;
};

function barChart(items, label) {
  const W = 360, H = 210, padT = 26, padB = 30, padX = 6;
  const max = Math.max(...items.map((i) => i.value), 1);
  const slot = (W - padX * 2) / items.length;
  const bw = Math.round(Math.min(30, slot * 0.58));
  const ih = H - padT - padB;
  const grid = [0, 0.5, 1].map((t) => {
    const y = Math.round(padT + ih * (1 - t));
    return `<line class="chart-grid" x1="${padX}" x2="${W - padX}" y1="${y}" y2="${y}"/>`;
  }).join('');
  const bars = items.map((it, i) => {
    const h = it.value ? Math.max(4, Math.round((ih * it.value) / max)) : 3;
    const x = Math.round(padX + i * slot + (slot - bw) / 2);
    const y = padT + ih - h;
    const cx = x + bw / 2;
    return `<g><title>${esc(it.label)}: ${esc(brl(it.value))}</title>`
      + `<path class="chart-bar${it.value ? '' : ' is-empty'}" d="${barPath(x, y, bw, h)}"/>`
      + (it.value ? `<text class="chart-value" x="${cx}" y="${y - 6}" text-anchor="middle">${compact(it.value)}</text>` : '')
      + `<text class="chart-label" x="${cx}" y="${H - 9}" text-anchor="middle">${esc(it.label)}</text></g>`;
  }).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${grid}${bars}</svg>`;
}

function statusChart(counts) {
  const rows = STATUS_ALL.map((s) => ({ s, n: counts[s] ?? 0 }));
  const max = Math.max(...rows.map((r) => r.n), 1);
  const W = 330, rowH = 36, labelW = 100, barMax = W - labelW - 36;
  const body = rows.map((r, i) => {
    const y = i * rowH;
    const w = r.n ? Math.max(8, Math.round((barMax * r.n) / max)) : 4;
    return `<g><title>${esc(STATUS_LABEL[r.s])}: ${r.n}</title>`
      + `<text class="chart-label" x="0" y="${y + 21}">${esc(STATUS_LABEL[r.s])}</text>`
      + `<rect class="chart-bar${r.n ? '' : ' is-empty'}" x="${labelW}" y="${y + 8}" width="${w}" height="18" rx="6"/>`
      + `<text class="chart-value" x="${labelW + w + 8}" y="${y + 21}">${r.n}</text></g>`;
  }).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${rows.length * rowH}" role="img" aria-label="Pedidos por status">${body}</svg>`;
}

function tabResumo(panel, ctx) {
  const s = session.store;
  const logo = safeImg(s.logo);
  panel.innerHTML = `
    <div class="exec-head">
      ${logo ? `<img class="store-logo" src="${esc(logo)}" alt="" referrerpolicy="no-referrer">` : `<span class="monogram" aria-hidden="true">${esc(s.name.charAt(0).toUpperCase())}</span>`}
      <div class="exec-title"><h1>${esc(s.name)}</h1><p class="muted">Vendas e pedidos da sua loja, atualizados automaticamente.</p></div>
      ${s.role === 'owner' ? '<a class="btn btn-secondary btn-small" href="#admin/perfil">Editar perfil</a>' : ''}
    </div>
    ${s.role === 'owner' && (!s.address || !s.phone) ? '<p class="flag">Complete o perfil da loja (endereço e telefone) para os clientes entrarem em contato. <a href="#admin/perfil">Completar agora</a></p>' : ''}
    <div id="stats" class="stats"></div>
    <div class="charts">
      <section class="panel chart-card"><h2>Vendas nos últimos 7 dias (R$)</h2><p id="week-total" class="muted small"></p><div id="chart-days"></div></section>
      <section class="panel chart-card"><h2>Pedidos por status</h2><div id="chart-status"></div></section>
    </div>
    <h2 class="section-title">Últimos pedidos</h2><div id="recent"></div>`;
  watchOrders(ctx, (orders) => {
    const valid = orders.filter((o) => o.status !== 'cancelado');
    const revenue = valid.reduce((s, o) => s + o.total, 0);
    const today = new Date().toDateString();
    const todayCount = orders.filter((o) => new Date(o.createdAt).toDateString() === today).length;
    const pending = orders.filter((o) => o.status === 'pendente').length;
    const stat = (ico, label, value) =>
      `<div class="stat"><span class="stat-icon">${icon(ico)}</span><div><span class="stat-label">${label}</span><strong>${value}</strong></div></div>`;
    panel.querySelector('#stats').innerHTML =
      stat('trending', 'Vendas', brl(revenue)) + stat('orders', 'Pedidos', orders.length) + stat('clock', 'Pendentes', pending) +
      stat('calendar', 'Pedidos hoje', todayCount) + stat('coins', 'Ticket médio', brl(valid.length ? Math.round(revenue / valid.length) : 0));

    const days = Array.from({ length: 7 }, (_, k) => {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - (6 - k));
      return d;
    });
    const perDay = days.map((d) => ({
      label: d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', ''),
      value: valid.filter((o) => new Date(o.createdAt).toDateString() === d.toDateString()).reduce((s, o) => s + o.total, 0),
    }));
    const weekTotal = perDay.reduce((s, x) => s + x.value, 0);
    panel.querySelector('#week-total').textContent = weekTotal ? `Total no período: ${brl(weekTotal)}` : '';
    panel.querySelector('#chart-days').innerHTML = weekTotal
      ? barChart(perDay, 'Vendas por dia nos últimos 7 dias')
      : '<p class="chart-empty">Nenhuma venda nos últimos 7 dias.</p>';
    const counts = {};
    orders.forEach((o) => { counts[o.status] = (counts[o.status] ?? 0) + 1; });
    panel.querySelector('#chart-status').innerHTML = orders.length ? statusChart(counts) : '<p class="chart-empty">Nenhum pedido ainda.</p>';

    panel.querySelector('#recent').innerHTML = orders.length
      ? `<div class="table-wrap"><table><thead><tr><th>Pedido</th><th>Cliente</th><th>Total</th><th>Status</th><th>Data</th></tr></thead><tbody>${orders.slice(0, 5).map((o) =>
        `<tr><td>#${esc(o.id.slice(0, 8).toUpperCase())}</td><td>${esc(o.customer?.name)}</td><td class="num">${brl(o.total)}</td><td>${statusBadge(o.status)}</td><td>${esc(fmtDate(o.createdAt))}</td></tr>`).join('')}</tbody></table></div>`
      : '<p class="muted">Nenhum pedido ainda.</p>';
  });
}

/* ---------- Produtos ---------- */

function tabProdutos(panel, ctx) {
  panel.innerHTML = '<div class="page-head row"><h1>Produtos</h1><button class="btn btn-primary" type="button" id="new">Novo produto</button></div><div id="table" class="table-wrap"><p class="loading">Carregando...</p></div>';
  let items = [];
  const draw = () => {
    panel.querySelector('#table').innerHTML = items.length
      ? `<table><thead><tr><th></th><th>Produto</th><th>Categoria</th><th>Preço</th><th>Estoque</th><th>Status</th><th></th></tr></thead><tbody>${items.map((p) => `
        <tr>
          <td>${thumb(safeImg(p.thumb || p.images?.[0]))}</td>
          <td><strong>${esc(p.name)}</strong></td>
          <td>${esc(p.category)}</td>
          <td class="num">${brl(effPrice(p))}${effPrice(p) < p.price ? ` <s class="muted">${brl(p.price)}</s>` : ''}</td>
          <td>${p.stock ?? 0}</td>
          <td>${p.active === false ? 'Oculto' : 'Visível'}</td>
          <td><div class="row-actions"><button class="btn btn-secondary btn-small" data-edit="${esc(p.id)}" type="button">Editar</button><button class="btn btn-secondary btn-small" data-del="${esc(p.id)}" type="button">Excluir</button></div></td>
        </tr>`).join('')}</tbody></table>`
      : '<p class="empty muted">Nenhum produto cadastrado.</p>';
  };
  watch(ctx, 'products', (v) => { items = v.sort(byName); draw(); });
  panel.addEventListener('click', (e) => {
    if (e.target.closest('#new')) return productForm(null, items);
    const ed = e.target.closest('[data-edit]');
    if (ed) {
      const item = items.find(p => p.id === ed.dataset.edit);
      ed.disabled = true;
      productImages(sid(), item.id).then(data => {
        if (!ctx.isCurrent()) return;
        if (!data) throw new UserError('Produto indisponível.');
        productForm({ ...item, images: data.images }, items);
      }).catch(error => toast(friendly(error), 'error')).finally(() => { ed.disabled = false; });
      return;
    }
    const del = e.target.closest('[data-del]');
    if (del) { const p = items.find((x) => x.id === del.dataset.del); remove('product', p); }
    return undefined;
  });
}

function productForm(item, all) {
  const p = item ?? { name: '', description: '', price: 0, promoPrice: 0, category: '', stock: 0, images: [], active: true };
  const cats = [...new Set(all.map((x) => x.category).filter(Boolean))];
  const imgs = (p.images ?? []).map(safeImg).filter(Boolean);
  let busy = 0;

  const d = openModal(item ? 'Editar produto' : 'Novo produto', `
    <form id="pf">
      ${errorBox}
      ${field('name', 'Nome', `required maxlength="120" value="${esc(p.name)}"`)}
      <label class="field" for="f-description"><span>Descrição detalhada</span><textarea id="f-description" name="description" rows="4" maxlength="2000" required>${esc(p.description)}</textarea></label>
      <div class="row2">
        ${field('price', 'Preço regular', `inputmode="numeric" autocomplete="off" placeholder="R$ 0,00" data-money required value="${p.price ? esc(brl(p.price)) : ''}"`)}
        ${field('promoPrice', 'Preço promocional (opcional)', `inputmode="numeric" autocomplete="off" placeholder="R$ 0,00" data-money value="${p.promoPrice ? esc(brl(p.promoPrice)) : ''}"`)}
      </div>
      <div class="row2">
        ${field('category', 'Categoria', `required maxlength="60" list="cats" value="${esc(p.category)}"`)}
        ${field('stock', 'Estoque (unidades)', `type="number" step="1" min="0" max="1000000" required value="${p.stock ?? 0}"`)}
      </div>
      <datalist id="cats">${cats.map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
      <fieldset class="field">
        <legend>Imagens do produto (até ${IMG_LIMITS.max})</legend>
        <input id="f-files" type="file" accept="image/jpeg,image/png,image/webp" multiple aria-describedby="up-help">
        <p id="up-help" class="muted small">JPG, PNG ou WebP. Cada imagem é reduzida automaticamente antes de salvar. A primeira é a imagem principal.</p>
        <p id="up-status" class="upload-status small" role="status"></p>
        <ul id="img-list" class="img-list"></ul>
      </fieldset>
      <label class="check"><input type="checkbox" name="active" ${p.active !== false ? 'checked' : ''}> Visível na vitrine</label>
      <div class="actions"><button type="button" class="btn btn-secondary" data-close>Cancelar</button><button class="btn btn-primary" type="submit">Salvar</button></div>
    </form>`);

  const form = d.querySelector('#pf');
  const picker = d.querySelector('#f-files');
  const status = d.querySelector('#up-status');
  const list = d.querySelector('#img-list');
  const save = form.querySelector('[type=submit]');
  bindMoney(d);

  const renderImgs = () => {
    list.innerHTML = imgs.map((src, i) => `
      <li class="img-item${i === 0 ? ' is-main' : ''}">
        <img src="${esc(src)}" alt="Imagem ${i + 1} do produto">
        <div class="img-meta">
          <strong class="small">${i === 0 ? 'Principal' : `Imagem ${i + 1}`}</strong>
          ${i > 0 ? `<button type="button" class="linkbtn" data-main="${i}">Tornar principal</button>` : ''}
          <button type="button" class="linkbtn" data-rm="${i}">Remover</button>
        </div>
      </li>`).join('');
    picker.disabled = imgs.length >= IMG_LIMITS.max;
  };
  renderImgs();

  list.addEventListener('click', (e) => {
    const rm = e.target.closest('[data-rm]');
    if (rm) imgs.splice(Number(rm.dataset.rm), 1);
    const main = e.target.closest('[data-main]');
    if (main) imgs.unshift(...imgs.splice(Number(main.dataset.main), 1));
    if (rm || main) { status.textContent = ''; renderImgs(); }
  });

  picker.addEventListener('change', async () => {
    const chosen = [...picker.files];
    picker.value = '';
    if (!chosen.length) return;
    const room = IMG_LIMITS.max - imgs.length;
    const batch = chosen.slice(0, room);
    const notes = [];
    if (chosen.length > room) notes.push(`Limite de ${IMG_LIMITS.max} imagens: ${chosen.length - room} arquivo(s) ignorado(s).`);
    busy += 1;
    save.disabled = true;
    for (const [i, file] of batch.entries()) {
      status.textContent = `Processando imagem ${i + 1} de ${batch.length}...`;
      try {
        imgs.push(await imageFileToDataUrl(file));
        renderImgs();
      } catch (ex) {
        notes.push(friendly(ex));
      }
    }
    busy -= 1;
    if (!busy) save.disabled = false;
    status.textContent = notes.join(' ');
  });

  bindForm(form, async (fd) => {
    if (busy) throw new UserError('Aguarde o processamento das imagens.');
    const name = String(fd.get('name')).trim();
    const price = parseMoney(fd.get('price')) ?? 0;
    const promoPrice = parseMoney(fd.get('promoPrice')) ?? 0;
    const stock = Number(fd.get('stock'));
    if (name.length < 2) throw new UserError('Informe o nome do produto.');
    if (!(price > 0)) throw new UserError('Informe um preço regular maior que zero.');
    if (promoPrice && promoPrice >= price) throw new UserError('O preço promocional deve ser menor que o regular.');
    if (!Number.isInteger(stock) || stock < 0) throw new UserError('O estoque deve ser um número inteiro, zero ou maior.');

    const thumb = imgs[0]?.startsWith('data:') ? await makeThumb(imgs[0]) : '';
    const size = imgs.reduce((s, u) => s + u.length, 0) + thumb.length;
    if (size > IMG_LIMITS.docChars) throw new UserError('As imagens somadas passam do limite de um produto. Remova alguma.');

    const data = {
      name, description: String(fd.get('description')).trim(), price, promoPrice,
      category: String(fd.get('category')).trim(), stock, images: [...imgs], thumb,
      active: fd.has('active'),
    };
    await command('product', { storeId: sid(), id: item?.id, version: item?.version, ...data });
    toast('Produto salvo.');
    d.close();
  });
}

/* ---------- Super Combos ---------- */

function tabCombos(panel, ctx) {
  panel.innerHTML = '<div class="page-head row"><h1>Super Combos</h1><button class="btn btn-primary" type="button" id="new">Novo combo</button></div><div id="table" class="table-wrap"><p class="loading">Carregando...</p></div>';
  let combos = [];
  let products = [];
  const draw = () => {
    const byId = new Map(products.map((p) => [p.id, p]));
    panel.querySelector('#table').innerHTML = combos.length
      ? `<table><thead><tr><th></th><th>Combo</th><th>Itens</th><th>Preço</th><th>Economia</th><th>Status</th><th></th></tr></thead><tbody>${combos.map((c) => {
        const parts = (c.productIds ?? []).map((id) => byId.get(id)).filter(Boolean);
        const sum = parts.reduce((s, p) => s + effPrice(p), 0);
        const missing = parts.length !== (c.productIds ?? []).length;
        return `<tr>
          <td>${thumb(safeImg(c.image))}</td>
          <td><strong>${esc(c.name)}</strong>${missing ? '<br><span class="flag small">Contém produto removido</span>' : ''}</td>
          <td>${parts.length}</td>
          <td class="num">${brl(c.price)}</td>
          <td class="num">${sum > c.price ? brl(sum - c.price) : '-'}</td>
          <td>${c.active === false ? 'Oculto' : 'Visível'}</td>
          <td><div class="row-actions"><button class="btn btn-secondary btn-small" data-edit="${esc(c.id)}" type="button">Editar</button><button class="btn btn-secondary btn-small" data-del="${esc(c.id)}" type="button">Excluir</button></div></td>
        </tr>`;
      }).join('')}</tbody></table>`
      : '<p class="empty muted">Nenhum combo criado.</p>';
  };
  watch(ctx, 'combos', (v) => { combos = v.sort(byName); draw(); });
  watch(ctx, 'products', (v) => { products = v.sort(byName); draw(); });
  panel.addEventListener('click', (e) => {
    if (e.target.closest('#new')) return comboForm(null, products);
    const ed = e.target.closest('[data-edit]');
    if (ed) return comboForm(combos.find((c) => c.id === ed.dataset.edit), products);
    const del = e.target.closest('[data-del]');
    if (del) { const c = combos.find((x) => x.id === del.dataset.del); remove('combo', c); }
    return undefined;
  });
}

function comboForm(item, products) {
  const c = item ?? { name: '', description: '', image: '', price: 0, productIds: [], active: true };
  if (!products.length) { toast('Cadastre produtos antes de criar um combo.', 'error'); return; }
  const d = openModal(item ? 'Editar combo' : 'Novo Super Combo', `
    <form id="cf">
      ${errorBox}
      ${field('name', 'Nome do combo', `required maxlength="120" value="${esc(c.name)}"`)}
      <label class="field" for="f-description"><span>Descrição</span><textarea id="f-description" name="description" rows="3" maxlength="1000" required>${esc(c.description)}</textarea></label>
      ${field('image', 'Imagem (URL https)', `type="url" maxlength="2048" value="${esc(c.image)}"`)}
      <fieldset class="field"><legend><strong>Produtos do combo (mínimo 2)</strong></legend>
        ${products.map((p) => `<label class="check"><input type="checkbox" name="productIds" value="${esc(p.id)}" ${c.productIds.includes(p.id) ? 'checked' : ''}> ${esc(p.name)} <span class="muted">${brl(effPrice(p))}</span></label>`).join('')}
      </fieldset>
      ${field('price', 'Preço do combo', `inputmode="numeric" autocomplete="off" placeholder="R$ 0,00" data-money required value="${c.price ? esc(brl(c.price)) : ''}"`)}
      <label class="check"><input type="checkbox" name="active" ${c.active !== false ? 'checked' : ''}> Visível na vitrine</label>
      <div class="actions"><button type="button" class="btn btn-secondary" data-close>Cancelar</button><button class="btn btn-primary" type="submit">Salvar</button></div>
    </form>`);

  bindMoney(d);
  bindForm(d.querySelector('#cf'), async (fd) => {
    const ids = fd.getAll('productIds').map(String);
    const price = parseMoney(fd.get('price')) ?? 0;
    const image = String(fd.get('image')).trim();
    const name = String(fd.get('name')).trim();
    if (name.length < 2) throw new UserError('Informe o nome do combo.');
    if (ids.length < 2 || ids.length > 20) throw new UserError('Selecione de 2 a 20 produtos.');
    if (!(price > 0)) throw new UserError('Informe um preço válido.');
    if (image && !safeImg(image)) throw new UserError('Use uma URL https válida na imagem.');
    const data = {
      name, description: String(fd.get('description')).trim(), image: image ? safeImg(image) : '',
      price, productIds: ids, active: fd.has('active'),
    };
    await command('combo', { storeId: sid(), id: item?.id, version: item?.version, ...data });
    toast('Combo salvo.');
    d.close();
  });
}

/* ---------- Cupons ---------- */

function tabCupons(panel, ctx) {
  panel.innerHTML = '<div class="page-head row"><h1>Cupons de desconto</h1><button class="btn btn-primary" type="button" id="new">Novo cupom</button></div><div id="table" class="table-wrap"><p class="loading">Carregando...</p></div>';
  let items = [];
  const draw = () => {
    panel.querySelector('#table').innerHTML = items.length
      ? `<table><thead><tr><th>Código</th><th>Desconto</th><th>Limite por cliente</th><th>Pedido mínimo</th><th>Validade</th><th>Status</th><th></th></tr></thead><tbody>${items.map((c) => `
        <tr>
          <td><strong>${esc(c.id)}</strong></td>
          <td>${c.type === 'percent' ? `${c.value}%` : brl(c.value)}</td>
          <td>${c.maxPerCustomer}x</td>
          <td>${c.minOrder ? brl(c.minOrder) : '-'}</td>
          <td>${c.expiresAt ? new Date(c.expiresAt).toLocaleDateString('pt-BR') : 'Sem validade'}</td>
          <td>${c.active ? 'Ativo' : 'Inativo'}</td>
          <td><div class="row-actions"><button class="btn btn-secondary btn-small" data-edit="${esc(c.id)}" type="button">Editar</button><button class="btn btn-secondary btn-small" data-del="${esc(c.id)}" type="button">Excluir</button></div></td>
        </tr>`).join('')}</tbody></table>`
      : '<p class="empty muted">Nenhum cupom criado. Crie um cupom de boas-vindas para começar.</p>';
  };
  watch(ctx, 'coupons', (v) => { items = v.sort((a, b) => a.id.localeCompare(b.id)); draw(); });
  panel.addEventListener('click', (e) => {
    if (e.target.closest('#new')) return couponForm(null);
    const ed = e.target.closest('[data-edit]');
    if (ed) return couponForm(items.find((c) => c.id === ed.dataset.edit));
    const del = e.target.closest('[data-del]');
    if (del) remove('coupon', items.find(c => c.id === del.dataset.del));
    return undefined;
  });
}

function couponForm(item) {
  const c = item ?? { type: 'percent', value: 10, maxPerCustomer: 1, minOrder: 0, active: true };
  const expires = c.expiresAt ? new Date(c.expiresAt).toLocaleDateString('sv-SE') : '';
  const d = openModal(item ? `Editar cupom ${item.id}` : 'Novo cupom', `
    <form id="cp">
      ${errorBox}
      ${item ? '' : field('code', 'Código (letras e números, ex: BOASVINDAS10)', 'required maxlength="20" autocapitalize="characters" autocomplete="off"')}
      <div class="row2">
        <label class="field" for="f-type"><span>Tipo de desconto</span>
          <select id="f-type" name="type"><option value="percent" ${c.type === 'percent' ? 'selected' : ''}>Percentual (%)</option><option value="fixed" ${c.type === 'fixed' ? 'selected' : ''}>Valor fixo (R$)</option></select>
        </label>
        ${field('value', c.type === 'percent' ? 'Percentual (1 a 100)' : 'Valor (R$)', `type="number" step="0.01" min="0.01" required value="${c.type === 'percent' ? c.value : fromCents(c.value)}"`)}
      </div>
      <div class="row2">
        ${field('maxPerCustomer', 'Usos por cliente', `type="number" step="1" min="1" max="1000" required value="${c.maxPerCustomer}"`)}
        ${field('minOrder', 'Pedido mínimo (R$, opcional)', `type="number" step="0.01" min="0" value="${c.minOrder ? fromCents(c.minOrder) : ''}"`)}
      </div>
      ${field('expiresAt', 'Válido até (opcional)', `type="date" value="${expires}"`)}
      <label class="check"><input type="checkbox" name="active" ${c.active ? 'checked' : ''}> Cupom ativo</label>
      <div class="actions"><button type="button" class="btn btn-secondary" data-close>Cancelar</button><button class="btn btn-primary" type="submit">Salvar</button></div>
    </form>`);

  const valueLabel = d.querySelector('label[for=f-value] span');
  d.querySelector('#f-type').addEventListener('change', (e) => {
    valueLabel.textContent = e.target.value === 'percent' ? 'Percentual (1 a 100)' : 'Valor (R$)';
  });

  bindForm(d.querySelector('#cp'), async (fd) => {
    const code = item ? item.id : String(fd.get('code')).trim().toUpperCase();
    if (!/^[A-Z0-9]{3,20}$/.test(code)) throw new UserError('O código deve ter de 3 a 20 letras ou números, sem espaços.');
    const type = String(fd.get('type'));
    const raw = Number(fd.get('value'));
    let value;
    if (type === 'percent') {
      if (!Number.isInteger(raw) || raw < 1 || raw > 100) throw new UserError('O percentual deve ser um inteiro de 1 a 100.');
      value = raw;
    } else {
      value = toCents(raw);
      if (!(value > 0)) throw new UserError('Informe um valor de desconto válido.');
    }
    const maxPerCustomer = Number(fd.get('maxPerCustomer'));
    if (!Number.isInteger(maxPerCustomer) || maxPerCustomer < 1) throw new UserError('O limite por cliente deve ser 1 ou mais.');
    const minRaw = String(fd.get('minOrder')).trim();
    const dateRaw = String(fd.get('expiresAt'));
    const data = {
      code, type, value, maxPerCustomer, minOrder: minRaw ? toCents(minRaw) : 0,
      expiresAt: dateRaw ? new Date(`${dateRaw}T23:59:59`).toISOString() : null,
      active: fd.has('active'),
    };
    if (data.minOrder < 0 || data.minOrder > 999999999 || maxPerCustomer > 1000) throw new UserError('Verifique os limites do cupom.');
    await command('coupon', { storeId: sid(), version: item?.version, ...data });
    toast('Cupom salvo.');
    d.close();
  });
}

/* ---------- Pedidos ---------- */

const transitions = {
  pendente: ['confirmado', 'cancelado'], confirmado: ['separando', 'cancelado'],
  separando: ['enviado', 'cancelado'], enviado: ['entregue'], entregue: [], cancelado: [],
};

function tabPedidos(panel, ctx) {
  panel.innerHTML = '<h1>Pedidos</h1><div id="chips" class="chips" role="group" aria-label="Filtrar por status"></div><div id="orders"><p class="loading">Carregando pedidos...</p></div>';
  let orders = [];
  let filter = 'todos';

  const draw = () => {
    const open = new Set([...panel.querySelectorAll('details[open]')].map((x) => x.dataset.id));
    const filters = ['todos', ...STATUS_ALL];
    panel.querySelector('#chips').innerHTML = filters.map((s) =>
      `<button class="chip" type="button" data-filter="${s}" aria-pressed="${s === filter}">${s === 'todos' ? 'Todos' : STATUS_LABEL[s]}</button>`).join('');
    const shown = orders.filter((o) => filter === 'todos' || o.status === filter);
    panel.querySelector('#orders').innerHTML = shown.length ? shown.map((o) => `
      <details class="order" data-id="${esc(o.id)}" ${open.has(o.id) ? 'open' : ''}>
        <summary><strong>#${esc(o.id.slice(0, 8).toUpperCase())}</strong><span>${esc(o.customer?.name)}</span><span>${brl(o.total)}</span>${statusBadge(o.status)}<span class="muted small">${esc(fmtDate(o.createdAt))}</span><span class="disclosure-icon" aria-hidden="true"></span></summary>
        <div class="order-body">
          <p><strong>Contato:</strong> ${esc(o.customer?.phone)}<br><strong>Entrega:</strong> ${esc(o.customer?.address)}${o.customer?.cep ? `, CEP ${esc(o.customer.cep)}` : ''}</p>
          ${o.shippingEstimate ? `<p><strong>Estimativa mostrada ao cliente:</strong> ${brl(o.shippingEstimate.cents)}, ${o.shippingEstimate.minDays} a ${o.shippingEstimate.maxDays} dias</p>` : ''}
          ${o.note ? `<p><strong>Observação:</strong> ${esc(o.note)}</p>` : ''}
          <ul class="items-list">${o.items.map((i) => `<li><span>${i.qty} x ${esc(i.name)}${i.kind === 'combo' ? ' (combo)' : ''}</span><span>${brl(i.unitPrice * i.qty)}</span></li>`).join('')}</ul>
          <div class="summary">
            <div><span>Subtotal</span><span>${brl(o.subtotal)}</span></div>
            ${o.discount ? `<div><span>Desconto${o.couponCode ? ` (${esc(o.couponCode)})` : ''}</span><span>-${brl(o.discount)}</span></div>` : ''}
            <div class="total"><span>Total</span><span>${brl(o.total)}</span></div>
          </div>
          <label class="field" for="st-${esc(o.id)}"><span>Andamento</span>
            <select id="st-${esc(o.id)}" data-status="${esc(o.id)}" ${transitions[o.status].length ? "" : "disabled"}>${[o.status, ...transitions[o.status]].map((s) => `<option value="${s}" ${s === o.status ? 'selected' : ''}>${STATUS_LABEL[s]}</option>`).join('')}</select>
          </label>
        </div>
      </details>`).join('') : '<p class="muted">Nenhum pedido neste filtro.</p>';
  };

  watchOrders(ctx, (v) => { orders = v; draw(); });
  panel.addEventListener('click', (e) => {
    const f = e.target.closest('[data-filter]');
    if (f) { filter = f.dataset.filter; draw(); }
  });
  panel.addEventListener('change', async (e) => {
    const sel = e.target.closest('[data-status]');
    if (!sel) return;
    try {
      await command('advance', { storeId: sid(), id: sel.dataset.status, status: sel.value });
      toast('Status atualizado.');
    } catch (err) {
      toast(friendly(err), 'error');
      draw();
    }
  });
}
