// NOVA Vitrine: view "Minha Conta" (rota #/conta, qualquer usuário logado).
// Blocos: perfil, banner de lojista, carteira, pedidos, endereço/contato e segurança.
import { auth, db } from '../firebase.js';
import {
  collection, doc, query, where, onSnapshot, updateDoc, serverTimestamp,
  updateProfile, signOut, sendPasswordResetEmail,
} from '../sdk.js';
import { session } from '../state.js';
import {
  esc, icon, brl, safeUrl, fmtDate, digits, field, bindForm, openModal, toast, friendly, UserError,
} from '../util.js';
import { statusBadge } from './shop.js';
import { fmtCep } from '../shipping.js';
import { openCreateStoreModal } from './criar-loja.js';

const errorBox = '<p class="form-error" role="alert" tabindex="-1" hidden></p>';
const profile = () => session.profile ?? {};

const fmtPhone = (v) => {
  const d = digits(v);
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return d;
};

const sectionHead = (ico, id, title) =>
  `<div class="conta-head"><h2 id="${id}">${icon(ico)}<span>${title}</span></h2></div>`;

const row = (ico, label, value, action = '') => `
  <div class="conta-row">
    <span class="conta-ico">${icon(ico)}</span>
    <div class="conta-text"><span class="conta-label">${label}:</span> <span class="conta-value">${value}</span></div>
    ${action}
  </div>`;

function editModal(title, body, save) {
  const d = openModal(title, `
    <form>
      ${errorBox}
      ${body}
      <div class="actions">
        <button type="button" class="btn btn-secondary" data-close>Cancelar</button>
        <button class="btn btn-primary" type="submit">Salvar</button>
      </div>
    </form>`);
  bindForm(d.querySelector('form'), async (fd) => { await save(fd); d.close(); });
}

async function saveProfile(patch) {
  await updateDoc(doc(db, 'users', auth.currentUser.uid), { ...patch, updatedAt: serverTimestamp() });
  session.profile = { ...profile(), ...patch };
}

