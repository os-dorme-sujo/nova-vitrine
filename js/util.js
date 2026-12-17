export const $ = (sel, root = document) => root.querySelector(sel);

export const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const brl = (cents) => (Number(cents) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const toCents = (v) => Math.round(Number(v) * 100);
export const fromCents = (c) => (c / 100).toFixed(2);
export const digits = (v) => String(v ?? '').replace(/\D/g, '');

export function safeUrl(v) {
  try {
    const u = new URL(String(v).trim());
    return u.protocol === 'https:' && !u.username && !u.password && u.href.length <= 2048 ? u.href : '';
  } catch {
    return '';
  }
}

const DATA_IMG = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
export function safeImg(v) {
  const s = String(v ?? '').trim();
  return s.startsWith('data:') ? (DATA_IMG.test(s) ? s : '') : safeUrl(s);
}

const MAX_MONEY_DIGITS = 9;

export function parseMoney(v) {
  const d = digits(v).slice(0, MAX_MONEY_DIGITS);
  return d ? Number(d) : null;
}

export function bindMoney(root) {
  root.querySelectorAll('input[data-money]').forEach((input) => {
    const apply = () => {
      const cents = parseMoney(input.value);
      input.value = cents === null ? '' : brl(cents);
    };
    input.addEventListener('input', () => {
      apply();
      input.setSelectionRange?.(input.value.length, input.value.length);
    });
    apply();
  });
}

export const IMG_LIMITS = {
  max: 5, side: 900, chars: 100_000, thumbSide: 320, thumbChars: 24_000,
  fileBytes: 20 * 1024 * 1024, docChars: 900_000,
};

const readAsDataURL = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(new UserError(`Não foi possível ler "${file.name}".`));
  reader.readAsDataURL(file);
});

const loadImage = (src, name) => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => {
    if (img.naturalWidth * img.naturalHeight > 24000000) reject(new UserError('Imagem grande demais. Limite de 24 megapixels.'));
    else resolve(img);
  };
  img.onerror = () => reject(new UserError(`"${name}" não é uma imagem compatível. Use JPG, PNG ou WebP.`));
  img.src = src;
});

function encodeJpeg(img, maxSide, maxChars) {
  const w0 = img.naturalWidth;
  const h0 = img.naturalHeight;
  if (!w0 || !h0) throw new UserError('Imagem inválida.');
  for (let side = maxSide; side >= 240; side = Math.round(side * 0.8)) {
    const scale = Math.min(1, side / Math.max(w0, h0));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w0 * scale));
    canvas.height = Math.max(1, Math.round(h0 * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    for (let q = 0.82; q >= 0.42; q -= 0.08) {
      const out = canvas.toDataURL('image/jpeg', q);
      if (out.length <= maxChars) return out;
    }
  }
  throw new UserError('Não foi possível reduzir esta imagem ao tamanho permitido. Tente outra foto.');
}

export async function imageFileToDataUrl(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new UserError(`"${file.name}" não é um arquivo de imagem compatível.`);
  }
  if (file.size > IMG_LIMITS.fileBytes) throw new UserError(`"${file.name}" tem mais de 20 MB.`);
  const img = await loadImage(await readAsDataURL(file), file.name);
  return encodeJpeg(img, IMG_LIMITS.side, IMG_LIMITS.chars);
}

export async function makeThumb(dataUrl) {
  return encodeJpeg(await loadImage(dataUrl, 'imagem'), IMG_LIMITS.thumbSide, IMG_LIMITS.thumbChars);
}

export const fmtPhone = (v) => {
  const d = digits(v);
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return d;
};

// Endereço, telefone e horário da loja: usado na pré-visualização do painel e na vitrine pública.
export const storeInfoHtml = (s) => {
  const phone = digits(s.phone);
  const items = [
    s.address && ['pin', esc(s.address)],
    phone && ['phone', `<a href="tel:+55${phone}">${esc(fmtPhone(phone))}</a>`],
    s.hours && ['clock', esc(s.hours)],
  ].filter(Boolean);
  return items.length
    ? `<ul class="store-info">${items.map(([i, t]) => `<li>${icon(i)}<span>${t}</span></li>`).join('')}</ul>`
    : '';
};

