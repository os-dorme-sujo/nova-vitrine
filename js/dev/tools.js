import { auth, db } from '../firebase.js';
import { doc, updateDoc } from '../sdk.js';
import { chaos, ERROR_CODES } from '../chaos.js';
import { telemetry } from '../telemetry.js';
import { esc, icon, field, toast, friendly } from '../util.js';

const stat = (ico, label, value) =>
  `<div class="stat"><span class="stat-icon">${icon(ico)}</span><div><span class="stat-label">${label}</span><strong>${esc(value)}</strong></div></div>`;

/* ---------- Rede e falhas ---------- */

const PRESETS = [
  ['Rede lenta', { latencyMs: 1500, jitterMs: 500, errorRate: 0, errorCode: 'unavailable' }],
  ['Instável', { latencyMs: 800, jitterMs: 600, errorRate: 30, errorCode: 'unavailable' }],
  ['Sem conexão', { latencyMs: 200, jitterMs: 0, errorRate: 100, errorCode: 'unavailable' }],
  ['Timeout', { latencyMs: 6000, jitterMs: 0, errorRate: 100, errorCode: 'deadline-exceeded' }],
  ['Cota excedida', { latencyMs: 0, jitterMs: 0, errorRate: 100, errorCode: 'resource-exhausted' }],
];

export function tabRede(panel, ctx) {
  panel.innerHTML = `
    <div class="page-head">
      <h1>Rede e falhas</h1>
      <p class="muted">Injeta atraso e erros nas chamadas ao Firestore feitas pelo app, só nesta aba. Não altera a rede real, o servidor nem o cache offline do SDK, e dura até fechar a aba. Com a simulação ativa aparece um aviso no topo com o botão para desativar.</p>
    </div>
    <section class="panel">
      <div class="switch-row">
        <label class="check" for="net-enabled"><input id="net-enabled" type="checkbox" role="switch"> <strong>Ativar simulação</strong></label>
        <p class="muted small">Leituras e escritas passam pelas regras abaixo antes de chegar ao Firestore.</p>
      </div>
      <form id="net-form" novalidate>
        <div class="row2">
          ${field('latencyMs', 'Latência fixa (ms)', 'type="number" min="0" max="30000" step="50" inputmode="numeric"')}
          ${field('jitterMs', 'Variação aleatória (ms)', 'type="number" min="0" max="30000" step="50" inputmode="numeric"')}
        </div>
        <div class="row2">
          ${field('errorRate', 'Taxa de erro (%)', 'type="number" min="0" max="100" step="5" inputmode="numeric"')}
          <label class="field" for="f-errorCode"><span>Código do erro</span>
            <select id="f-errorCode" name="errorCode">${ERROR_CODES.map((c) => `<option value="${c}">${c}</option>`).join('')}</select>
          </label>
        </div>
        <fieldset class="field">
          <legend>Operações afetadas</legend>
          <label class="check"><input type="checkbox" name="reads"> Leituras (getDoc, getDocs, onSnapshot)</label>
          <label class="check"><input type="checkbox" name="writes"> Escritas (setDoc, addDoc, updateDoc, deleteDoc, commit)</label>
        </fieldset>
      </form>
    </section>
    <h2 class="section-title">Cenários</h2>
    <div class="row-actions">
      ${PRESETS.map(([label], i) => `<button class="btn btn-secondary" type="button" data-preset="${i}">${esc(label)}</button>`).join('')}
      <button class="btn btn-secondary" type="button" id="net-reset">Desativar e repor</button>
    </div>
    <h2 class="section-title">Contadores desta aba</h2>
    <div id="net-stats" class="stats"></div>
    <button class="btn btn-secondary" type="button" id="net-clear">Zerar contadores</button>`;

  const form = panel.querySelector('#net-form');
  const enabled = panel.querySelector('#net-enabled');
  const el = (n) => form.elements.namedItem(n);

  const fill = () => {
    const c = chaos.get();
    enabled.checked = c.enabled;
    el('latencyMs').value = c.latencyMs;
    el('jitterMs').value = c.jitterMs;
    el('errorRate').value = c.errorRate;
    el('errorCode').value = c.errorCode;
    el('reads').checked = c.reads;
    el('writes').checked = c.writes;
  };
  const drawStats = () => {
    const s = chaos.stats();
    panel.querySelector('#net-stats').innerHTML = stat('clock', 'Chamadas atrasadas', s.delayed) + stat('tag', 'Falhas injetadas', s.failed);
    enabled.checked = chaos.get().enabled;
  };
  const push = () => chaos.set({
    latencyMs: el('latencyMs').value, jitterMs: el('jitterMs').value, errorRate: el('errorRate').value,
    errorCode: el('errorCode').value, reads: el('reads').checked, writes: el('writes').checked,
  });

  fill();
  drawStats();
  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('input', push);
  form.addEventListener('change', push);
  enabled.addEventListener('change', () => chaos.set({ enabled: enabled.checked }));
  ctx.onCleanup(chaos.subscribe(drawStats));

  panel.addEventListener('click', (e) => {
    const p = e.target.closest('[data-preset]');
    if (p) { chaos.set({ ...PRESETS[Number(p.dataset.preset)][1], reads: true, writes: true, enabled: true }); fill(); return; }
    if (e.target.closest('#net-reset')) { chaos.reset(); fill(); return; }
    if (e.target.closest('#net-clear')) chaos.resetStats();
  });
}

