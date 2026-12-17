// Estimativa de prazo e frete por região do CEP. Não é cotação de transportadora: o valor final é combinado com a loja.
import { db } from './firebase.js';
import { doc, getDoc } from './sdk.js';
import { session } from './state.js';
import { esc, brl, digits, icon } from './util.js';

export const cleanCep = (v) => digits(v).slice(0, 8);
export const isCep = (v) => cleanCep(v).length === 8;
export const fmtCep = (v) => {
  const d = cleanCep(v);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
};

// Posição aproximada de cada macrorregião postal (1º dígito do CEP) numa grade simples.
const GRID = {
  0: [5, 7], 1: [5, 7], 2: [6, 6.5], 3: [5.5, 6], 4: [6.5, 4.5], 5: [8, 3], 6: [5, 1.5], 7: [4.5, 5], 8: [4.5, 8], 9: [4, 9.5],
};

export function estimateShipping(originCep, destCep) {
  if (!isCep(originCep) || !isCep(destCep)) return null;
  const o = cleanCep(originCep);
  const d = cleanCep(destCep);
  if (o.slice(0, 5) === d.slice(0, 5)) return { cents: 1090, minDays: 1, maxDays: 2 };
  if (o.slice(0, 3) === d.slice(0, 3)) return { cents: 1390, minDays: 2, maxDays: 3 };
  if (o[0] === d[0]) return { cents: 1790, minDays: 3, maxDays: 5 };
  const [x1, y1] = GRID[o[0]];
  const [x2, y2] = GRID[d[0]];
  const dist = Math.hypot(x1 - x2, y1 - y2);
  const minDays = Math.round(3 + dist * 0.9);
  return { cents: Math.round((1790 + dist * 320) / 10) * 10, minDays, maxDays: minDays + Math.ceil(2 + dist * 0.4) };
}

const fmtDay = (days) => {
  const d = new Date();
  d.setDate(d.getDate() + 1 + days); // 1 dia para a loja preparar o pedido
  return d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }).replace('.', '');
};

export const estimateHtml = (est) => `
  <p class="ship-line">${icon('truck')}<span>Chegada estimada entre <strong>${fmtDay(est.minDays)}</strong> e <strong>${fmtDay(est.maxDays)}</strong>, frete estimado em <strong>${brl(est.cents)}</strong></span></p>
  <p class="muted small">Estimativa por região. Frete e prazo finais são combinados com a loja.</p>`;

export function shippingNoteHtml(originCep, destCep) {
  if (!isCep(destCep)) return '<p class="muted small">Informe o CEP de entrega para estimar o prazo.</p>';
  if (!isCep(originCep)) return '<p class="muted small">Esta loja ainda não informou o CEP de origem. O prazo é combinado com ela.</p>';
  return estimateHtml(estimateShipping(originCep, destCep));
}

const storeCeps = new Map();
function storeCep(storeId) {
  if (!storeCeps.has(storeId)) {
    storeCeps.set(storeId, getDoc(doc(db, 'stores', storeId))
      .then((s) => (s.exists() ? cleanCep(s.data().cep) : ''))
      .catch(() => { storeCeps.delete(storeId); return ''; }));
  }
  return storeCeps.get(storeId);
}

export async function mountShipping(el, ctx, storeId) {
  if (!el) return;
  const origin = await storeCep(storeId);
  if (!ctx.isCurrent()) return;
  let saved = '';
  try { saved = cleanCep(sessionStorage.getItem('nv:cep') || session.profile?.cep); } catch { saved = cleanCep(session.profile?.cep); }
  const cepId = (ctx.preview ? 'preview-' : '') + 'ship-cep-' + esc(storeId);
  el.innerHTML = `
    <form class="ship-form" novalidate>
      <label class="field" for="${cepId}"><span>CEP de entrega</span>
        <input id="${cepId}" name="cep" inputmode="numeric" maxlength="9" autocomplete="postal-code" placeholder="00000-000" value="${esc(fmtCep(saved))}">
      </label>
      <button class="btn btn-secondary" type="submit">Calcular</button>
    </form>
    <div class="ship-result" aria-live="polite"></div>`;
  const form = el.querySelector('form');
  const out = el.querySelector('.ship-result');
  const run = () => {
    const cep = cleanCep(form.elements.cep.value);
    if (cep.length === 8) { try { sessionStorage.setItem('nv:cep', cep); } catch { /* sem armazenamento: vale só agora */ } }
    out.innerHTML = cep.length === 8 ? shippingNoteHtml(origin, cep) : '<p class="muted small">Informe um CEP com 8 dígitos.</p>';
  };
  form.addEventListener('submit', (e) => { e.preventDefault(); run(); });
  if (saved.length === 8) run();
}