// Logotipo: recorte quadrado central, 256 px, JPEG de até ~20 mil caracteres (cabe fácil no documento da loja).
export const LOGO_LIMITS = { side: 256, chars: 20_000 };
export async function imageFileToLogo(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new UserError(`"${file.name}" não é um arquivo de imagem compatível.`);
  }
  if (file.size > IMG_LIMITS.fileBytes) throw new UserError(`"${file.name}" tem mais de 20 MB.`);
  const img = await loadImage(await readAsDataURL(file), file.name);
  const w0 = img.naturalWidth;
  const h0 = img.naturalHeight;
  if (!w0 || !h0) throw new UserError('Imagem inválida.');
  const crop = Math.min(w0, h0);
  const sx = (w0 - crop) / 2;
  const sy = (h0 - crop) / 2;
  for (let side = LOGO_LIMITS.side; side >= 96; side = Math.round(side * 0.8)) {
    const canvas = document.createElement('canvas');
    canvas.width = side;
    canvas.height = side;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF'; // JPEG não tem transparência
    ctx.fillRect(0, 0, side, side);
    ctx.drawImage(img, sx, sy, crop, crop, 0, 0, side, side);
    for (let q = 0.85; q >= 0.45; q -= 0.08) {
      const out = canvas.toDataURL('image/jpeg', q);
      if (out.length <= LOGO_LIMITS.chars) return out;
    }
  }
  throw new UserError('Não foi possível reduzir esta imagem. Tente outra.');
}

export const effPrice = (p) => (p.promoPrice > 0 && p.promoPrice < p.price ? p.promoPrice : p.price);
export const discountPct = (p) => Math.round((1 - effPrice(p) / p.price) * 100);

export const fmtDate = (ts) =>
  ts ? new Date(ts).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '...';

export const STATUS_FLOW = ['pendente', 'confirmado', 'separando', 'enviado', 'entregue'];
export const STATUS_ALL = [...STATUS_FLOW, 'cancelado'];
export const STATUS_LABEL = {
  pendente: 'Pendente', confirmado: 'Confirmado', separando: 'Em separação',
  enviado: 'Enviado', entregue: 'Entregue', cancelado: 'Cancelado',
};

const ICONS = {
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"/>',
  star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
  truck: '<path d="M1 3h15v13H1z"/><path d="M16 8h4l3 3v5h-7z"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/>',
  chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  repeat: '<path d="M17 1l4 4-4 4"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><path d="M7 23l-4-4 4-4"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>',
  check: '<path d="M5 12l5 5 9-10"/>',
  store: '<path d="M4 9l1.5-5h13L20 9"/><path d="M4 9v11h16V9"/><path d="M4 9a2.67 2.67 0 0 0 5.33 0 2.67 2.67 0 0 0 5.34 0A2.67 2.67 0 0 0 20 9"/><path d="M10 20v-5h4v5"/>',
  bag: '<path d="M6 7h12l1 13H5L6 7z"/><path d="M9 7a3 3 0 0 1 6 0"/>',
  cart: '<path d="M3 4h2l2.2 10.2a2 2 0 0 0 2 1.6h7.9a2 2 0 0 0 1.9-1.4L21 8H6"/><circle cx="10" cy="20" r="1.2"/><circle cx="17" cy="20" r="1.2"/>',
  orders: '<path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  logout: '<path d="M9 21H5V3h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/>',
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  download: '<path d="M12 3v12"/><path d="M7 11l5 5 5-5"/><path d="M5 21h14"/>',
  trending: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  package: '<path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.2"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  coins: '<circle cx="12" cy="12" r="9"/><path d="M14.5 9.5c-.5-1-1.5-1.5-2.5-1.5-1.5 0-2.5.8-2.5 2s1 1.7 2.5 2 2.5.8 2.5 2-1 2-2.5 2c-1 0-2-.5-2.5-1.5M12 6.5V8m0 8v1.5"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/>',
  wallet: '<path d="M3 7a2 2 0 0 1 2-2h13v4"/><path d="M3 7v11a2 2 0 0 0 2 2h15V9H5a2 2 0 0 1-2-2z"/><circle cx="16.5" cy="14.5" r="1"/>',
  pin: '<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  shield: '<path d="M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
};

export const icon = (name, cls = 'icon') =>
  `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICONS[name] ?? ''}</svg>`;

export const markSvg = (cls = 'mark') =>
  `<svg class="${cls}" viewBox="258 252 508 520" aria-hidden="true" focusable="false"><path class="mark-a" d="M258 252 466 344V654L258 772Z"/><path class="mark-b" d="M766 252 558 344V654L766 772Z"/></svg>`;

