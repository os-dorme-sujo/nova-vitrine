// Rodapé institucional e textos reutilizáveis. Sem dependência do Firebase: carrega antes de qualquer checagem de configuração.
import { LEGAL, LEGAL_VERSION } from './legal-config.js';

export { LEGAL, LEGAL_VERSION };

export const CPF_NOTICE = 'Usado exclusivamente para emissão de comprovante fiscal e prevenção a fraudes.';
export const cpfNoticeHtml = (id) => `<p class="field-note" id="${id}">${CPF_NOTICE}</p>`;

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
const missing = '<span class="legal-missing">A preencher em js/legal-config.js</span>';

const mail = (v) => (isEmail(v) ? `<a href="mailto:${esc(v)}">${esc(v)}</a>` : v ? esc(v) : missing);
const text = (v) => (v ? esc(v) : missing);

export function missingLegalFields() {
  return ['legalName', 'document', 'address', 'supportEmail', 'dpoEmail'].filter((k) => !String(LEGAL[k] ?? '').trim());
}

export function renderFooter() {
  const el = document.getElementById('site-footer');
  if (!el) return;
  const gaps = missingLegalFields();
  if (gaps.length) console.warn(`Identificação legal incompleta em js/legal-config.js: ${gaps.join(', ')}.`);
  el.innerHTML = `
    <div class="legal-footer">
      <section aria-labelledby="lf-id">
        <h2 id="lf-id">Identificação do responsável</h2>
        <dl class="legal-id">
          <div><dt>Razão social / nome</dt><dd>${text(LEGAL.legalName)}</dd></div>
          <div><dt>CNPJ / CPF</dt><dd>${text(LEGAL.document)}</dd></div>
          <div><dt>Endereço</dt><dd>${text(LEGAL.address)}</dd></div>
        </dl>
      </section>
      <section aria-labelledby="lf-contact">
        <h2 id="lf-contact">Atendimento e privacidade</h2>
        <dl class="legal-id">
          <div><dt>Suporte ao consumidor</dt><dd>${mail(LEGAL.supportEmail)}</dd></div>
          <div><dt>Encarregado de dados (DPO)</dt><dd>${LEGAL.dpoName ? `${esc(LEGAL.dpoName)}, ` : ''}${mail(LEGAL.dpoEmail)}</dd></div>
        </dl>
      </section>
      <nav aria-labelledby="lf-docs">
        <h2 id="lf-docs">Documentos</h2>
        <ul>
          <li><a href="#/termos">Termos de Uso</a></li>
          <li><a href="#/privacidade">Política de Privacidade</a></li>
        </ul>
      </nav>
    </div>
    <p class="legal-copy"><small>NOVA Vitrine · Catálogo e estoque para lojas de moda · Versão dos documentos: ${esc(LEGAL_VERSION)}</small></p>`;
}