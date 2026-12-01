import { auth, db } from '../firebase.js';
import {
  signInWithEmailAndPassword, createUserWithEmailAndPassword, updateProfile, deleteUser,
  writeBatch, doc, serverTimestamp,
} from '../sdk.js';
import { session, refreshSession } from '../state.js';
import { bindForm, UserError, field, digits, isCPF, isCNPJ, markSvg } from '../util.js';

const shell = (inner) => `
  <section class="auth">
    <a class="auth-brand" href="#/">${markSvg('mark')}<span>NOVA VITRINE</span></a>
    <div class="auth-card">${inner}</div>
  </section>`;

const errorBox = '<p class="form-error" role="alert" tabindex="-1" hidden></p>';

export function loginView({ root }) {
  root.innerHTML = shell(`
    <h1>Entrar</h1>
    <form id="login">
      ${errorBox}
      ${field('email', 'E-mail', 'type="email" autocomplete="email" required')}
      ${field('password', 'Senha', 'type="password" autocomplete="current-password" required')}
      <button class="btn btn-primary btn-block" type="submit">Entrar</button>
    </form>
    <p class="switch">Não tem uma conta? <a href="#/cadastro"><strong>Criar conta</strong></a></p>
    <div class="divider"><span>Vende moda?</span></div>
    <a class="btn btn-secondary btn-block" href="#/lojista">Seja um lojista</a>`);

  bindForm(root.querySelector('#login'), async (fd) => {
    const email = String(fd.get('email')).trim();
    const password = String(fd.get('password'));
    if (!email || !password) throw new UserError('Informe e-mail e senha.');
    await signInWithEmailAndPassword(auth, email, password);
  });
}

// Cria a conta e os documentos de perfil de forma atômica. Se a gravação falhar, remove o usuário
// do Auth para que o cadastro possa ser repetido com o mesmo e-mail.
async function registerAccount({ email, password, name, profile, store }) {
  session.busy = true;
  let cred;
  try {
    cred = await createUserWithEmailAndPassword(auth, email, password);
    const batch = writeBatch(db);
    batch.set(doc(db, 'users', cred.user.uid), { ...profile, name, email, createdAt: serverTimestamp() });
    if (store) {
      batch.set(doc(db, 'stores', cred.user.uid), {
        ...store, ownerId: cred.user.uid, active: true, createdAt: serverTimestamp(),
      });
    }
    await batch.commit();
    await updateProfile(cred.user, { displayName: name }).catch(() => {});
  } catch (e) {
    if (cred) await deleteUser(cred.user).catch(() => {});
    throw e;
  } finally {
    session.busy = false;
  }
  await refreshSession();
}

export function signupView({ root }) {
  root.innerHTML = shell(`
    <h1>Criar conta</h1>
    <form id="signup">
      ${errorBox}
      ${field('name', 'Nome completo', 'autocomplete="name" required minlength="3" maxlength="100"')}
      ${field('email', 'E-mail', 'type="email" autocomplete="email" required')}
      ${field('password', 'Senha (mínimo 6 caracteres)', 'type="password" autocomplete="new-password" required minlength="6"')}
      ${field('phone', 'Número para contato', 'type="tel" inputmode="tel" autocomplete="tel" placeholder="(11) 91234-5678" required')}
      ${field('address', 'Endereço de entrega', 'autocomplete="street-address" placeholder="Rua, número, bairro, cidade" required maxlength="200"')}
      <button class="btn btn-primary btn-block" type="submit">Criar conta</button>
    </form>
    <p class="switch">Já tem uma conta? <a href="#/login"><strong>Entrar</strong></a></p>`);

  bindForm(root.querySelector('#signup'), async (fd) => {
    const name = String(fd.get('name')).trim();
    const phone = digits(fd.get('phone'));
    const address = String(fd.get('address')).trim();
    if (name.length < 3) throw new UserError('Informe seu nome completo.');
    if (phone.length < 10 || phone.length > 11) throw new UserError('Informe um telefone com DDD.');
    if (address.length < 8) throw new UserError('Informe o endereço completo.');
    await registerAccount({
      email: String(fd.get('email')).trim(), password: String(fd.get('password')), name,
      profile: { role: 'customer', phone, address },
    });
  });
}

export function merchantSignupView({ root }) {
  root.innerHTML = shell(`
    <h1>Seja um lojista</h1>
    <p class="muted">Cadastre sua loja e publique sua vitrine na NOVA Vitrine.</p>
    <form id="merchant">
      ${errorBox}
      ${field('document', 'CPF ou CNPJ', 'inputmode="numeric" required maxlength="18"')}
      ${field('storeName', 'Nome da loja', 'required minlength="2" maxlength="80"')}
      <label class="field" for="f-style"><span>Estilo de roupa</span>
        <select id="f-style" name="style" required>
          <option value="Masculina">Masculina</option>
          <option value="Feminina">Feminina</option>
          <option value="Ambos">Ambos</option>
        </select>
      </label>
      ${field('email', 'E-mail de acesso', 'type="email" autocomplete="email" required')}
      ${field('password', 'Senha (mínimo 6 caracteres)', 'type="password" autocomplete="new-password" required minlength="6"')}
      <button class="btn btn-primary btn-block" type="submit">Cadastrar loja</button>
    </form>
    <p class="switch">Já tem acesso? <a href="#/login"><strong>Entrar</strong></a></p>`);

  bindForm(root.querySelector('#merchant'), async (fd) => {
    const document_ = digits(fd.get('document'));
    const storeName = String(fd.get('storeName')).trim();
    const style = String(fd.get('style'));
    if (!isCPF(document_) && !isCNPJ(document_)) throw new UserError('CPF ou CNPJ inválido.');
    if (storeName.length < 2) throw new UserError('Informe o nome da loja.');
    if (!['Masculina', 'Feminina', 'Ambos'].includes(style)) throw new UserError('Escolha o estilo de roupa.');
    // O documento fica no perfil privado do usuário, nunca no documento público da loja.
    await registerAccount({
      email: String(fd.get('email')).trim(), password: String(fd.get('password')), name: storeName,
      profile: { role: 'merchant', document: document_ },
      store: { name: storeName, style },
    });
  });
}