export const notFoundHtml = `<section class="page empty"><h1>Não encontrado</h1><p>Esta página não existe ou foi removida.</p><a class="btn btn-primary" href="#/">Voltar para as lojas</a></section>`;
export const errorHtml = `<section class="page empty"><h1>Não foi possível carregar</h1><p>Verifique sua conexão e tente novamente.</p><a class="btn btn-primary" href="#/">Ir para o início</a></section>`;

export function isCPF(v) {
  const d = digits(v);
  if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false;
  const calc = (n) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i);
    const r = (s * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return calc(9) === Number(d[9]) && calc(10) === Number(d[10]);
}

export function isCNPJ(v) {
  const d = digits(v);
  if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
  const calc = (n) => {
    const w = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    let s = 0;
    for (let i = 0; i < n; i++) s += Number(d[i]) * w[i];
    const r = s % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return calc(12) === Number(d[12]) && calc(13) === Number(d[13]);
}

export class UserError extends Error {}

const messages = new Map(Object.entries({
    invalid_credentials: 'Confira seu e-mail e sua senha.',
    email_not_confirmed: 'Confirme seu e-mail antes de entrar.',
    weak_password: 'Escolha uma senha mais forte.',
    over_request_rate_limit: 'Muitas tentativas. Aguarde antes de tentar novamente.',
    over_email_send_rate_limit: 'Aguarde antes de solicitar outro e-mail.',
    denied: 'Você não tem permissão para esta ação.',
    limited: 'Limite de operações atingido. Tente mais tarde.',
    invalid: 'Revise os campos e os limites informados.',
    merchant: 'Confirme a maioridade e use o mesmo documento das suas outras lojas.',
    consent: 'Verifique a data de nascimento e o aceite dos termos.',
    duplicate: 'Este cadastro já existe.',
    unavailable: 'Um item está indisponível na quantidade solicitada.',
    in_combo: 'Remova o produto dos combos antes de excluí-lo.',
    changed: 'Dados alterados ou produto reservado. Atualize a tela e tente novamente.',
    maintenance: 'Pedidos suspensos durante a manutenção.',
    coupon: 'O cupom não está disponível para este pedido.',
    transition: 'O andamento deste pedido mudou. Atualize a tela.',
    price: 'O preço mudou. Volte ao carrinho e revise o total.',
    retry_mismatch: 'Confira seus pedidos antes de tentar novamente.',
}));

export function friendly(ex) {
    if (ex instanceof UserError) return ex.message;
    return messages.get(ex?.code) ?? messages.get(ex?.message) ?? 'Não foi possível concluir. Tente novamente.';
}

export function bindForm(form, handler) {
  form.noValidate = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type=submit]');
    if (btn?.disabled || !form.reportValidity()) return;
    if (form.querySelector('input[autocomplete="new-password"]')) {
        const password = form.elements.namedItem('password').value;
        if (new TextEncoder().encode(password).length > 72 || password.trim().length < 12) {
            toast('Use pelo menos 12 caracteres e no máximo 72 bytes.', 'error');
            return;
        }
    }
    const err = form.querySelector('.form-error');
    if (err) err.hidden = true;
    if (btn) btn.disabled = true;
    try {
      await handler(new FormData(form), form);
    } catch (ex) {
      const msg = friendly(ex);
      if (err) { err.textContent = msg; err.hidden = false; err.focus?.(); } else toast(msg, 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  });
}

export function toast(msg, kind = 'info') {
  const el = document.createElement('div');
  el.className = `toast toast-${kind}`;
  el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  el.textContent = msg;
  document.getElementById('toasts').append(el);
  setTimeout(() => el.remove(), 4500);
}

export const field = (name, label, attrs = '') =>
  `<label class="field" for="f-${name}"><span>${label}</span><input id="f-${name}" name="${name}" ${attrs}></label>`;

export function openModal(title, bodyHtml) {
  const d = document.createElement('dialog');
  d.className = 'modal';
  d.innerHTML = `<div class="modal-head"><h2>${esc(title)}</h2><button type="button" class="icon-btn" data-close aria-label="Fechar">&times;</button></div><div class="modal-body">${bodyHtml}</div>`;
  document.body.append(d);
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) d.close(); });
  d.showModal();
  return d;
}
