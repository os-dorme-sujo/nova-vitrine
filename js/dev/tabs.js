import { db } from '../firebase.js';
import {
  collection, collectionGroup, doc, getDoc, getDocs, setDoc, updateDoc, onSnapshot, query, orderBy, limit, serverTimestamp,
} from '../sdk.js';
import { esc, icon, toast, bindForm, field, friendly, brl, fmtDate, STATUS_ALL, STATUS_LABEL } from '../util.js';
import { statusBadge } from '../views/shop.js';
import { telemetry } from '../telemetry.js';
import { FLAG_DEFS } from '../flags.js';
import { assume } from './mirror.js';
import { seedMockStore, seedMockOrders } from './seed.js';
import { registerDev } from './access.js';
import { exportLogs } from './export.js';

/* ---------- Helpers ---------- */

const list = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));
const short = (id) => String(id).slice(0, 8).toUpperCase();
const isMock = (id) => id.startsWith('mock_');
const millis = (ts) => ts?.toMillis?.() ?? Number.MAX_SAFE_INTEGER;

async function run(btn, fn) {
  btn.disabled = true;
  try { await fn(); } catch (e) { toast(friendly(e), 'error'); } finally { btn.disabled = false; }
}

const stat = (ico, label, value) =>
  `<div class="stat"><span class="stat-icon">${icon(ico)}</span><div><span class="stat-label">${label}</span><strong>${esc(value)}</strong></div></div>`;

function watch(ctx, source, cb, label) {
  ctx.onCleanup(onSnapshot(source, (snap) => { if (ctx.isCurrent()) cb(snap); },
    (e) => { console.error(`Falha ao carregar ${label}`, e); toast(`Falha ao carregar ${label}.`, 'error'); }));
}

/* ---------- Visão geral ---------- */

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

async function resetPwa() {
  if (!confirm('Desregistrar o service worker e apagar todas as caches deste navegador?')) return;
  const regs = (await navigator.serviceWorker?.getRegistrations()) ?? [];
  await Promise.all(regs.map((r) => r.unregister()));
  if (window.caches) await Promise.all((await caches.keys()).map((k) => caches.delete(k)));
  location.reload();
}

export function tabGeral(panel) {
  panel.innerHTML = `
    <div class="page-head row">
      <div><h1>Visão geral</h1><p class="muted">Estado do ambiente e do service worker deste navegador.</p></div>
      <button class="btn btn-secondary" type="button" id="refresh">Atualizar</button>
    </div>
    <div id="health" class="stats"><p class="loading">Verificando...</p></div>
    <section class="panel">
      <h2>Service worker</h2>
      <p class="muted">Desregistra o service worker ativo, apaga todas as caches e recarrega a página.</p>
      <button class="btn btn-secondary" type="button" id="reset-pwa">Forçar limpeza da cache PWA</button>
    </section>`;
  const health = panel.querySelector('#health');
  renderHealth(health);
  panel.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (btn?.id === 'refresh') renderHealth(health);
    if (btn?.id === 'reset-pwa') run(btn, resetPwa);
  });
}

/* ---------- Lojas: seeder e modo espelho ---------- */

