// Histórico de produtos visitados, só neste aparelho (sessionStorage por usuário).
import { session } from './state.js';

const MAX = 12;
const key = () => `nv:recent:${session.user?.id ?? 'anon'}`;

function read() {
  try {
    const v = JSON.parse(sessionStorage.getItem(key()));
    return Array.isArray(v) ? v.filter((r) => r && typeof r.storeId === 'string' && typeof r.id === 'string') : [];
  } catch {
    return [];
  }
}

export const recent = {
  list: read,
  add(storeId, id) {
    const list = read().filter((r) => !(r.storeId === storeId && r.id === id));
    list.unshift({ storeId, id, at: Date.now() });
    try { sessionStorage.setItem(key(), JSON.stringify(list.slice(0, MAX))); } catch { /* armazenamento indisponível */ }
  },
  clear() {
    try { sessionStorage.removeItem(key()); } catch { /* armazenamento indisponível */ }
  },
};
