import { command } from '../data.js';
import { session, refreshSession } from '../state.js';

import { go } from '../router.js';
import { digits, isCPF, isCNPJ, field, bindForm, openModal, toast, UserError } from '../util.js';
import { cpfNoticeHtml } from '../legal.js';
import { ageOf, ADULT_AGE } from '../consent.js';

// "Categoria" = estilo da loja. É o campo que a tela de Lojas já usa para filtrar (Masculina / Feminina).
const CATEGORIES = [['Masculina', 'Moda masculina'], ['Feminina', 'Moda feminina'], ['Ambos', 'Masculina e feminina']];
const errorBox = '<p class="form-error" role="alert" tabindex="-1" hidden></p>';

export function openCreateStoreModal() {
  const d = openModal('Criar minha loja', `
    <form id="store-form">
      <p class="muted">Sua conta continua a mesma: você ganha também o painel de lojista.</p>
      ${errorBox}
      ${field('document', 'CPF ou CNPJ', 'inputmode="numeric" autocomplete="off" required maxlength="18" aria-describedby="doc-note"')}
      ${cpfNoticeHtml('doc-note')}
      ${field('storeName', 'Nome da loja', 'required minlength="2" maxlength="80" autocomplete="organization"')}
      <label class="field" for="f-category"><span>Categoria</span>
        <select id="f-category" name="category" required>${CATEGORIES.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>
      </label>
      ${field('address', 'Endereço comercial', 'required maxlength="200" autocomplete="street-address" placeholder="Rua, número, bairro, cidade"')}
      ${field('phone', 'Telefone com DDD', 'type="tel" maxlength="16" inputmode="tel" autocomplete="tel" required placeholder="(11) 91234-5678"')}
      <label class="field" for="f-description"><span>Descrição da loja</span>
        <textarea id="f-description" name="description" rows="3" required minlength="10" maxlength="500" placeholder="Conte em poucas linhas o que a sua loja vende."></textarea>
      </label>

      <p class="muted small">Nome, categoria, endereço, telefone e descrição aparecem na vitrine pública. O CPF/CNPJ fica só no seu perfil privado.</p>
      <div class="actions">
        <button type="button" class="btn btn-secondary" data-close>Cancelar</button>
        <button class="btn btn-primary" type="submit">Criar loja</button>
      </div>
    </form>`);


  bindForm(d.querySelector('#store-form'), async (fd, form) => {
    const document_ = digits(fd.get('document'));
    const name = String(fd.get('storeName')).trim();
    const style = String(fd.get('category'));
    const address = String(fd.get('address')).trim();
    const phone = digits(fd.get('phone'));
    const description = String(fd.get('description')).trim();

    if (ageOf(new Date(session.profile.birthDate)) < ADULT_AGE) throw new UserError('Lojistas precisam ter 18 anos ou mais.');
    if (!isCPF(document_) && !isCNPJ(document_)) throw new UserError('CPF ou CNPJ inválido.');
    if (name.length < 2) throw new UserError('Informe o nome da loja.');
    if (!CATEGORIES.some(([v]) => v === style)) throw new UserError('Escolha a categoria.');
    if (address.length < 8) throw new UserError('Informe o endereço comercial completo.');
    if (phone.length < 10 || phone.length > 11) throw new UserError('Informe um telefone com DDD.');
    if (description.length < 10) throw new UserError('Descreva a loja em pelo menos 10 caracteres.');

    const submit = form.querySelector('[type=submit]');
    submit.textContent = 'Criando loja...';
    try {
      const { id } = await command('create_store', {
          document: document_, store: { name, style, description, address, phone },
      });
      await refreshSession(id);
      d.close();
      go('admin');
      toast('Loja criada! Cadastre seus primeiros produtos.');
    } catch (e) {
      submit.textContent = 'Criar loja';
      throw e; // bindForm mostra a mensagem amigável no próprio modal
    }
  });
}
