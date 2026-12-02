import { db, auth } from '../firebase.js';
import {
  initializeApp, getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, deleteUser,
  collection, doc, getDoc, setDoc, updateDoc, onSnapshot, writeBatch, serverTimestamp,
} from '../sdk.js';
import { firebaseConfig } from '../firebase-config.js';
import { session, refreshSession } from '../state.js';
import { go } from '../router.js';
import { esc, icon, markSvg, toast, bindForm, field, UserError, friendly, fmtDate } from '../util.js';

/*
 * Acesso dev: cada dev é um utilizador real do Firebase Auth (o "utilizador" vira um e-mail interno)
 * e a autorização é a existência de dev_users/{uid}. A palavra-passe nunca é gravada no Firestore.
 * Quem decide o acesso são as regras do Firestore; esta tela só organiza a interface.
 */

const EMAIL_DOMAIN = 'devs.nova-vitrine.test';
const USER_RE = /^[a-z0-9._-]{3,30}$/;
const BAD_LOGIN = 'Utilizador ou palavra-passe incorretos.';
const devEmail = (username) => `${username}@${EMAIL_DOMAIN}`;
const isMock = (id) => id.startsWith('mock_');

/* ---------- Autorização ---------- */

let devCache = { uid: null, ok: false };

async function isDev(user = auth.currentUser) {
  if (!user) return false;
  if (devCache.uid === user.uid) return devCache.ok;
  const snap = await getDoc(doc(db, 'dev_users', user.uid));
  devCache = { uid: user.uid, ok: snap.exists() };
  return devCache.ok;
}

/* ---------- Modo espelho ---------- */

let mirror = null; // { previous }: loja que a sessão tinha antes de assumir outra

function showMirrorBanner(name) {
  let el = document.getElementById('mirror-banner');
  if (!el) {
    el = document.createElement('div');
    el.id = 'mirror-banner';
    el.className = 'update-banner';
    el.setAttribute('role', 'status');
    el.addEventListener('click', (e) => { if (e.target.closest('[data-exit]')) stopMirror(); });
    document.body.append(el);
  }
  el.innerHTML = `<span>Modo espelho: ${esc(name)}</span><button type="button" class="btn btn-secondary btn-small" data-exit>Sair do espelho</button>`;
  document.body.classList.add('has-update');
}

function stopMirror(redirect = true) {
  if (mirror) { session.store = mirror.previous; mirror = null; }
  document.getElementById('mirror-banner')?.remove();
  if (document.getElementById('update-banner')?.hidden !== false) document.body.classList.remove('has-update');
  if (redirect) go('dev-painel');
}

async function assume(storeId) {
  const snap = await getDoc(doc(db, 'stores', storeId));
  if (!snap.exists()) throw new UserError('Loja não encontrada.');
  if (!mirror) mirror = { previous: session.store };
  session.store = { id: snap.id, ...snap.data() };
  showMirrorBanner(session.store.name);
  go('admin/resumo');
}

/* ---------- Registo de devs ---------- */

// Criar um utilizador no Auth faz login nele. Uma segunda instância do app evita derrubar a sessão do dev atual.
let provisioner = null;
const provisionerAuth = () => (provisioner ??= getAuth(initializeApp(firebaseConfig, 'dev-provisioner')));

async function registerDev(username, password) {
  if (!USER_RE.test(username)) throw new UserError('Utilizador: 3 a 30 caracteres entre a-z, 0-9, ponto, hífen e sublinhado.');
  if (password.length < 8) throw new UserError('A palavra-passe precisa de ao menos 8 caracteres.');
  const secondary = provisionerAuth();
  let cred;
  try {
    cred = await createUserWithEmailAndPassword(secondary, devEmail(username), password);
  } catch (e) {
    if (e?.code === 'auth/email-already-in-use') throw new UserError('Este utilizador já existe.');
    throw e;
  }
  try {
    await setDoc(doc(db, 'dev_users', cred.user.uid), { username, createdBy: auth.currentUser.uid, createdAt: serverTimestamp() });
  } catch (e) {
    await deleteUser(cred.user).catch(() => {});
    throw e;
  } finally {
    await signOut(secondary).catch(() => {});
  }
}

/* ---------- Data seeder ---------- */

