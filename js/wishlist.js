// Lista de desejos em users/{uid}/wishlist/{storeId_productId}. Um único listener de clique cuida de todos os botões [data-fav].
import { auth, db } from './firebase.js';
import { collection, doc, setDoc, deleteDoc, onSnapshot, serverTimestamp } from './sdk.js';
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
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const key = wishKey(storeId, id);
  const ref = doc(db, 'users', uid, 'wishlist', key);
  try {
    if (keys.has(key)) await deleteDoc(ref);
    else await setDoc(ref, { storeId, productId: id, createdAt: serverTimestamp() });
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
    const uid = auth.currentUser?.uid;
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
    unsub = onSnapshot(collection(db, 'users', uid, 'wishlist'), (snap) => {
      items = snap.docs.map((d) => ({ key: d.id, ...d.data() }))
        .sort((a, b) => (b.createdAt?.toMillis?.() ?? Infinity) - (a.createdAt?.toMillis?.() ?? Infinity));
      keys.clear();
      items.forEach((i) => keys.add(i.key));
      loaded = true;
      syncButtons();
      window.dispatchEvent(new Event('wishlist:changed'));
    }, (e) => {
      console.error('Falha ao carregar os favoritos', e);
      unsub = null;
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
