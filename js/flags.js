import { db } from './firebase.js';
import { doc, onSnapshot } from './sdk.js';

// Fonte única das flags: o painel dev desenha os interruptores a partir desta lista
// e as regras do Firestore (app_config/flags) aceitam exatamente estas chaves.
export const FLAG_DEFS = [
  {
    key: 'combos', label: 'Super Combos', fallback: true,
    hint: 'Mostra a seção de combos na vitrine das lojas.',
  },
  {
    key: 'coupons', label: 'Cupons no carrinho', fallback: true,
    hint: 'Mostra o campo de cupom no carrinho e no checkout. Só interface: as regras continuam aceitando cupons válidos.',
  },
  {
    key: 'maintenance', label: 'Modo manutenção', fallback: false,
    hint: 'Suspende a criação de pedidos. Também é aplicado nas regras do Firestore, não só na interface.',
  },
];

let values = {};
let unsub = null;

export const flags = {
  get(key) {
    if (typeof values[key] === 'boolean') return values[key];
    return FLAG_DEFS.find((d) => d.key === key)?.fallback ?? false;
  },
  // Exige usuário autenticado: as regras só liberam a leitura para quem está logado.
  start() {
    if (unsub) return;
    unsub = onSnapshot(doc(db, 'app_config', 'flags'), (snap) => {
      values = snap.exists() ? snap.data() : {};
      window.dispatchEvent(new Event('flags:changed'));
    }, (e) => {
      console.error('Falha ao ler as feature flags', e);
      unsub = null;
    });
  },
  stop() {
    unsub?.();
    unsub = null;
    values = {};
  },
};