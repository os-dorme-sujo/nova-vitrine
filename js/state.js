import { auth, db } from './firebase.js';
import { onAuthStateChanged, doc, getDoc } from './sdk.js';

export const session = { user: null, profile: null, store: null, ready: false, busy: false };

const listeners = new Set();
export const onSession = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = () => listeners.forEach((fn) => fn());

export async function loadProfile(user) {
  session.user = user;
  if (!user) { session.profile = null; session.store = null; return; }
  const [p, s] = await Promise.all([getDoc(doc(db, 'users', user.uid)), getDoc(doc(db, 'stores', user.uid))]);
  session.profile = p.exists() ? { id: p.id, ...p.data() } : null;
  session.store = s.exists() ? { id: s.id, ...s.data() } : null;
}

export function startSession() {
  return new Promise((resolve) => {
    onAuthStateChanged(auth, async (user) => {
      if (session.busy) return; // cadastro em andamento: o fluxo atualiza a sessão ao terminar
      try { await loadProfile(user); } catch (e) { console.error('Falha ao carregar perfil', e); }
      if (!user) coupons.clear();
      session.ready = true;
      emit();
      resolve();
    });
  });
}

export async function refreshSession() {
  await loadProfile(auth.currentUser);
  emit();
}

// Carrinho local, agrupado por loja no momento do checkout.
export const lineKey = (l) => `${l.storeId}:${l.kind}:${l.id}`;
const cartKey = () => `nv:cart:${session.user?.uid ?? 'anon'}`;
const read = () => { try { return JSON.parse(localStorage.getItem(cartKey())) ?? []; } catch { return []; } };
const write = (lines) => {
  try { localStorage.setItem(cartKey(), JSON.stringify(lines)); } catch (e) { console.error(e); }
  window.dispatchEvent(new Event('cart:changed'));
};

export const cart = {
  lines: read,
  count: () => read().reduce((n, l) => n + l.qty, 0),
  add(line) {
    const lines = read();
    const ex = lines.find((l) => lineKey(l) === lineKey(line));
    if (ex) ex.qty = Math.min(ex.qty + line.qty, 99);
    else lines.push({ ...line });
    write(lines);
  },
  setQty(key, qty) {
    const lines = read();
    const l = lines.find((x) => lineKey(x) === key);
    if (!l) return;
    l.qty = Math.max(1, Math.min(99, qty));
    write(lines);
  },
  remove(key) { write(read().filter((l) => lineKey(l) !== key)); },
  clearStore(storeId) { coupons.delete(storeId); write(read().filter((l) => l.storeId !== storeId)); },
};

// Cupom aplicado por loja (memória da sessão).
export const coupons = new Map();

export function discountFor(coupon, subtotal) {
  if (!coupon) return 0;
  if (coupon.minOrder && subtotal < coupon.minOrder) return 0;
  const d = coupon.type === 'percent' ? Math.round((subtotal * coupon.value) / 100) : coupon.value;
  return Math.min(d, subtotal);
}
