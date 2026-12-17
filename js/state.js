import { auth, checked, completeRedirect, signOut } from './supabase.js';
import { memberships, profile, command } from './data.js';
import { toast, UserError } from './util.js';

export const session = { user: null, profile: null, store: null, stores: [], ready: false, failed: false };
const listeners = new Set();
export const onSession = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = () => listeners.forEach((fn) => fn());
let generation = 0;
let expiry;

function clearSession() {
    clearTimeout(expiry);
    for (const key of Object.keys(sessionStorage)) {
        if (/^nv:(cart|recent|cep|checkout):/.test(key)) sessionStorage.removeItem(key);
    }
    coupons.clear();
    document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close());
    document.getElementById('toasts')?.replaceChildren();
    Object.assign(session, { user: null, profile: null, store: null, stores: [], failed: false });
}

export async function refreshSession(preferred = session.store?.id) {
    const current = ++generation;
    try {
        const { session: active } = await checked(auth.getSession());
        if (current !== generation) return;
        if (!active) {
            clearSession();
        } else {
            if (session.user && active.user.id !== session.user.id) {
                clearSession();
                emit();
            }
            const { user } = await checked(auth.getUser());
            if (user.id !== active.user.id || !user.email_confirmed_at) throw new Error('identity');
            const [own, stores, identity] = await Promise.all([profile(), memberships(), command('session')]);
            if (current !== generation) return;
            if (identity?.id !== user.id || (own && own.id !== user.id)) throw new Error('identity');
            const store = stores.find(s => s.id === preferred) ?? stores[0] ?? null;
            Object.assign(session, { user, profile: own, stores, store, failed: false });
            clearTimeout(expiry);
            expiry = setTimeout(() => refreshSession(), Math.max(1000, active.expires_at * 1000 - Date.now()));
        }
    } catch {
        if (current !== generation) return;
        clearSession();
        session.failed = true;
    }
    session.ready = true;
    emit();
}

export async function startSession() {
    let redirectFailed = false;
    try { await completeRedirect(); } catch { redirectFailed = true; }
    auth.onAuthStateChange((event, active) => {
        if (event === 'SIGNED_OUT') {
            generation++;
            clearSession();
            sessionStorage.removeItem('nv:next');
            sessionStorage.removeItem('nv:merchant');
            session.ready = true;
            emit();
        } else if (event === 'SIGNED_IN' && session.user?.id !== active?.user.id) {
            setTimeout(() => refreshSession(), 0);
        } else if (event === 'TOKEN_REFRESHED' && session.user?.id === active?.user.id) {
            clearTimeout(expiry);
            expiry = setTimeout(() => refreshSession(), Math.max(1000, active.expires_at * 1000 - Date.now()));
        }
    });
    document.addEventListener('visibilitychange', async () => {
        const current = generation;
        if (document.hidden || !session.user) return;
        try {
            const { id } = await command('session');
            if (current === generation && id !== session.user?.id) await refreshSession();
        } catch {
            if (current === generation) await refreshSession();
        }
    });
    await refreshSession();
    if (redirectFailed) toast('Link inválido ou expirado. Solicite outro no mesmo navegador.', 'error');
}

export async function logout() {
    generation++;
    clearSession();
    sessionStorage.removeItem('nv:next');
    emit();
    try {
        await signOut();
    } catch {
        for (const key of Object.keys(sessionStorage)) {
            if (/^sb-[a-z0-9]+-auth-token/.test(key)) sessionStorage.removeItem(key);
        }
        toast('Sessão encerrada nesta aba. Não foi possível confirmar a revogação remota.', 'error');
    }
}

// Carrinho local, agrupado por loja no momento do checkout.
export const lineKey = (l) => `${l.storeId}:${l.kind}:${l.id}`;
const cartKey = () => `nv:cart:${session.user?.id ?? 'anon'}`;
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
function validLine(line) {
    return line && uuid.test(line.id) && uuid.test(line.storeId) && ['product', 'combo'].includes(line.kind)
        && Number.isInteger(line.qty) && line.qty >= 1 && line.qty <= 99
        && Number.isInteger(line.price) && line.price > 0 && line.price <= 999999999
        && typeof line.name === 'string' && typeof line.storeName === 'string';
}
const read = () => {
    try {
        const data = JSON.parse(sessionStorage.getItem(cartKey()));
        return Array.isArray(data) ? data.filter(validLine) : [];
    } catch { return []; }
};
const write = (lines) => {
  try { sessionStorage.setItem(cartKey(), JSON.stringify(lines)); } catch { throw new UserError('Não foi possível salvar o carrinho.'); }
  window.dispatchEvent(new Event('cart:changed'));
};

export const cart = {
  lines: read,
  count: () => read().reduce((n, l) => n + l.qty, 0),
  add(line) {
    const lines = read();
    const ex = lines.find((l) => lineKey(l) === lineKey(line));
    if (ex) ex.qty = Math.min(ex.qty + line.qty, 99);
    else if (validLine(line)) lines.push({ ...line });
    else throw new UserError('Item inválido.');
    write(lines);
  },
  setQty(key, qty) {
    const lines = read();
    const l = lines.find((x) => lineKey(x) === key);
    if (!l || !Number.isInteger(qty)) return;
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
