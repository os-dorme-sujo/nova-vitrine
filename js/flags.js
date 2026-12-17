import { readFlags, observe } from './data.js';

export const FLAG_DEFS = [
  {
    key: 'combos', label: 'Super Combos', fallback: true,
    hint: 'Mostra a seção de combos na vitrine das lojas.',
  },
  {
    key: 'coupons', label: 'Cupons no carrinho', fallback: true,
    hint: 'Mostra o campo de cupom no carrinho e no checkout. O banco também verifica esta opção.',
  },
  {
    key: 'maintenance', label: 'Modo manutenção', fallback: false,
    hint: 'Suspende a criação de pedidos. Também é aplicado no Postgres, não só na interface.',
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
    unsub = observe(readFlags, (row) => {
      values = row ?? {};
      window.dispatchEvent(new Event('flags:changed'));
    });
  },
  stop() {
    unsub?.();
    unsub = null;
    values = {};
  },
};
