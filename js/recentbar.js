import { db } from './firebase.js';
import { doc, getDoc } from './sdk.js';
import { recent } from './recent.js';
import { esc, brl, safeImg, effPrice, markSvg } from './util.js';

const thumb = (url, alt) => (url
  ? `<img src="${esc(url)}" alt="${esc(alt)}" loading="lazy" decoding="async" referrerpolicy="no-referrer">`
  : `<div class="ph">${markSvg('mark')}</div>`);

// Os dados vêm do Firestore a cada abertura, então preço e disponibilidade nunca ficam velhos.
export async function mountRecent(el, ctx, exclude = '') {
  if (!el) return;
  const refs = recent.list().filter((r) => `${r.storeId}:${r.id}` !== exclude).slice(0, 10);
  if (!refs.length) { el.innerHTML = ''; return; }
  const docs = await Promise.all(refs.map((r) =>
    getDoc(doc(db, 'stores', r.storeId, 'products', r.id))
      .then((s) => (s.exists() && s.data().active !== false ? { storeId: r.storeId, id: s.id, ...s.data() } : null))
      .catch(() => null)));
  if (!ctx.isCurrent()) return;
  const items = docs.filter(Boolean);
  if (!items.length) { el.innerHTML = ''; return; }
  el.innerHTML = `
    <div class="recent-head"><h2>Vistos recentemente</h2><button type="button" class="linkbtn" data-clear-recent>Limpar histórico</button></div>
    <div class="hscroll">${items.map((p) => `
      <a class="recent-card" aria-haspopup="dialog" href="#/produto/${esc(p.storeId)}/${esc(p.id)}">
        <div class="recent-media">${thumb(safeImg(p.thumb || p.images?.[0]), p.name)}</div>
        <span class="recent-name">${esc(p.name)}</span>
        <span class="price small">${brl(effPrice(p))}</span>
      </a>`).join('')}</div>`;
  el.onclick = (e) => {
    if (!e.target.closest('[data-clear-recent]')) return;
    recent.clear();
    el.innerHTML = '';
  };
}