async function seedMockStore() {
  const id = `mock_${Date.now().toString(36)}`;
  const tag = id.slice(-4).toUpperCase();
  const styles = ['Masculina', 'Feminina', 'Ambos'];
  const batch = writeBatch(db);
  const now = serverTimestamp();

  batch.set(doc(db, 'stores', id), {
    name: `[MOCK] Atelier ${tag}`,
    style: styles[Math.floor(Math.random() * styles.length)],
    description: 'Loja de teste gerada pelo painel dev.',
    address: 'Rua das Flores, 100, Centro, São Paulo - SP',
    phone: '11912345678',
    hours: 'Seg a Sex 09h às 18h, Sáb 09h às 13h',
    logo: '',
    ownerId: id,
    active: true,
    createdAt: now,
  });

  // [nome, categoria, preço, promoção, estoque]: valores em centavos; o 3º item está esgotado de propósito.
  const catalog = [
    ['Camiseta Básica', 'Camisetas', 7990, 0, 25],
    ['Calça Jeans Slim', 'Calças', 18990, 15990, 12],
    ['Jaqueta Corta-Vento', 'Jaquetas', 24990, 0, 0],
    ['Tênis Casual', 'Calçados', 29990, 0, 8],
  ];
  const ids = catalog.map(([name, category, price, promoPrice, stock]) => {
    const ref = doc(collection(db, 'stores', id, 'products'));
    batch.set(ref, {
      name, description: `${name} de teste para validar vitrine, carrinho e checkout.`, category, price, promoPrice,
      stock, images: [], thumb: '', active: true, createdAt: now, updatedAt: now,
    });
    return ref.id;
  });

  batch.set(doc(collection(db, 'stores', id, 'combos')), {
    name: 'Look Básico', description: 'Camiseta e calça jeans com preço fechado.', image: '', price: 21990,
    productIds: [ids[0], ids[1]], active: true, createdAt: now, updatedAt: now,
  });
  batch.set(doc(db, 'stores', id, 'coupons', 'BOASVINDAS10'), {
    code: 'BOASVINDAS10', type: 'percent', value: 10, maxPerCustomer: 1, minOrder: 0,
    expiresAt: null, active: true, createdAt: now, updatedAt: now,
  });
  await batch.commit();
  return id;
}

/* ---------- PWA ---------- */

async function resetPwa() {
  if (!confirm('Desregistrar o service worker e apagar todas as caches deste navegador?')) return;
  const regs = (await navigator.serviceWorker?.getRegistrations()) ?? [];
  await Promise.all(regs.map((r) => r.unregister()));
  if (window.caches) await Promise.all((await caches.keys()).map((k) => caches.delete(k)));
  location.reload();
}

/* ---------- Saúde ---------- */

const stat = (ico, label, value) =>
  `<div class="stat"><span class="stat-icon">${icon(ico)}</span><div><span class="stat-label">${label}</span><strong>${esc(value)}</strong></div></div>`;

async function renderHealth(el) {
  const t0 = performance.now();
  let firestore = 'Indisponível';
  try {
    const snap = await getDoc(doc(db, 'dev_config', 'notes'));
    firestore = `${snap.metadata.fromCache ? 'Cache local' : 'Online'} · ${Math.round(performance.now() - t0)} ms`;
  } catch (e) {
    console.error('Health check do Firestore falhou', e);
  }
  let version = 'sem cache';
  try {
    const keys = window.caches ? await caches.keys() : [];
    version = keys.map((k) => /^(nv-v\d+)-static$/.exec(k)?.[1]).find(Boolean) ?? version;
  } catch (e) {
    console.error(e);
  }
  const env = ['localhost', '127.0.0.1'].includes(location.hostname) ? 'Local' : 'Production';
  const sw = navigator.serviceWorker?.controller ? 'Ativo' : 'Inativo';
  el.innerHTML = stat('dashboard', 'Ambiente', env) + stat('package', 'Versão do SW', version)
    + stat('store', 'Firestore', firestore) + stat('download', 'Service worker', sw);
}

/* ---------- Bloco de notas ---------- */

