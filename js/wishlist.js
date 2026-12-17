import { session } from './state.js';
import { favorites, command, observe } from './data.js';
import { esc, icon, toast, friendly } from './util.js';
import { swapIcon } from './interactions.js';

const keys = new Set();
let items = [];
let unsub = null;
let loaded = false;
let bound = false;

export const wishKey = (storeId, id) => `${storeId}_${id}`;

export function favButton(storeId, id, withLabel = false) {
  const on = keys.has(wishKey(storeId, id));
  return `<button type="button" class="fav-btn${withLabel ? ' fav-btn-label' : ''}" data-fav="${esc(storeId)}:${esc(id)}" aria-pressed="${on}" aria-label="${on ? 'Remover dos favoritos' : 'Adicionar aos favoritos'}">${icon('heart')}${withLabel ? '<span>Favorito</span>' : ''}</button>`;
}

function syncButtons() {
  document.querySelectorAll('[data-fav]').forEach((b) => {
    const [storeId, id] = b.dataset.fav.split(':');
    const on = keys.has(wishKey(storeId, id));
    if (b.getAttribute('aria-pressed') === String(on)) return;
    b.setAttribute('aria-pressed', String(on));
    b.setAttribute('aria-label', on ? 'Remover dos favoritos' : 'Adicionar aos favoritos');
    swapIcon(b.querySelector('.icon'));
  });
}

async function toggle(storeId, id) {
  const uid = session.user?.id;
  if (!uid) return;
  const key = wishKey(storeId, id);
  try {
    await command(keys.has(key) ? 'unwish' : 'wish', { storeId, productId: id });
  } catch (e) {
    toast(friendly(e), 'error');
  }
}

export const wishlist = {
  has: (storeId, id) => keys.has(wishKey(storeId, id)),
  loaded: () => loaded,
  items: () => items.slice(),
  start() {
    if (unsub) return;
    const uid = session.user?.id;
    if (!uid) return;
    if (!bound) {
      bound = true;
      document.addEventListener('click', (e) => {
        const b = e.target.closest('[data-fav]');
        if (!b) return;
        e.preventDefault();
        const [storeId, id] = b.dataset.fav.split(':');
        toggle(storeId, id);
      });
    }
    unsub = observe(favorites, (rows) => {
      items = rows.map(r => ({ ...r, key: wishKey(r.storeId, r.productId) }));
      keys.clear();
      items.forEach((i) => keys.add(i.key));
      loaded = true;
      syncButtons();
      window.dispatchEvent(new Event('wishlist:changed'));
    }, (e) => {
      loaded = true;
      toast('Não foi possível carregar os favoritos.', 'error');
      window.dispatchEvent(new Event('wishlist:changed'));
    });
  },
  stop() {
    unsub?.();
    unsub = null;
    keys.clear();
    items = [];
    loaded = false;
    syncButtons();
    window.dispatchEvent(new Event('wishlist:changed'));
  },
};