export function tabLojas(panel, ctx) {
  panel.innerHTML = `
    <div class="page-head row">
      <div><h1>Lojas</h1><p class="muted">Gerador de lojas de teste e modo espelho.</p></div>
      <button class="btn btn-primary" type="button" id="seed">Gerar loja mock completa</button>
    </div>
    <p class="muted small">Cada loja mock traz 20 produtos (com promoções, estoque baixo e esgotados), 3 combos, 3 cupons ativos e 6 pedidos pendentes. Pedidos não são criados com o modo manutenção ligado. O modo espelho abre o painel do lojista em leitura: as regras negam escrita em lojas reais.</p>
    <div class="toolbar"><label class="field search"><span class="sr-only">Buscar loja</span><input id="q" type="search" placeholder="Buscar loja"></label></div>
    <div id="stores" class="table-wrap"><p class="loading">Carregando lojas...</p></div>`;

  let stores = [];
  let term = '';
  const draw = () => {
    const t = term.trim().toLowerCase();
    const shown = stores.filter((s) => !t || s.name.toLowerCase().includes(t) || s.id.toLowerCase().includes(t));
    panel.querySelector('#stores').innerHTML = shown.length
      ? `<table><thead><tr><th>Loja</th><th>Tipo</th><th>Estilo</th><th>Status</th><th></th></tr></thead><tbody>${shown.map((s) => `
        <tr>
          <td><strong>${esc(s.name)}</strong><br><span class="muted small mono">${esc(s.id)}</span></td>
          <td>${isMock(s.id) ? 'Mock' : 'Real'}</td>
          <td>${esc(s.style)}</td>
          <td>${s.active === false ? 'Oculta' : 'Visível'}</td>
          <td><div class="row-actions">
            <button class="btn btn-primary btn-small" type="button" data-assume="${esc(s.id)}">Assumir visão</button>
            ${isMock(s.id) ? `
              <button class="btn btn-secondary btn-small" type="button" data-orders="${esc(s.id)}">Gerar pedidos</button>
              <button class="btn btn-secondary btn-small" type="button" data-toggle="${esc(s.id)}">${s.active === false ? 'Mostrar' : 'Ocultar'}</button>` : ''}
          </div></td>
        </tr>`).join('')}</tbody></table>`
      : '<p class="empty muted">Nenhuma loja encontrada.</p>';
  };

  watch(ctx, collection(db, 'stores'), (snap) => {
    stores = list(snap).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    draw();
  }, 'as lojas');

  panel.querySelector('#q').addEventListener('input', (e) => { term = e.target.value; draw(); });
  panel.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.id === 'seed') {
      run(btn, async () => { const s = await seedMockStore(); toast(`Loja criada: ${s.name}`); });
    } else if (btn.dataset.assume) {
      run(btn, () => assume(btn.dataset.assume));
    } else if (btn.dataset.orders) {
      run(btn, async () => { const n = await seedMockOrders(btn.dataset.orders); toast(`${n} pedidos pendentes criados.`); });
    } else if (btn.dataset.toggle) {
      const s = stores.find((x) => x.id === btn.dataset.toggle);
      if (s) run(btn, () => updateDoc(doc(db, 'stores', s.id), { active: s.active === false, updatedAt: serverTimestamp() }));
    }
  });
}

/* ---------- Monitor ---------- */

const KIND_LABEL = {
  permissao: 'Permissão negada', firestore: 'Firestore', rede: 'Rede', erro: 'Erro JS', promise: 'Promise rejeitada', csp: 'CSP', log: 'Log',
};
const GROUPS = [
  ['todos', 'Todos', null], ['permissao', 'Permissão', ['permissao']], ['firestore', 'Firestore', ['firestore']],
  ['rede', 'Rede', ['rede']], ['js', 'Erros JS', ['erro', 'promise']], ['outros', 'Outros', ['log', 'csp']],
];