function bindNotes(panel, ctx, devName) {
  const ta = panel.querySelector('#notes');
  const meta = panel.querySelector('#notes-meta');
  const ref = doc(db, 'dev_config', 'notes');
  let dirty = false;
  let timer;

  const save = async () => {
    clearTimeout(timer);
    const text = ta.value;
    try {
      await setDoc(ref, { text, updatedBy: devName, updatedAt: serverTimestamp() });
      if (ta.value === text) dirty = false;
    } catch (e) {
      toast(friendly(e), 'error');
    }
  };

  ta.addEventListener('input', () => {
    dirty = true;
    meta.textContent = 'Salvando...';
    clearTimeout(timer);
    timer = setTimeout(save, 800);
  });

  const unsub = onSnapshot(ref, (snap) => {
    if (!ctx.isCurrent()) return;
    const d = snap.exists() ? snap.data() : {};
    // Edição local em andamento tem prioridade; a versão remota entra quando o campo está limpo.
    if (!dirty && !snap.metadata.hasPendingWrites && ta.value !== (d.text ?? '')) ta.value = d.text ?? '';
    if (!dirty) meta.textContent = d.updatedBy ? `Última edição: ${d.updatedBy}, ${fmtDate(d.updatedAt)}` : 'Sem notas ainda.';
  }, (e) => { console.error(e); meta.textContent = 'Falha ao sincronizar as notas.'; });

  ctx.onCleanup(() => { unsub(); if (dirty) save(); });
}

/* ---------- Login ---------- */

export async function devLoginView(ctx) {
  const { root } = ctx;
  if (auth.currentUser && (await isDev())) { go('dev-painel'); return; }
  if (!ctx.isCurrent()) return;

  root.innerHTML = `
    <section class="auth">
      <a class="auth-brand" href="#/">${markSvg('mark')}<span>NOVA VITRINE</span></a>
      <div class="auth-card">
        <h1>Acesso dev</h1>
        <p class="muted">Área restrita aos programadores da plataforma.</p>
        <form id="devlogin">
          <p class="form-error" role="alert" tabindex="-1" hidden></p>
          ${field('username', 'Utilizador', 'autocomplete="username" autocapitalize="none" spellcheck="false" required maxlength="30"')}
          ${field('password', 'Palavra-passe', 'type="password" autocomplete="current-password" required')}
          <button class="btn btn-primary btn-block" type="submit">Entrar</button>
        </form>
      </div>
    </section>`;

  bindForm(root.querySelector('#devlogin'), async (fd) => {
    const username = String(fd.get('username')).trim().toLowerCase();
    const password = String(fd.get('password'));
    if (!USER_RE.test(username) || !password) throw new UserError(BAD_LOGIN);

    // busy impede o listener de sessão de re-renderizar no meio da verificação.
    session.busy = true;
    let ok = false;
    try {
      const { user } = await signInWithEmailAndPassword(auth, devEmail(username), password);
      devCache = { uid: null, ok: false };
      ok = await isDev(user).catch(() => false);
      if (!ok) await signOut(auth);
    } finally {
      session.busy = false;
    }
    await refreshSession();
    if (!ok) { toast(BAD_LOGIN, 'error'); return; }
    go('dev-painel');
  });
}

/* ---------- Painel ---------- */

