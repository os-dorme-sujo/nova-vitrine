// Histórico de produtos visitados, só neste aparelho (localStorage por usuário).
import { auth } from './firebase.js';

const MAX = 12;
const key = () => `nv:recent:${auth.currentUser?.uid ?? 'anon'}`;

function read() {
  try {
    const v = JSON.parse(localStorage.getItem(key()));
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
    try { localStorage.setItem(key(), JSON.stringify(list.slice(0, MAX))); } catch (e) { console.error(e); }
  },
  clear() {
    try { localStorage.removeItem(key()); } catch (e) { console.error(e); }
  },
};