export function contaView(ctx) {
  const { root } = ctx;
  const user = auth.currentUser;
  const providers = user.providerData.map((p) => p.providerId);
  const hasPassword = providers.includes('password');
  const hasGoogle = providers.includes('google.com');
  const hasApple = providers.includes('apple.com');
  let orders = [];

  root.innerHTML = `
    <section class="page conta">
      <div class="page-head"><h1>Minha conta</h1><p class="muted">Gerencie seu perfil, pedidos, endereço e segurança.</p></div>
      <div class="conta-grid">
        <section class="card conta-card conta-wide" id="c-head" aria-label="Perfil"></section>
        <div class="conta-wide" id="c-banner"></div>
        <section class="card conta-card" id="c-wallet" aria-labelledby="t-wallet"><p class="loading">Carregando...</p></section>
        <section class="card conta-card" id="c-orders" aria-labelledby="t-orders"><p class="loading">Carregando...</p></section>
        <section class="card conta-card" id="c-addr" aria-labelledby="t-addr"></section>
        <section class="card conta-card" id="c-sec" aria-labelledby="t-sec"></section>
      </div>
    </section>`;
  const $ = (sel) => root.querySelector(sel);

  const drawHead = () => {
    const p = profile();
    const name = p.name || user.displayName || 'Cliente';
    const photo = safeUrl(user.photoURL);
    const avatar = photo
      ? `<img class="avatar" src="${esc(photo)}" alt="" referrerpolicy="no-referrer">`
      : `<span class="monogram" aria-hidden="true">${esc(name.charAt(0).toUpperCase())}</span>`;
    $('#c-head').innerHTML = `
      <div class="conta-profile">
        ${avatar}
        <div class="who">
          <h2>${esc(name)}</h2>
          <p class="muted small">${esc(user.email ?? '')}</p>
          <span class="status ${session.store ? 'is-active' : ''}">${session.store ? 'Lojista' : 'Cliente'}</span>
        </div>
        <button type="button" class="btn btn-secondary btn-small" data-edit-profile>Editar nome</button>
      </div>`;
  };

  const drawBanner = () => {
    $('#c-banner').innerHTML = session.store
      ? `<section class="card conta-card conta-banner" aria-label="Sua loja">
           <span class="conta-ico">${icon('store')}</span>
           <div class="copy"><h2>Sua loja está no ar</h2><p>${esc(session.store.name)} já aparece na NOVA Vitrine. Gerencie produtos, cupons e pedidos no painel.</p></div>
           <a class="btn btn-primary" href="#admin">Abrir painel</a>
         </section>`
      : `<section class="card conta-card conta-banner" aria-labelledby="t-banner">
           <span class="conta-ico">${icon('store')}</span>
           <div class="copy"><h2 id="t-banner">Venda na NOVA Vitrine</h2><p>Crie sua loja sem sair da conta! Use o mesmo acesso, cadastre seus produtos e comece a receber pedidos.</p></div>
           <button type="button" class="btn btn-primary" data-start-store>Criar minha loja</button>
         </section>`;
  };

  const drawOrders = () => {
    const valid = orders.filter((o) => o.status !== 'cancelado');
    const spent = valid.reduce((s, o) => s + (o.total ?? 0), 0);
    const saved = valid.reduce((s, o) => s + (o.discount ?? 0), 0);
    const active = orders.filter((o) => !['entregue', 'cancelado'].includes(o.status)).length;
    $('#c-wallet').innerHTML = `
      ${sectionHead('wallet', 't-wallet', 'Carteira')}
      ${row('coins', 'Total gasto', brl(spent))}
      ${row('tag', 'Economizado com cupons', brl(saved))}
      ${row('clock', 'Pedidos em andamento', String(active))}
      <p class="muted small conta-note">O pagamento é combinado direto com cada loja. Aqui você acompanha o resumo das suas compras.</p>`;

    $('#c-orders').innerHTML = `
      <div class="conta-head">
        <h2 id="t-orders">${icon('orders')}<span>Meus pedidos</span></h2>
        ${orders.length ? '<a class="linkbtn" href="#/pedidos">Ver todos</a>' : ''}
      </div>
      ${orders.length
        ? `<ul class="conta-list">${orders.slice(0, 3).map((o) => `
            <li class="conta-order">
              <div><strong>#${esc(o.id.slice(0, 8).toUpperCase())}</strong> · ${esc(o.storeName)}<br><span class="muted small">${esc(fmtDate(o.createdAt))}</span></div>
              <div class="conta-order-end"><strong>${brl(o.total)}</strong>${statusBadge(o.status)}</div>
            </li>`).join('')}</ul>`
        : '<p class="muted">Você ainda não fez pedidos.</p><a class="btn btn-primary" href="#/">Explorar lojas</a>'}`;
  };

  const drawAddr = () => {
    const p = profile();
    $('#c-addr').innerHTML = `
      ${sectionHead('pin', 't-addr', 'Endereço e contato')}
      ${row('pin', 'Endereço de entrega', p.address ? esc(p.address) : 'Nenhum endereço cadastrado', `<button type="button" class="linkbtn" data-edit-address>${p.address ? 'Editar' : 'Adicionar'}</button>`)}
      ${row('clock', 'Telefone', p.phone ? esc(fmtPhone(p.phone)) : 'Não informado', `<button type="button" class="linkbtn" data-edit-address>${p.phone ? 'Editar' : 'Adicionar'}</button>`)}
      ${row('truck', 'CEP', p.cep ? esc(fmtCep(p.cep)) : 'Não informado', `<button type="button" class="linkbtn" data-edit-address>${p.cep ? 'Editar' : 'Adicionar'}</button>`)}`;
  };

  const drawSec = () => {
    const methods = [hasPassword && 'E-mail e senha', hasGoogle && 'Google', hasApple && 'Apple'].filter(Boolean).join(' e ') || 'Conta NOVA Vitrine';
    $('#c-sec').innerHTML = `
      ${sectionHead('shield', 't-sec', 'Segurança')}
      ${row('user', 'E-mail de acesso', esc(user.email ?? ''))}
      ${row('shield', 'Método de login', esc(methods))}
      ${hasPassword
        ? row('shield', 'Senha', '••••••••', '<button type="button" class="linkbtn" data-reset>Redefinir por e-mail</button>')
        : row('shield', 'Senha', hasApple ? 'Gerenciada pelo provedor de acesso' : 'Gerenciada pela sua conta Google')}
      <button type="button" class="btn btn-secondary btn-block conta-logout" data-logout>${icon('logout')}<span>Sair desta conta</span></button>`;
  };

  const drawAll = () => { drawHead(); drawBanner(); drawAddr(); drawSec(); };
  drawAll();
  drawOrders();

  const unsub = onSnapshot(
    query(collection(db, 'orders'), where('customerId', '==', user.uid)),
    (snap) => {
      if (!ctx.isCurrent()) return;
      orders = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (b.createdAt?.toMillis?.() ?? Infinity) - (a.createdAt?.toMillis?.() ?? Infinity));
      drawOrders();
    },
    (e) => {
      console.error(e);
      $('#c-wallet').innerHTML = '<p class="muted">Não foi possível carregar a carteira.</p>';
      $('#c-orders').innerHTML = '<p class="muted">Não foi possível carregar os pedidos.</p>';
    },
  );
  ctx.onCleanup(unsub);

  root.firstElementChild.addEventListener('click', async (e) => {
    if (e.target.closest('[data-edit-profile]')) {
      editModal('Editar nome', field('name', 'Nome completo', `required minlength="3" maxlength="100" autocomplete="name" value="${esc(profile().name ?? user.displayName ?? '')}"`), async (fd) => {
        const name = String(fd.get('name')).trim();
        if (name.length < 3) throw new UserError('Informe seu nome completo.');
        await saveProfile({ name });
        await updateProfile(user, { displayName: name }).catch(() => {});
        drawHead();
        toast('Nome atualizado.');
      });
      return;
    }

    if (e.target.closest('[data-edit-address]')) {
      const p = profile();
      editModal('Endereço e contato',
        field('address', 'Endereço de entrega', `required maxlength="200" autocomplete="street-address" placeholder="Rua, número, bairro, cidade" value="${esc(p.address ?? '')}"`)
        + field('phone', 'Telefone com DDD', `type="tel" inputmode="tel" autocomplete="tel" required placeholder="(11) 91234-5678" value="${esc(fmtPhone(p.phone))}"`)
        + field('cep', 'CEP (opcional)', `inputmode="numeric" maxlength="9" autocomplete="postal-code" placeholder="00000-000" value="${esc(fmtCep(p.cep ?? ''))}"`),
        async (fd) => {
          const address = String(fd.get('address')).trim();
          const phone = digits(fd.get('phone'));
          const cep = digits(fd.get('cep')).slice(0, 8);
          if (address.length < 8) throw new UserError('Informe o endereço completo.');
          if (phone.length < 10 || phone.length > 11) throw new UserError('Informe um telefone com DDD.');
          if (cep && cep.length !== 8) throw new UserError('Informe um CEP com 8 dígitos.');
          await saveProfile({ address, phone, cep });
          drawAddr();
          toast('Dados de entrega atualizados.');
        });
      return;
    }

    if (e.target.closest('[data-start-store]')) {
      openCreateStoreModal();
      return;
    }

    const reset = e.target.closest('[data-reset]');
    if (reset) {
      reset.disabled = true;
      try {
        await sendPasswordResetEmail(auth, user.email);
        toast(`Enviamos o link de redefinição para ${user.email}.`);
      } catch (ex) {
        toast(friendly(ex), 'error');
      } finally {
        reset.disabled = false;
      }
      return;
    }

    if (e.target.closest('[data-logout]')) signOut(auth).catch((err) => console.error(err));
  });
}