export function tabMonitor(panel, ctx) {
  let group = 'todos';
  panel.innerHTML = `
    <div class="page-head row">
      <div><h1>Monitor</h1><p class="muted">Eventos capturados nesta aba desde que o app abriu. Ficam só na memória (últimos 200) e não incluem outros utilizadores.</p></div>
      <div class="row-actions">
        <button class="btn btn-secondary" type="button" id="export">Exportar JSON</button>
        <button class="btn btn-secondary" type="button" id="clear">Limpar</button>
      </div>
    </div>
    <div id="counts" class="stats"></div>
    <div id="chips" class="chips" role="group" aria-label="Filtrar por tipo"></div>
    <div id="log" class="table-wrap"></div>`;

  const draw = () => {
    const all = telemetry.entries().reverse();
    const count = (kinds) => all.filter((e) => kinds.includes(e.kind)).length;
    panel.querySelector('#counts').innerHTML = stat('tag', 'Permissão negada', count(['permissao']))
      + stat('store', 'Firestore', count(['firestore'])) + stat('download', 'Rede', count(['rede']))
      + stat('clock', 'Erros JS', count(['erro', 'promise']));
    panel.querySelector('#chips').innerHTML = GROUPS.map(([k, label]) =>
      `<button class="chip" type="button" data-group="${k}" aria-pressed="${k === group}">${label}</button>`).join('');
    const kinds = GROUPS.find(([k]) => k === group)?.[2];
    const shown = kinds ? all.filter((e) => kinds.includes(e.kind)) : all;
    panel.querySelector('#log').innerHTML = shown.length
      ? `<table><thead><tr><th>Hora</th><th>Tipo</th><th>Mensagem</th><th>Detalhe</th></tr></thead><tbody>${shown.map((e) => `
        <tr>
          <td class="num">${esc(new Date(e.at).toLocaleTimeString('pt-BR'))}</td>
          <td>${esc(KIND_LABEL[e.kind] ?? e.kind)}</td>
          <td class="mono">${esc(e.message)}</td>
          <td class="mono muted">${esc(e.detail)}</td>
        </tr>`).join('')}</tbody></table>`
      : '<p class="empty muted">Nenhum evento registrado nesta sessão.</p>';
  };

  let queued = false;
  const schedule = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; if (ctx.isCurrent()) draw(); });
  };
  ctx.onCleanup(telemetry.subscribe(schedule));
  draw();

  panel.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-group]');
    if (chip) { group = chip.dataset.group; draw(); return; }
    if (e.target.closest('#export')) { exportLogs(); return; }
    if (e.target.closest('#clear')) telemetry.clear();
  });
}

/* ---------- Feature flags ---------- */

export function tabFlags(panel, ctx, dev) {
  panel.innerHTML = `
    <div class="page-head"><h1>Feature flags</h1><p class="muted">As alterações chegam em tempo real a quem está com o app aberto.</p></div>
    <section class="panel" id="flags"><p class="loading">Carregando...</p></section>
    <p id="flags-meta" class="muted small" role="status"></p>`;

  const ref = doc(db, 'app_config', 'flags');
  let data = {};
  const draw = () => {
    panel.querySelector('#flags').innerHTML = FLAG_DEFS.map((f) => {
      const set = typeof data[f.key] === 'boolean';
      const on = set ? data[f.key] : f.fallback;
      return `
        <div class="switch-row">
          <label class="check" for="fl-${f.key}"><input id="fl-${f.key}" type="checkbox" role="switch" data-flag="${f.key}" ${on ? 'checked' : ''}> <strong>${esc(f.label)}</strong></label>
          <p class="muted small">${esc(f.hint)}${set ? '' : ' Sem valor gravado: usando o padrão do código.'}</p>
        </div>`;
    }).join('');
    panel.querySelector('#flags-meta').textContent = data.updatedBy
      ? `Última alteração: ${data.updatedBy}, ${fmtDate(data.updatedAt)}` : '';
  };

  ctx.onCleanup(onSnapshot(ref, (snap) => {
    if (!ctx.isCurrent()) return;
    data = snap.exists() ? snap.data() : {};
    draw();
  }, (e) => {
    console.error('Falha ao carregar as feature flags', e);
    panel.querySelector('#flags').innerHTML = '<p class="muted">Não foi possível carregar as flags. Confirme que as regras novas foram publicadas.</p>';
  }));

  panel.addEventListener('change', async (e) => {
    const input = e.target.closest('[data-flag]');
    if (!input) return;
    input.disabled = true;
    try {
      await setDoc(ref, { [input.dataset.flag]: input.checked, updatedBy: dev.name, updatedAt: serverTimestamp() }, { merge: true });
      toast('Flag atualizada.');
    } catch (err) {
      toast(friendly(err), 'error');
      draw();
    } finally {
      input.disabled = false;
    }
  });
}

/* ---------- Auditoria ---------- */

const isActiveStatus = (s) => !['entregue', 'cancelado'].includes(s);

