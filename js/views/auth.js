import { auth, db } from '../firebase.js';
import {
  signInWithEmailAndPassword, createUserWithEmailAndPassword, updateProfile, deleteUser,
  writeBatch, doc, getDoc, setDoc, serverTimestamp, signOut, GoogleAuthProvider, OAuthProvider, signInWithPopup,
} from '../sdk.js';
import { session, refreshSession } from '../state.js';
import { bindForm, UserError, field, digits, isCPF, isCNPJ, markSvg, openModal, toast, friendly } from '../util.js';
import { cpfNoticeHtml } from '../legal.js';
import { consentFieldsHtml, bindConsent, readConsent, askConsent } from '../consent.js';

const shell = (inner) => `
  <section class="auth">
    <div class="auth-card">${inner}</div>
  </section>`;

const errorBox = '<p class="form-error" role="alert" tabindex="-1" hidden></p>';

const GOOGLE_G = '<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';
const APPLE = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M17.06 12.54c.03 3.33 2.92 4.44 2.95 4.45-.03.08-.46 1.59-1.52 3.16-.92 1.36-1.88 2.72-3.38 2.75-1.48.03-1.96-.88-3.65-.88s-2.22.85-3.62.91c-1.45.05-2.56-1.47-3.49-2.82C2.45 17.35 1 12.31 2.95 8.91a5.42 5.42 0 0 1 4.6-2.79c1.44-.03 2.8.96 3.66.96.86 0 2.47-1.19 4.17-1.02.71.03 2.7.29 3.98 2.17-.1.07-2.33 1.37-2.3 4.31ZM14.54 4.28c.77-.94 1.3-2.24 1.16-3.54-1.11.05-2.46.74-3.25 1.67-.71.83-1.34 2.15-1.17 3.42 1.24.1 2.49-.63 3.26-1.55Z"/></svg>';
const MAIL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="2.5" y="4.5" width="19" height="15" rx="2.5"/><path d="m3.5 6 8.5 7 8.5-7"/></svg>';
const googleButton = `<button type="button" class="btn btn-google btn-block" id="google" data-provider="google.com">${GOOGLE_G}<span>Continuar com o Google</span></button>`;

function loginProvider(id) {
  if (id === 'apple.com') {
    const provider = new OAuthProvider('apple.com');
    provider.addScope('email');
    provider.addScope('name');
    return provider;
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
}

async function signInWithProvider(provider) {
  session.busy = true;
  try {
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

function bindProviders(root) {
  const controls = root.querySelectorAll('[data-provider], #continue-email');
  root.querySelectorAll('[data-provider]').forEach((btn) => btn.addEventListener('click', async () => {
    const label = btn.querySelector('span');
    const originalLabel = label.textContent;
    controls.forEach((control) => { control.disabled = true; });
    btn.setAttribute('aria-busy', 'true');
    label.textContent = 'Conectando...';
    try {
      await signInWithProvider(loginProvider(btn.dataset.provider));
    } catch (ex) {
      if (['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes(ex?.code)) return;
      const apple = btn.dataset.provider === 'apple.com';
      if (apple && ['auth/operation-not-allowed', 'auth/configuration-not-found', 'auth/invalid-credential'].includes(ex?.code)) {
        toast('O acesso com a Apple está indisponível. Tente o Google ou o e-mail.', 'error');
      } else if (apple && ex?.code === 'auth/popup-blocked') {
        toast('Permita a abertura da janela da Apple e tente novamente.', 'error');
      } else {
        toast(friendly(ex), 'error');
      }
    } finally {
      label.textContent = originalLabel;
      btn.removeAttribute('aria-busy');
      controls.forEach((control) => { control.disabled = false; });
    }
  }));
}

function openEmailLogin() {
  const dialog = openModal('Continuar com e-mail', `
    <form id="login">
      ${errorBox}
      ${field('email', 'E-mail', 'type="email" autocomplete="email" required autofocus')}
      ${field('password', 'Senha', 'type="password" autocomplete="current-password" required')}
      <button class="btn btn-primary btn-block" type="submit">Entrar</button>
    </form>
    <nav class="email-links" aria-label="Cadastro">
      <a href="#/cadastro">Criar conta</a>
      <a href="#/lojista">Seja um lojista</a>
    </nav>`);
  dialog.setAttribute('aria-label', 'Continuar com e-mail');
  bindForm(dialog.querySelector('#login'), async (fd) => {
    const email = String(fd.get('email')).trim();
    const password = String(fd.get('password'));
    if (!email || !password) throw new UserError('Informe e-mail e senha.');
    await signInWithEmailAndPassword(auth, email, password);
  });
  return dialog;
}

export function loginView({ root, onCleanup }) {
  root.innerHTML = `
    <section class="login-view" aria-label="Acesso à NOVA Vitrine">
      <div class="login-actions">
        <h1 class="login-brand">${markSvg()}<span>nova</span></h1>
        <button type="button" class="btn btn-apple" id="apple" data-provider="apple.com">${APPLE}<span>Continuar com a Apple</span></button>
        ${googleButton}
        <button type="button" class="btn btn-email" id="continue-email" aria-haspopup="dialog">${MAIL}<span>Continuar com e-mail</span></button>
        <nav class="login-links" aria-label="Documentos legais">
          <a href="#/privacidade">Política de privacidade</a>
          <a href="#/termos">Termos de uso</a>
        </nav>
      </div>
    </section>`;
  let emailDialog;
  root.querySelector('#continue-email').addEventListener('click', () => {
    emailDialog = openEmailLogin();
  });
  onCleanup(() => emailDialog?.close());
  bindProviders(root);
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
    <div class="divider"><span>ou</span></div>
    ${googleButton}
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
  bindProviders(root);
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