export async function devPanelView(ctx) {
  const user = auth.currentUser;
  if (!user || !(await isDev(user))) { go('jheyriq'); return; }
  if (!ctx.isCurrent()) return;
  stopMirror(false);

  const devName = user.email?.split('@')[0] ?? 'dev';
  const { root } = ctx;
  root.innerHTML = `
    <section class="page">
      <div class="page-head row">
        <div><h1>Painel dev</h1><p class="muted">Sessão de <strong>${esc(devName)}</strong></p></div>
        <div class="row-actions">
          <button class="btn btn-secondary" type="button" id="refresh-health">Atualizar estado</button>
          <button class="btn btn-secondary" type="button" id="logout">Terminar sessão</button>
        </div>
      </div>

      <div id="health" class="stats"><p class="loading">Verificando...</p></div>

      <div class="charts">
        <section class="panel">
          <h2>Gestão de credenciais</h2>
          <form id="newdev">
            <p class="form-error" role="alert" tabindex="-1" hidden></p>
            <div class="row2">
              ${field('username', 'Utilizador', 'autocomplete="off" autocapitalize="none" spellcheck="false" required minlength="3" maxlength="30"')}
              ${field('password', 'Palavra-passe (mín. 8)', 'type="password" autocomplete="new-password" required minlength="8"')}
            </div>
            <button class="btn btn-primary" type="submit">Registar dev</button>
          </form>
          <div id="devs" class="table-wrap"></div>
        </section>

        <section class="panel">
          <h2>Laboratório</h2>
          <p class="muted">Cria uma loja de teste com 4 produtos (1 esgotado), 1 combo, 1 cupom (BOASVINDAS10), morada e horários.</p>
          <button class="btn btn-primary" type="button" id="seed">Gerar Loja Mock Completa</button>
          <h2 class="section-title">Service worker</h2>
          <p class="muted">Desregista o service worker, apaga todas as caches e recarrega a página.</p>
          <button class="btn btn-secondary" type="button" id="reset-pwa">Forçar Limpeza Cache PWA</button>
        </section>
      </div>

      <h2 class="section-title">Modo espelho</h2>
      <div id="stores" class="table-wrap"><p class="loading">Carregando lojas...</p></div>

      <h2 class="section-title">Dev Scratchpad</h2>
      <section class="panel">
        <label class="field" for="notes"><span>Notas partilhadas (sincronizadas em tempo real)</span>
          <textarea id="notes" rows="10" maxlength="20000" spellcheck="false"></textarea>
        </label>
        <p id="notes-meta" class="muted small" role="status"></p>
      </section>
    </section>`;

  const page = root.firstElementChild;
  const healthEl = page.querySelector('#health');
  renderHealth(healthEl);

  const run = async (btn, fn) => {
    btn.disabled = true;
    try { await fn(); } catch (e) { toast(friendly(e), 'error'); } finally { btn.disabled = false; }
  };

  let stores = [];
  const drawStores = () => {
    page.querySelector('#stores').innerHTML = stores.length
      ? `<table><thead><tr><th>Loja</th><th>Estilo</th><th>Status</th><th></th></tr></thead><tbody>${stores.map((s) => `
        <tr>
          <td><strong>${esc(s.name)}</strong><br><span class="muted small">${esc(s.id)}</span></td>
          <td>${esc(s.style)}</td>
          <td>${s.active === false ? 'Oculta' : 'Visível'}</td>
          <td><div class="row-actions">
            <button class="btn btn-primary btn-small" type="button" data-assume="${esc(s.id)}">Assumir Visão</button>
            ${isMock(s.id) ? `<button class="btn btn-secondary btn-small" type="button" data-toggle="${esc(s.id)}">${s.active === false ? 'Mostrar' : 'Ocultar'}</button>` : ''}
          </div></td>
        </tr>`).join('')}</tbody></table>`
      : '<p class="empty muted">Nenhuma loja cadastrada.</p>';
  };

  ctx.onCleanup(onSnapshot(collection(db, 'stores'), (snap) => {
    if (!ctx.isCurrent()) return;
    stores = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    drawStores();
  }, (e) => { console.error(e); page.querySelector('#stores').innerHTML = '<p class="muted">Não foi possível carregar as lojas.</p>'; }));

  ctx.onCleanup(onSnapshot(collection(db, 'dev_users'), (snap) => {
    if (!ctx.isCurrent()) return;
    const devs = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.username.localeCompare(b.username));
    page.querySelector('#devs').innerHTML = `<table><thead><tr><th>Utilizador</th><th>Criado em</th></tr></thead><tbody>${devs.map((d) =>
      `<tr><td>${esc(d.username)}</td><td>${esc(fmtDate(d.createdAt))}</td></tr>`).join('')}</tbody></table>`;
  }, (e) => console.error(e)));

  bindNotes(page, ctx, devName);

  bindForm(page.querySelector('#newdev'), async (fd, form) => {
    await registerDev(String(fd.get('username')).trim().toLowerCase(), String(fd.get('password')));
    form.reset();
    toast('Dev registado.');
  });

  page.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.id === 'logout') {
      run(btn, async () => {
        stopMirror(false);
        devCache = { uid: null, ok: false };
        await signOut(auth);
        go('jheyriq');
      });
    } else if (btn.id === 'refresh-health') {
      renderHealth(healthEl);
    } else if (btn.id === 'seed') {
      run(btn, async () => { const id = await seedMockStore(); toast(`Loja mock criada: ${id}`); });
    } else if (btn.id === 'reset-pwa') {
      run(btn, resetPwa);
    } else if (btn.dataset.assume) {
      run(btn, () => assume(btn.dataset.assume));
    } else if (btn.dataset.toggle) {
      const s = stores.find((x) => x.id === btn.dataset.toggle);
      if (s) run(btn, () => updateDoc(doc(db, 'stores', s.id), { active: s.active === false, updatedAt: serverTimestamp() }));
    }
  });
}