export function tabAuditoria(panel, ctx) {
  let orders = [];
  let redemptions = [];
  let filter = 'ativos';
  const storeNames = new Map();

  panel.innerHTML = `
    <div class="page-head"><h1>Auditoria</h1><p class="muted">Leitura global da plataforma. Os pedidos são os 200 mais recentes.</p></div>
    <div id="stats" class="stats"></div>
    <h2 class="section-title">Pedidos</h2>
    <div id="chips" class="chips" role="group" aria-label="Filtrar pedidos"></div>
    <div id="orders" class="table-wrap"><p class="loading">Carregando pedidos...</p></div>
    <h2 class="section-title">Resgates de cupons</h2>
    <p class="muted small">Contador por cliente e cupom (até 200 registros), comparado com o limite definido pelo lojista. O nome do cliente só aparece quando ele tem pedido entre os 200 carregados.</p>
    <div id="redemptions" class="table-wrap"><p class="loading">Carregando resgates...</p></div>`;

  const customerName = (uid) => {
    const o = orders.find((x) => x.customerId === uid);
    return o?.customer?.name ?? `uid ${short(uid)}`;
  };

  const drawRedemptions = () => {
    panel.querySelector('#redemptions').innerHTML = redemptions.length
      ? `<table><thead><tr><th>Loja</th><th>Cupom</th><th>Cliente</th><th>Usos / limite</th><th>Situação</th><th>Atualizado</th></tr></thead><tbody>${redemptions.map((r) => {
        let state = 'Dentro do limite';
        if (r.limit == null) state = '<span class="flag">Limite não encontrado</span>';
        else if (r.count > r.limit) state = '<span class="flag">Acima do limite</span>';
        else if (r.count === r.limit) state = 'Limite atingido';
        return `<tr>
          <td>${esc(storeNames.get(r.sid) ?? r.sid)}</td>
          <td><strong>${esc(r.code)}</strong></td>
          <td>${esc(customerName(r.uid))}</td>
          <td class="num">${r.count} / ${r.limit ?? '?'}</td>
          <td>${state}</td>
          <td>${esc(fmtDate(r.at))}</td>
        </tr>`;
      }).join('')}</tbody></table>`
      : '<p class="empty muted">Nenhum resgate registrado.</p>';
  };

  const drawOrders = () => {
    panel.querySelector('#stats').innerHTML = stat('orders', 'Pedidos carregados', orders.length)
      + stat('trending', 'Ativos', orders.filter((o) => isActiveStatus(o.status)).length)
      + stat('clock', 'Pendentes', orders.filter((o) => o.status === 'pendente').length)
      + stat('tag', 'Com cupom', orders.filter((o) => o.couponCode).length);
    const filters = [['ativos', 'Ativos'], ['todos', 'Todos'], ...STATUS_ALL.map((s) => [s, STATUS_LABEL[s]])];
    panel.querySelector('#chips').innerHTML = filters.map(([k, label]) =>
      `<button class="chip" type="button" data-filter="${k}" aria-pressed="${k === filter}">${esc(label)}</button>`).join('');
    const shown = orders.filter((o) => filter === 'todos' || (filter === 'ativos' ? isActiveStatus(o.status) : o.status === filter));
    panel.querySelector('#orders').innerHTML = shown.length
      ? `<table><thead><tr><th>Pedido</th><th>Loja</th><th>Cliente</th><th>Total</th><th>Cupom</th><th>Status</th><th>Data</th></tr></thead><tbody>${shown.map((o) => `
        <tr>
          <td>#${esc(short(o.id))}</td>
          <td>${esc(o.storeName)}</td>
          <td>${esc(o.customer?.name)}</td>
          <td class="num">${brl(o.total)}</td>
          <td>${o.couponCode ? esc(o.couponCode) : '-'}</td>
          <td>${statusBadge(o.status)}</td>
          <td>${esc(fmtDate(o.createdAt))}</td>
        </tr>`).join('')}</tbody></table>`
      : '<p class="empty muted">Nenhum pedido neste filtro.</p>';
  };

  watch(ctx, query(collection(db, 'orders'), orderBy('createdAt', 'desc'), limit(200)), (snap) => {
    orders = list(snap).sort((a, b) => millis(b.createdAt) - millis(a.createdAt));
    drawOrders();
    drawRedemptions();
  }, 'os pedidos');

  getDocs(collection(db, 'stores')).then((snap) => {
    snap.docs.forEach((d) => storeNames.set(d.id, d.data().name));
    if (ctx.isCurrent()) drawRedemptions();
  }).catch((e) => console.error('Falha ao carregar nomes das lojas', e));

  ctx.onCleanup(onSnapshot(query(collectionGroup(db, 'redemptions'), limit(200)), async (snap) => {
    // path: stores/{sid}/coupons/{code}/redemptions/{uid}
    const rows = snap.docs.map((d) => {
      const p = d.ref.path.split('/');
      return { sid: p[1], code: p[3], uid: p[5], count: d.data().count, at: d.data().updatedAt };
    });
    const limits = new Map();
    const limitOf = (sid, code) => {
      const key = `${sid}/${code}`;
      if (!limits.has(key)) {
        limits.set(key, getDoc(doc(db, 'stores', sid, 'coupons', code))
          .then((s) => (s.exists() ? s.data().maxPerCustomer : null)).catch(() => null));
      }
      return limits.get(key);
    };
    const resolved = await Promise.all(rows.map((r) => limitOf(r.sid, r.code)));
    if (!ctx.isCurrent()) return;
    rows.forEach((r, i) => { r.limit = resolved[i]; });
    redemptions = rows.sort((a, b) => millis(b.at) - millis(a.at));
    drawRedemptions();
  }, (e) => {
    console.error('Falha ao carregar os resgates de cupons', e);
    panel.querySelector('#redemptions').innerHTML = '<p class="muted">Não foi possível carregar os resgates. Confirme que as regras novas foram publicadas.</p>';
  }));

  panel.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-filter]');
    if (chip) { filter = chip.dataset.filter; drawOrders(); }
  });
}

