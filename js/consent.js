// Idade mínima, autorização dos responsáveis e aceite de Termos/Política. Cadastro após confirmação da identidade.

import { LEGAL_VERSION } from './legal.js';
import { UserError, field } from './util.js';

export const MIN_AGE = 14;
export const ADULT_AGE = 18;

// A data de nascimento é gravada à meia-noite UTC e comparada em UTC, igual ao Postgres.
export function parseBirthDate(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v ?? ''));
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return y < 1900 || date.getTime() > Date.now() ? null : date;
}

export function ageOf(birth, now = new Date()) {
  let age = now.getUTCFullYear() - birth.getUTCFullYear();
  const before = now.getUTCMonth() < birth.getUTCMonth()
    || (now.getUTCMonth() === birth.getUTCMonth() && now.getUTCDate() < birth.getUTCDate());
  if (before) age -= 1;
  return age;
}

const links = '<a href="#/termos" target="_blank" rel="noopener noreferrer">Termos de Uso</a> e a <a href="#/privacidade" target="_blank" rel="noopener noreferrer">Política de Privacidade</a>';

// adultOnly: lojistas. O campo de autorização dos responsáveis só aparece para idades de 14 a 17 anos.
export function consentFieldsHtml({ adultOnly = false, marketing = true } = {}) {
  const today = new Date().toISOString().slice(0, 10);
  return `
    ${field('birthDate', 'Data de nascimento', `type="date" required min="1900-01-01" max="${today}" autocomplete="bday" aria-describedby="bd-note"`)}
    <p class="field-note" id="bd-note">${adultOnly ? 'Lojistas precisam ter 18 anos ou mais.' : `Usada só para verificar a idade mínima de ${MIN_AGE} anos.`}</p>
    ${adultOnly ? '' : `<label class="check" data-guardian hidden><input type="checkbox" name="guardian"> <span>Tenho entre ${MIN_AGE} e 17 anos e declaro que meu responsável legal autorizou o uso da NOVA Vitrine e o tratamento dos meus dados.</span></label>`}
    <label class="check"><input type="checkbox" name="terms" required> <span>Li e aceito os ${links}.</span></label>
    ${marketing ? '<label class="check"><input type="checkbox" name="marketing"> <span>Quero receber novidades e ofertas por e-mail (opcional).</span></label>' : ''}`;
}

export function bindConsent(root) {
  const input = root.querySelector('[name=birthDate]');
  const box = root.querySelector('[data-guardian]');
  if (!input || !box) return;
  const sync = () => {
    const birth = parseBirthDate(input.value);
    box.hidden = !(birth && ageOf(birth) < ADULT_AGE);
    if (box.hidden) box.querySelector('input').checked = false;
  };
  input.addEventListener('input', sync);
  sync();
}

// Valida e devolve os campos gravados em profiles. Lança UserError antes de criar o perfil.
export function readConsent(fd, { minAge = MIN_AGE } = {}) {
  const birth = parseBirthDate(fd.get('birthDate'));
  if (!birth) throw new UserError('Informe uma data de nascimento válida.');
  const age = ageOf(birth);
  if (age < minAge) {
    throw new UserError(minAge >= ADULT_AGE ? 'Lojistas precisam ter 18 anos ou mais.' : `O cadastro é permitido a partir de ${MIN_AGE} anos.`);
  }
  const minor = age < ADULT_AGE;
  if (minor && fd.get('guardian') !== 'on') throw new UserError('Menores de 18 anos precisam da autorização do responsável legal.');
  if (fd.get('terms') !== 'on') throw new UserError('Aceite os Termos de Uso e a Política de Privacidade para continuar.');
  return {
    birthDate: birth.toISOString().slice(0, 10),
    ...(minor ? { guardianConsent: true } : {}),
    accepted: true,
    termsVersion: LEGAL_VERSION,
    marketingOptIn: fd.get('marketing') === 'on',
  };
}
