// NOVA Vitrine: aba "Perfil da loja" do painel do lojista (#admin/perfil).
// Lê e grava direto em stores/{uid}. A vitrine pública assina esse mesmo documento, então a mudança aparece na hora.
import { db } from '../firebase.js';
import { doc, updateDoc, onSnapshot, serverTimestamp } from '../sdk.js';
import { session } from '../state.js';
import { isValidPixKey } from '../pix.js';
import { fmtCep } from '../shipping.js';
import {
  esc, safeImg, digits, fmtPhone, storeInfoHtml, imageFileToLogo, field, bindForm, toast, friendly, UserError, markSvg,
} from '../util.js';

const STYLES = [['Masculina', 'Moda masculina'], ['Feminina', 'Moda feminina'], ['Ambos', 'Masculina e feminina']];
const styleLabel = (v) => STYLES.find(([k]) => k === v)?.[1] ?? '';
const errorBox = '<p class="form-error" role="alert" tabindex="-1" hidden></p>';

export function tabPerfil(panel, ctx) {
  const storeId = session.store.id;

  panel.innerHTML = `
    <div class="page-head"><h1>Perfil da loja</h1><p class="muted">As alterações aparecem na vitrine pública assim que você salvar.</p></div>
    <div class="perfil-grid">
      <form id="perfil" class="panel">
        ${errorBox}
        <fieldset class="field">
          <legend>Logotipo</legend>
          <div class="logo-row">
            <div class="logo-box" id="logo-box"></div>
            <div class="logo-actions">
              <input id="f-logo" type="file" accept="image/*" aria-describedby="logo-help">
              <p id="logo-help" class="muted small">JPG, PNG ou WebP. A imagem é recortada em quadrado e reduzida para 256 px. Fundo transparente vira branco.</p>
              <p id="logo-status" class="upload-status small" role="status"></p>
              <button type="button" class="linkbtn" id="logo-rm" hidden>Remover logotipo</button>
            </div>
          </div>
        </fieldset>
        ${field('name', 'Nome da loja', 'required minlength="2" maxlength="80" autocomplete="organization"')}
        <label class="field" for="f-style"><span>Categoria</span>
          <select id="f-style" name="style">${STYLES.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>
        </label>
        <label class="field" for="f-description"><span>Descrição (opcional)</span>
          <textarea id="f-description" name="description" rows="3" maxlength="500"></textarea>
        </label>
        ${field('address', 'Endereço completo', 'required maxlength="200" autocomplete="street-address" placeholder="Rua, número, bairro, cidade"')}
        <div class="row2">
          ${field('phone', 'Telefone com DDD', 'type="tel" inputmode="tel" autocomplete="tel" required placeholder="(11) 91234-5678"')}
          ${field('hours', 'Horário de funcionamento', 'maxlength="120" placeholder="Seg a Sex, 9h às 18h"')}
        </div>
        <div class="row2">
          ${field('cep', 'CEP da loja (origem do frete)', 'inputmode="numeric" maxlength="9" autocomplete="postal-code" placeholder="00000-000"')}
          ${field('city', 'Cidade', 'maxlength="60" autocomplete="address-level2"')}
        </div>
        ${field('pixKey', 'Chave PIX (opcional)', 'maxlength="77" autocomplete="off" spellcheck="false" aria-describedby="pix-help"')}
        <p id="pix-help" class="muted small">E-mail, telefone com +55, CPF/CNPJ só com números ou chave aleatória. Aparece para o cliente na tela de pagamento. Sem chave, o pagamento é combinado direto com você.</p>
        <div class="actions"><button class="btn btn-primary" type="submit">Salvar alterações</button></div>
      </form>
      <aside class="panel store-preview" aria-label="Pré-visualização da vitrine">
        <p class="muted small">Como sua loja aparece para os clientes</p>
        <div id="preview"></div>
      </aside>
    </div>`;

  const form = panel.querySelector('#perfil');
  const el = (n) => form.elements.namedItem(n);
  const picker = panel.querySelector('#f-logo');
  const logoBox = panel.querySelector('#logo-box');
  const logoRm = panel.querySelector('#logo-rm');
  const status = panel.querySelector('#logo-status');
  const preview = panel.querySelector('#preview');
  const submit = form.querySelector('[type=submit]');
  let logo = '';
  let dirty = false; // true enquanto há edição local: snapshots não sobrescrevem o que o lojista está digitando
  let busy = false;

  const logoImg = (cls) => (logo
    ? `<img class="${cls}" src="${esc(logo)}" alt="" referrerpolicy="no-referrer">`
    : `<div class="${cls} ph">${markSvg('mark')}</div>`);

  const read = () => ({
    name: el('name').value.trim(),
    style: el('style').value,
    description: el('description').value.trim(),
    address: el('address').value.trim(),
    phone: digits(el('phone').value),
    hours: el('hours').value.trim(),
    cep: digits(el('cep').value).slice(0, 8),
    city: el('city').value.trim(),
    pixKey: el('pixKey').value.trim(),
  });

  const drawLogo = () => {
    logoBox.innerHTML = logo ? `<img src="${esc(logo)}" alt="Logotipo atual da loja" referrerpolicy="no-referrer">` : `<div class="ph">${markSvg('mark')}</div>`;
    logoRm.hidden = !logo;
  };

  const drawPreview = () => {
    const v = read();
    preview.innerHTML = `
      <div class="store-head">
        ${logo ? `<img class="store-logo" src="${esc(logo)}" alt="" referrerpolicy="no-referrer">` : `<span class="monogram" aria-hidden="true">${esc((v.name || 'N').charAt(0).toUpperCase())}</span>`}
        <div><h3>${esc(v.name || 'Nome da loja')}</h3><p class="muted small">${esc(styleLabel(v.style))}</p></div>
      </div>
      ${v.description ? `<p class="small">${esc(v.description)}</p>` : ''}
      ${storeInfoHtml(v)}`;
  };

  const fill = (s) => {
    el('name').value = s.name ?? '';
    el('style').value = STYLES.some(([k]) => k === s.style) ? s.style : 'Ambos';
    el('description').value = s.description ?? '';
    el('address').value = s.address ?? '';
    el('phone').value = s.phone ? fmtPhone(s.phone) : '';
    el('hours').value = s.hours ?? '';
    el('cep').value = fmtCep(s.cep ?? '');
    el('city').value = s.city ?? '';
    el('pixKey').value = s.pixKey ?? '';
    logo = safeImg(s.logo);
    drawLogo();
    drawPreview();
  };

  fill(session.store); // valores já carregados no login; o snapshot abaixo confirma com o servidor

  form.addEventListener('input', () => { dirty = true; drawPreview(); });

  // Tempo real: mudanças vindas de outro aparelho ou do servidor entram sozinhas se não houver edição pendente.
  const unsub = onSnapshot(doc(db, 'stores', storeId), (snap) => {
    if (!ctx.isCurrent() || !snap.exists()) return;
    const s = { id: snap.id, ...snap.data() };
    Object.assign(session.store, s);
    if (!dirty) fill(s);
  }, (e) => { console.error(e); toast('Falha ao carregar o perfil da loja.', 'error'); });
  ctx.onCleanup(unsub);

  /* ---------- Logotipo ---------- */
  picker.addEventListener('change', async () => {
    const file = picker.files[0];
    picker.value = '';
    if (!file) return;
    busy = true;
    submit.disabled = true;
    status.textContent = 'Processando imagem...';
    try {
      logo = await imageFileToLogo(file);
      dirty = true;
      status.textContent = '';
      drawLogo();
      drawPreview();
    } catch (ex) {
      status.textContent = friendly(ex);
    } finally {
      busy = false;
      submit.disabled = false;
    }
  });

  logoRm.addEventListener('click', () => {
    logo = '';
    dirty = true;
    status.textContent = '';
    drawLogo();
    drawPreview();
  });

  /* ---------- Salvar ---------- */
  bindForm(form, async () => {
    if (busy) throw new UserError('Aguarde o processamento da imagem.');
    const v = read();
    if (v.name.length < 2) throw new UserError('Informe o nome da loja.');
    if (v.address.length < 8) throw new UserError('Informe o endereço completo.');
    if (v.phone.length < 10 || v.phone.length > 11) throw new UserError('Informe um telefone com DDD.');
    if (v.description && v.description.length < 10) throw new UserError('A descrição precisa ter ao menos 10 caracteres.');
    if (v.cep && v.cep.length !== 8) throw new UserError('Informe o CEP com 8 dígitos.');
    if (v.pixKey && !isValidPixKey(v.pixKey)) throw new UserError('Chave PIX inválida. Use e-mail, +55 com DDD, CPF/CNPJ só com números ou chave aleatória.');

    await updateDoc(doc(db, 'stores', storeId), { ...v, logo, updatedAt: serverTimestamp() });
    dirty = false;
    Object.assign(session.store, v, { logo });
    const side = document.querySelector('.admin-store');
    if (side) side.textContent = v.name;
    toast('Perfil da loja atualizado.');
  });
}