/* ---------- Equipa ---------- */

function bindNotes(panel, ctx, dev) {
  const ta = panel.querySelector('#notes');
  const meta = panel.querySelector('#notes-meta');
  const ref = doc(db, 'dev_config', 'notes');
  let dirty = false;
  let timer;

  const save = async () => {
    clearTimeout(timer);
    const text = ta.value;
    try {
      await setDoc(ref, { text, updatedBy: dev.name, updatedAt: serverTimestamp() });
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
  }, (e) => { console.error('Falha ao sincronizar as notas', e); meta.textContent = 'Falha ao sincronizar as notas.'; });

  ctx.onCleanup(() => { unsub(); if (dirty) save(); });
}

export function tabEquipa(panel, ctx, dev) {
  panel.innerHTML = `
    <div class="page-head"><h1>Equipa</h1><p class="muted">Credenciais de programadores e notas partilhadas.</p></div>
    <div class="charts">
      <section class="panel">
        <h2>Registar dev</h2>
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
        <h2>Dev Scratchpad</h2>
        <label class="field" for="notes"><span>Notas sincronizadas em tempo real</span>
          <textarea id="notes" rows="10" maxlength="20000" spellcheck="false"></textarea>
        </label>
        <p id="notes-meta" class="muted small" role="status"></p>
      </section>
    </div>`;

  watch(ctx, collection(db, 'dev_users'), (snap) => {
    const devs = list(snap).sort((a, b) => a.username.localeCompare(b.username));
    panel.querySelector('#devs').innerHTML = `<table><thead><tr><th>Utilizador</th><th>Criado em</th></tr></thead><tbody>${devs.map((d) =>
      `<tr><td>${esc(d.username)}</td><td>${esc(fmtDate(d.createdAt))}</td></tr>`).join('')}</tbody></table>`;
  }, 'os devs');

  bindNotes(panel, ctx, dev);
  bindForm(panel.querySelector('#newdev'), async (fd, form) => {
    await registerDev(String(fd.get('username')).trim().toLowerCase(), String(fd.get('password')));
    form.reset();
    toast('Dev registado.');
  });
}