import { esc, brl, effPrice, parseMoney, bindMoney } from './util.js';

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export const SORTS = [
  ['relevance', 'Relevância'], ['price-asc', 'Menor preço'], ['price-desc', 'Maior preço'], ['name', 'Nome (A-Z)'],
];

export const newFilters = (q = '') => ({ q, cat: 'Todas', sort: 'relevance', min: null, max: null, inStock: false });

function score(p, tokens) {
  if (!tokens.length) return 1;
  const name = norm(p.name);
  const cat = norm(p.category);
  const desc = norm(p.description);
  let total = 0;
  for (const t of tokens) {
    let s = 0;
    if (name.includes(t)) s += name.startsWith(t) || name.includes(` ${t}`) ? 5 : 3;
    if (cat.includes(t)) s += 2;
    if (desc.includes(t)) s += 1;
    if (!s) return 0;
    total += s;
  }
  return total;
}

export function applyFilters(items, f) {
  const tokens = norm(f.q).split(/\s+/).filter(Boolean);
  const out = [];
  for (const p of items) {
    const s = score(p, tokens);
    if (!s) continue;
    if (f.cat !== 'Todas' && p.category !== f.cat) continue;
    const price = effPrice(p);
    if (f.min != null && price < f.min) continue;
    if (f.max != null && price > f.max) continue;
    if (f.inStock && (p.stock ?? 0) <= 0) continue;
    out.push({ p, s });
  }
  const byName = (a, b) => a.p.name.localeCompare(b.p.name, 'pt-BR');
  const order = {
    'price-asc': (a, b) => effPrice(a.p) - effPrice(b.p) || byName(a, b),
    'price-desc': (a, b) => effPrice(b.p) - effPrice(a.p) || byName(a, b),
    name: byName,
  }[f.sort] ?? ((a, b) => b.s - a.s || byName(a, b));
  return out.sort(order).map((x) => x.p);
}

export const filtersHtml = (f) => `
  <section class="filters" aria-label="Filtros e ordenação">
    <details class="disclosure">
    <summary>Filtros e ordenação <span data-filter-count></span><span class="disclosure-icon" aria-hidden="true"></span></summary>
    <div class="filters-row">
      <label class="field"><span>Ordenar por</span>
        <select data-f="sort">${SORTS.map(([v, l]) => `<option value="${v}"${v === f.sort ? ' selected' : ''}>${l}</option>`).join('')}</select>
      </label>
      <label class="field"><span>Preço mínimo</span>
        <input data-f="min" data-money inputmode="numeric" autocomplete="off" placeholder="R$ 0,00" value="${f.min != null ? esc(brl(f.min)) : ''}">
      </label>
      <label class="field"><span>Preço máximo</span>
        <input data-f="max" data-money inputmode="numeric" autocomplete="off" placeholder="R$ 0,00" value="${f.max != null ? esc(brl(f.max)) : ''}">
      </label>
      <label class="check filters-check"><input type="checkbox" data-f="inStock"${f.inStock ? ' checked' : ''}> Somente com estoque</label>
      <button type="button" class="linkbtn" data-f-clear>Limpar filtros</button>
    </div>
    </details>
    <div class="chips" data-cats role="group" aria-label="Categorias"></div>
  </section>`;

export function drawCats(root, f, cats) {
  const count = [f.min != null, f.max != null, f.inStock, f.sort !== 'relevance'].filter(Boolean).length;
  root.querySelector('[data-filter-count]').textContent = count ? `(${count})` : '';
  const el = root.querySelector('[data-cats]');
  if (!el) return;
  if (f.cat !== 'Todas' && !cats.includes(f.cat)) f.cat = 'Todas';
  const categories = cats.length > 1 ? ['Todas', ...cats] : [];
  if (el.children.length === categories.length && categories.every((c, i) => el.children[i].dataset.cat === c)) {
    for (const chip of el.children) chip.setAttribute('aria-pressed', String(chip.dataset.cat === f.cat));
    return;
  }
  el.innerHTML = cats.length > 1
    ? ['Todas', ...cats].map((c) => `<button class="chip" type="button" data-cat="${esc(c)}" aria-pressed="${c === f.cat}">${esc(c)}</button>`).join('')
    : '';
}

export function bindFilters(root, f, onChange) {
  bindMoney(root);
  let timer;
  root.addEventListener('input', (e) => {
    const t = e.target.closest('[data-f="min"], [data-f="max"]');
    if (!t) return;
    f[t.dataset.f] = parseMoney(t.value);
    clearTimeout(timer);
    timer = setTimeout(onChange, 150);
  });
  root.addEventListener('change', (e) => {
    const t = e.target.closest('[data-f="sort"], [data-f="inStock"]');
    if (!t) return;
    if (t.dataset.f === 'sort') f.sort = t.value; else f.inStock = t.checked;
    onChange();
  });
  root.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-cat]');
    if (chip) { f.cat = chip.dataset.cat; onChange(); return; }
    if (!e.target.closest('[data-f-clear]')) return;
    Object.assign(f, { cat: 'Todas', sort: 'relevance', min: null, max: null, inStock: false });
    root.querySelector('[data-f="sort"]').value = 'relevance';
    root.querySelectorAll('[data-f="min"], [data-f="max"]').forEach((i) => { i.value = ''; });
    root.querySelector('[data-f="inStock"]').checked = false;
    onChange();
  });
}
