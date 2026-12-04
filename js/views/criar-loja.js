// NOVA Vitrine: fluxo "Criar minha loja" para cliente já logado.
// Abre um modal, grava perfil + loja em um batch atômico e leva ao painel sem perder a sessão.
import { auth, db } from '../firebase.js';
import { doc, writeBatch, serverTimestamp } from '../sdk.js';
import { session, loadProfile } from '../state.js';
import { go } from '../router.js';
import { digits, isCPF, isCNPJ, field, bindForm, openModal, toast, UserError } from '../util.js';
import { cpfNoticeHtml } from '../legal.js';
import { consentFieldsHtml, bindConsent, readConsent, ageOf, ADULT_AGE } from '../consent.js';

// Papel gravado no perfil. O app inteiro (cadastro de lojista, README, regras) usa 'merchant'.
// Se você realmente quiser 'seller', troque aqui E nas regras do Firestore; contas antigas continuarão 'merchant'.
const MERCHANT_ROLE = 'merchant';

// "Categoria" = estilo da loja. É o campo que a tela de Lojas já usa para filtrar (Masculina / Feminina).
const CATEGORIES = [['Masculina', 'Moda masculina'], ['Feminina', 'Moda feminina'], ['Ambos', 'Masculina e feminina']];
const errorBox = '<p class="form-error" role="alert" tabindex="-1" hidden></p>';

export function openCreateStoreModal() {
  if (session.store) { go('admin'); return; }
  const needConsent = !session.profile?.birthDate; // contas antigas ainda não registraram idade e aceite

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
      ${field('phone', 'Telefone com DDD', 'type="tel" inputmode="tel" autocomplete="tel" required placeholder="(11) 91234-5678"')}
      <label class="field" for="f-description"><span>Descrição da loja</span>
        <textarea id="f-description" name="description" rows="3" required minlength="10" maxlength="500" placeholder="Conte em poucas linhas o que a sua loja vende."></textarea>
      </label>
      ${needConsent ? consentFieldsHtml({ adultOnly: true }) : ''}
      <p class="muted small">Nome, categoria, endereço, telefone e descrição aparecem na vitrine pública. O CPF/CNPJ fica só no seu perfil privado.</p>
      <div class="actions">
        <button type="button" class="btn btn-secondary" data-close>Cancelar</button>
        <button class="btn btn-primary" type="submit">Criar loja</button>
      </div>
    </form>`);

  if (needConsent) bindConsent(d.querySelector('#store-form'));
  bindForm(d.querySelector('#store-form'), async (fd, form) => {
    const document_ = digits(fd.get('document'));
    const name = String(fd.get('storeName')).trim();
    const style = String(fd.get('category'));
    const address = String(fd.get('address')).trim();
    const phone = digits(fd.get('phone'));
    const description = String(fd.get('description')).trim();

    if (session.store) throw new UserError('Você já tem uma loja.');
    const birth = session.profile?.birthDate?.toDate?.();
    if (!needConsent && birth && ageOf(birth) < ADULT_AGE) throw new UserError('Lojistas precisam ter 18 anos ou mais.');
    const consent = needConsent ? readConsent(fd, { minAge: ADULT_AGE }) : {};
    if (!isCPF(document_) && !isCNPJ(document_)) throw new UserError('CPF ou CNPJ inválido.');
    if (name.length < 2) throw new UserError('Informe o nome da loja.');
    if (!CATEGORIES.some(([v]) => v === style)) throw new UserError('Escolha a categoria.');
    if (address.length < 8) throw new UserError('Informe o endereço comercial completo.');
    if (phone.length < 10 || phone.length > 11) throw new UserError('Informe um telefone com DDD.');
    if (description.length < 10) throw new UserError('Descreva a loja em pelo menos 10 caracteres.');

    const user = auth.currentUser;
    const submit = form.querySelector('[type=submit]');
    submit.textContent = 'Criando loja...';
    try {
      // Tudo ou nada: ou o perfil vira lojista E a loja existe, ou nada é gravado.
      const batch = writeBatch(db);
      batch.set(doc(db, 'users', user.uid), {
        role: MERCHANT_ROLE, document: document_, ...consent, updatedAt: serverTimestamp(),
      }, { merge: true });
      batch.set(doc(db, 'stores', user.uid), {
        name, style, description, address, phone,
        ownerId: user.uid, active: true, createdAt: serverTimestamp(),
      });
      await batch.commit();

      // Recarrega a sessão SEM emitir onSession: assim a tela de conta não re-renderiza antes da troca de rota.
      // O hashchange do go() já atualiza cabeçalho e view, agora com session.store preenchida.
      await loadProfile(user);
      d.close();
      go('admin');
      toast('Loja criada! Cadastre seus primeiros produtos.');
    } catch (e) {
      submit.textContent = 'Criar loja';
      throw e; // bindForm mostra a mensagem amigável no próprio modal
    }
  });
}