/* ---------- Crash test ---------- */

const KIND_LABEL = {
  permissao: 'Permissão negada', firestore: 'Firestore', rede: 'Rede', erro: 'Erro JS', promise: 'Promise rejeitada', csp: 'CSP', log: 'Log',
};

const TESTS = [
  {
    label: 'Exceção não tratada', expect: ['erro'],
    desc: 'Lança um Error dentro de um setTimeout. O monitor deve registrar um Erro JS.',
    run: () => { setTimeout(() => { throw new Error('Crash test: exceção não tratada'); }, 0); },
  },
  {
    label: 'Promessa rejeitada sem catch', expect: ['promise'],
    desc: 'Cria uma Promise rejeitada que ninguém trata (unhandledrejection).',
    run: () => { Promise.reject(new Error('Crash test: promessa rejeitada')); },
  },
  {
    label: 'Rejeição com permission-denied', expect: ['permissao'],
    desc: 'Promise rejeitada com code permission-denied. Deve cair em Permissão negada, não em Promise.',
    run: () => { Promise.reject(Object.assign(new Error('Crash test: permissão negada'), { code: 'permission-denied', name: 'FirebaseError' })); },
  },
  {
    label: 'Escrita negada pelas regras', expect: ['permissao'],
    desc: 'Tenta atualizar stores/crash_test, que não é loja mock. As regras negam e o erro passa por friendly().',
    run: async () => {
      try {
        await updateDoc(doc(db, 'stores', 'crash_test'), { name: 'Crash test' });
        return { message: 'A escrita não foi negada. Revise as regras.' };
      } catch (e) {
        return { message: friendly(e) };
      }
    },
  },
  {
    label: 'friendly() com unavailable', expect: ['firestore'],
    desc: 'Passa um erro unavailable por friendly() e mostra o aviso ao usuário, como em uma falha real.',
    run: () => {
      const message = friendly(Object.assign(new Error('Crash test: unavailable'), { code: 'unavailable', name: 'FirebaseError' }));
      toast(message, 'error');
      return { message };
    },
  },
  {
    label: 'Violação de CSP', expect: ['csp'],
    desc: 'Tenta carregar uma imagem por http://, bloqueada pela política de segurança.',
    run: () => { new Image().src = 'http://csp-test.invalid/x.png'; },
  },
];

let results = [];

async function execute(test) {
  const before = telemetry.entries().at(-1)?.id ?? 0;
  let message = '';
  try { message = (await test.run())?.message ?? ''; } catch (e) { message = friendly(e); }
  await new Promise((resolve) => setTimeout(resolve, 600));
  const hits = telemetry.entries().filter((e) => e.id > before && test.expect.includes(e.kind));
  results.unshift({ at: Date.now(), label: test.label, expect: test.expect, hits: hits.length, message });
  results = results.slice(0, 30);
}

export function tabTestes(panel, ctx) {
  panel.innerHTML = `
    <div class="page-head row">
      <div><h1>Crash test</h1><p class="muted">Dispara falhas reais nesta aba e confere se o monitor as registrou com o tipo esperado. O resultado vem da telemetria, não de um valor fixo.</p></div>
      <button class="btn btn-primary" type="button" id="run-all">Executar todos</button>
    </div>
    <section class="panel" id="tests">
      ${TESTS.map((t, i) => `
        <div class="test-row">
          <div><strong>${esc(t.label)}</strong><p class="muted small">${esc(t.desc)}</p></div>
          <button class="btn btn-secondary" type="button" data-test="${i}">Disparar</button>
        </div>`).join('')}
    </section>
    <h2 class="section-title">Resultados</h2>
    <div id="results" class="table-wrap"></div>`;

  const draw = () => {
    panel.querySelector('#results').innerHTML = results.length
      ? `<table><thead><tr><th>Hora</th><th>Teste</th><th>Esperado</th><th>Monitor</th><th>Retorno do friendly()</th></tr></thead><tbody>${results.map((r) => `
        <tr>
          <td class="num">${esc(new Date(r.at).toLocaleTimeString('pt-BR'))}</td>
          <td>${esc(r.label)}</td>
          <td>${esc(r.expect.map((k) => KIND_LABEL[k] ?? k).join(', '))}</td>
          <td>${r.hits ? `Capturado (${r.hits})` : '<span class="flag">Não capturado</span>'}</td>
          <td>${esc(r.message || '-')}</td>
        </tr>`).join('')}</tbody></table>`
      : '<p class="empty muted">Nenhum teste executado.</p>';
  };
  draw();

  let alive = true;
  ctx.onCleanup(() => { alive = false; });
  const busy = new Set();
  const go = async (btns, tests) => {
    btns.forEach((b) => { b.disabled = true; });
    try {
      for (const t of tests) await execute(t);
    } catch (e) {
      toast(friendly(e), 'error');
    } finally {
      btns.forEach((b) => { b.disabled = false; });
      if (alive) draw();
    }
  };

  panel.addEventListener('click', (e) => {
    const one = e.target.closest('[data-test]');
    if (one && !busy.has(one)) go([one], [TESTS[Number(one.dataset.test)]]);
    const all = e.target.closest('#run-all');
    if (all) go([all, ...panel.querySelectorAll('[data-test]')], TESTS);
  });
}