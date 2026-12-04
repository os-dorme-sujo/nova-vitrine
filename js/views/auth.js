import { auth, db } from '../firebase.js';
import {
  signInWithEmailAndPassword, createUserWithEmailAndPassword, updateProfile, deleteUser,
  writeBatch, doc, getDoc, setDoc, serverTimestamp, signOut, GoogleAuthProvider, signInWithPopup,
} from '../sdk.js';
import { session, refreshSession } from '../state.js';
import { bindForm, UserError, field, digits, isCPF, isCNPJ, markSvg, toast, friendly } from '../util.js';
import { cpfNoticeHtml } from '../legal.js';
import { consentFieldsHtml, bindConsent, readConsent, askConsent } from '../consent.js';

const shell = (inner) => `
  <section class="auth">
    <a class="auth-brand" href="#/">${markSvg('mark')}<span>NOVA VITRINE</span></a>
    <div class="auth-card">${inner}</div>
  </section>`;

const errorBox = '<p class="form-error" role="alert" tabindex="-1" hidden></p>';

const GOOGLE_G = '<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';
const googleBlock = `  <div class="divider"><span>ou</span></div>  <button type="button" class="btn btn-google btn-block" id="google">${GOOGLE_G}<span>Continuar com o Google</span></button>`;

async function signInWithGoogle() {
  session.busy = true;
  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const { user } = await signInWithPopup(auth, provider);
    try {
      const ref = doc(db, 'users', user.uid);
      if (!(await getDoc(ref)).exists()) {
        // Primeiro acesso: pede idade e aceite. Sem isso, a conta recém-criada no Auth é apagada e nada é gravado.
        const consent = await askConsent({ minAge: 14 });
        if (!consent) {
          await deleteUser(user).catch(() => signOut(auth).catch(() => {}));
          throw new UserError('Cadastro cancelado. Nenhum dado foi salvo.');
        }
        await setDoc(ref, {
          role: 'customer', name: user.displayName ?? '', email: user.email ?? '',
          phone: '', address: '', ...consent, createdAt: serverTimestamp(),
        });
      }
    } catch (e) {
      session.busy = false;
      await signOut(auth).catch(() => {});
      throw e;
    }
  } finally {
    session.busy = false;
  }
  await refreshSession();
}

function bindGoogle(root) {
  const btn = root.querySelector('#google');
  if (!btn) return;
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    try {
      await signInWithGoogle();
    } catch (ex) {
      if (!['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes(ex?.code)) toast(friendly(ex), 'error');
    } finally {
      btn.disabled = false;
    }
  });
}

export function loginView({ root }) {
  root.innerHTML = shell(`
    <h1>Entrar</h1>
    <form id="login">
      ${errorBox}
      ${field('email', 'E-mail', 'type="email" autocomplete="email" required')}
      ${field('password', 'Senha', 'type="password" autocomplete="current-password" required')}
      <button class="btn btn-primary btn-block" type="submit">Entrar</button>
    </form>
    ${googleBlock}
    <p class="switch">Não tem uma conta? <a href="#/cadastro"><strong>Criar conta</strong></a></p>
    <div class="divider"><span>Vende moda?</span></div>
    <a class="btn btn-secondary btn-block" href="#/lojista">Seja um lojista</a>`);

  bindForm(root.querySelector('#login'), async (fd) => {
    const email = String(fd.get('email')).trim();
    const password = String(fd.get('password'));
    if (!email || !password) throw new UserError('Informe e-mail e senha.');
    await signInWithEmailAndPassword(auth, email, password);
  });
  bindGoogle(root);
}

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
      ${consentFieldsHtml()}
      <button class="btn btn-primary btn-block" type="submit">Criar conta</button>
    </form>
    ${googleBlock}
    <p class="switch">Já tem uma conta? <a href="#/login"><strong>Entrar</strong></a></p>`);

  bindConsent(root.querySelector('#signup'));
  bindForm(root.querySelector('#signup'), async (fd) => {
    const name = String(fd.get('name')).trim();
    const phone = digits(fd.get('phone'));
    const address = String(fd.get('address')).trim();
    if (name.length < 3) throw new UserError('Informe seu nome completo.');
    if (phone.length < 10 || phone.length > 11) throw new UserError('Informe um telefone com DDD.');
    if (address.length < 8) throw new UserError('Informe o endereço completo.');
    const consent = readConsent(fd, { minAge: 14 }); // bloqueia menores de 14 anos antes de criar a conta
    await registerAccount({
      email: String(fd.get('email')).trim(), password: String(fd.get('password')), name,
      profile: { role: 'customer', phone, address, ...consent },
    });
  });
  bindGoogle(root);
}

export function merchantSignupView({ root }) {
  root.innerHTML = shell(`
    <h1>Seja um lojista</h1>
    <p class="muted">Cadastre sua loja e publique sua vitrine na NOVA Vitrine.</p>
    <form id="merchant">
      ${errorBox}
      ${field('document', 'CPF ou CNPJ', 'inputmode="numeric" required maxlength="18" aria-describedby="doc-note"')}
      ${cpfNoticeHtml('doc-note')}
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
      ${consentFieldsHtml({ adultOnly: true })}
      <button class="btn btn-primary btn-block" type="submit">Cadastrar loja</button>
    </form>
    <p class="switch">Já tem acesso? <a href="#/login"><strong>Entrar</strong></a></p>`);

  bindConsent(root.querySelector('#merchant'));
  bindForm(root.querySelector('#merchant'), async (fd) => {
    const document_ = digits(fd.get('document'));
    const storeName = String(fd.get('storeName')).trim();
    const style = String(fd.get('style'));
    if (!isCPF(document_) && !isCNPJ(document_)) throw new UserError('CPF ou CNPJ inválido.');
    if (storeName.length < 2) throw new UserError('Informe o nome da loja.');
    if (!['Masculina', 'Feminina', 'Ambos'].includes(style)) throw new UserError('Escolha o estilo de roupa.');
    const consent = readConsent(fd, { minAge: 18 });
    await registerAccount({
      email: String(fd.get('email')).trim(), password: String(fd.get('password')), name: storeName,
      profile: { role: 'merchant', document: document_, ...consent },
      store: { name: storeName, style },
    });
  });
}