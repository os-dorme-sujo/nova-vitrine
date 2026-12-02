// PIX "Copia e Cola" (BR Code estático, EMV QRCPS-MPM) e tela de pedido realizado.
import { esc, brl, icon, toast, isCPF, isCNPJ } from './util.js';
import { copyText } from './share.js';
import { estimateHtml } from './shipping.js';

const tlv = (id, value) => `${id}${String(value.length).padStart(2, '0')}${value}`;

export function crc16(text) {
  let crc = 0xFFFF;
  for (let i = 0; i < text.length; i += 1) {
    crc ^= text.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b += 1) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xFFFF : (crc << 1) & 0xFFFF;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

const ascii = (s, max, fallback) => String(s ?? '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9 ]/g, ' ').replace(/\s+/g, ' ')
  .trim().toUpperCase().slice(0, max).trim() || fallback;

export function isValidPixKey(v) {
  const s = String(v ?? '').trim();
  if (!s || s.length > 77) return false;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return true;
  if (/^\+55\d{10,11}$/.test(s)) return true;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) return true;
  return (/^\d{11}$/.test(s) && isCPF(s)) || (/^\d{14}$/.test(s) && isCNPJ(s));
}

export function pixPayload({ key, name, city, cents, txid }) {
  const account = tlv('00', 'br.gov.bcb.pix') + tlv('01', key);
  const id = String(txid ?? '').replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***';
  let p = tlv('00', '01') + tlv('01', '11') + tlv('26', account) + tlv('52', '0000') + tlv('53', '986');
  if (cents > 0) p += tlv('54', (cents / 100).toFixed(2));
  p += tlv('58', 'BR') + tlv('59', ascii(name, 25, 'LOJA')) + tlv('60', ascii(city, 15, 'BRASIL')) + tlv('62', tlv('05', id));
  p += '6304';
  return p + crc16(p);
}

const cityFrom = (address) => String(address ?? '').split(',').pop().split('-')[0].trim();

export function renderOrderSuccess(root, { code, storeName, store, total, ship }) {
  const key = String(store?.pixKey ?? '').trim();
  const payload = key && isValidPixKey(key) && total > 0
    ? pixPayload({ key, name: store.name, city: store.city || cityFrom(store.address), cents: total, txid: code })
    : '';
  root.innerHTML = `
    <section class="page success">
      <h1>Pedido realizado</h1>
      <p>Código do pedido: <strong>#${esc(code)}</strong></p>
      <p class="muted">A loja ${esc(storeName)} vai confirmar o pedido em breve.</p>
      ${payload ? `
        <div class="panel pix">
          <h2>Pague com PIX</h2>
          <dl class="pix-meta">
            <div><dt>Valor</dt><dd>${brl(total)}</dd></div>
            <div><dt>Favorecido</dt><dd>${esc(store.name)}</dd></div>
            <div><dt>Chave PIX</dt><dd>${esc(key)}</dd></div>
          </dl>
          <label class="field" for="pix-code"><span>PIX Copia e Cola</span><textarea id="pix-code" class="pix-code" rows="5" readonly spellcheck="false">${esc(payload)}</textarea></label>
          <button class="btn btn-primary btn-block" type="button" data-copy-pix>${icon('copy')}<span>Copiar código PIX</span></button>
          <p class="muted small">No app do seu banco, escolha PIX, depois Pix Copia e Cola, e cole o código. Confira o valor e o favorecido antes de confirmar.</p>
        </div>`
    : '<p class="muted">O pagamento é combinado diretamente com a loja.</p>'}
      ${ship ? `<div class="panel ship-note">${estimateHtml(ship)}</div>` : ''}
      <p class="success-actions"><a class="btn btn-primary" href="#/">Continuar explorando lojas</a> <a class="btn btn-secondary" href="#/pedidos">Meus pedidos</a></p>
    </section>`;

  root.querySelector('#pix-code')?.addEventListener('focus', (e) => e.target.select());
  root.querySelector('[data-copy-pix]')?.addEventListener('click', async (e) => {
    const label = e.currentTarget.querySelector('span');
    const ok = await copyText(payload);
    toast(ok ? 'Código PIX copiado.' : 'Não foi possível copiar. Selecione o código e copie manualmente.', ok ? 'info' : 'error');
    if (!ok) return;
    label.textContent = 'Código copiado';
    setTimeout(() => { label.textContent = 'Copiar código PIX'; }, 2500);
  });
  window.scrollTo(0, 0);
}