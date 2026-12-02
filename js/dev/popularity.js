import { db } from '../firebase.js';
import { doc, setDoc, serverTimestamp } from '../sdk.js';
import { esc, icon, toast, friendly, UserError } from '../util.js';
import { loadRankingData, computeRankScores, syncRanking, REVIEW_LIMIT } from './ranking.js';

const stat = (ico, label, value) =>
  `<div class="stat"><span class="stat-icon">${icon(ico)}</span><div><span class="stat-label">${label}</span><strong>${esc(value)}</strong></div></div>`;
const avg = (n) => n.toFixed(1).replace('.', ',');

export function tabPopularidade(panel, ctx, dev) {
  let rows = [];
  let info = { reviewsRead: 0, partial: false, salesFailed: 0 };
  let term = '';
  const drafts = new Map(); // edições em andamento sobrevivem aos redesenhos

  panel.innerHTML = `
    <div class="page-head row">
      <div><h1>Popularidade</h1>
        <p class="muted">Score interno de 0 a 100 por loja, guardado em dev_popularity (só devs leem). Clientes e lojistas recebem apenas a ordem das lojas, nunca o número.</p></div>
      <div class="row-actions">
        <button class="btn btn-secondary" type="button" id="reload">Atualizar</button>
        <button class="btn btn-primary" type="button" id="sync">Recalcular e sincronizar</button>
      </div>
    </div>
    <div id="pop-stats" class="stats"></div>
    <p id="pop-warn" class="flag" hidden></p>
    <div class="toolbar"><label class="field search"><span class="sr-only">Buscar loja</span><input id="q" type="search" placeholder="Buscar por loja ou cidade"></label></div>
    <div id="pop-table" class="table-wrap"><p class="loading">Carregando lojas, vendas e avaliações...</p></div>
    <section class="panel pop-note">
      <h2>Como funciona</h2>
      <p class="muted small"><strong>Score automático:</strong> 80% qualidade (média das avaliações da loja com peso 60% e dos produtos com 40%, puxadas para 50 conforme o volume de avaliações) e 20% atividade (vendas concluídas, ou seja, pedidos entregues). Loja sem avaliações e sem vendas fica em 50. No modo Manual o valor fica travado e o recálculo não o altera.</p>
      <p class="muted small"><strong>Ordem pública (rankScore):</strong> as lojas são ordenadas por 1) score, 2) vendas concluídas, 3) total de avaliações e 4) nome. A melhor loja recebe o maior rankScore. Só essa posição vai para o documento público, então ninguém consegue recuperar o score, as vendas ou o modo a partir dela. Ela só muda quando você sincroniza, porque não há servidor recalculando em segundo plano.</p>
    </section>`;

  const draw = () => {
    const scores = computeRankScores(rows);
    const pending = rows.filter((r) => r.storedScore !== scores.get(r.id) || r.legacyRank).length;
    panel.querySelector('#pop-stats').innerHTML = stat('store', 'Lojas', rows.length)
      + stat('shield', 'Em modo manual', rows.filter((r) => r.mode === 'manual').length)
      + stat('clock', 'Ordens pendentes', pending)
      + stat('orders', 'Vendas concluídas', rows.reduce((s, r) => s + r.sales, 0))
      + stat('tag', 'Avaliações lidas', info.reviewsRead);

    const warns = [];
    if (info.partial) warns.push(`Leitura limitada a ${REVIEW_LIMIT} avaliações por tipo: as médias podem estar incompletas.`);
    if (info.salesFailed) warns.push(`Não foi possível contar as vendas de ${info.salesFailed} loja(s). A sincronização fica bloqueada para não gravar uma ordem errada. Use Atualizar.`);
    const warn = panel.querySelector('#pop-warn');
    warn.hidden = !warns.length;
    warn.textContent = warns.join(' ');
    panel.querySelector('#sync').disabled = info.salesFailed > 0;

    const t = term.trim().toLowerCase();
    const shown = rows
      .filter((r) => !t || r.name.toLowerCase().includes(t) || r.id.toLowerCase().includes(t) || r.city.toLowerCase().includes(t))
      .sort((a, b) => scores.get(b.id) - scores.get(a.id));
    panel.querySelector('#pop-table').innerHTML = shown.length
      ? `<table><thead><tr><th>Loja</th><th>Cidade</th><th>Vendas</th><th>Avaliações</th><th>Score</th><th>Modo</th><th>rankScore</th><th></th></tr></thead><tbody>${shown.map((r) => {
        const d = drafts.get(r.id);
        const mode = d?.mode ?? r.mode;
        const score = mode === 'auto' ? r.auto : (d?.score ?? r.stored ?? r.auto);
        const next = scores.get(r.id);
        const stale = r.storedScore !== next || r.legacyRank;
        return `<tr data-id="${esc(r.id)}">
          <td><strong>${esc(r.name)}</strong>${r.active ? '' : ' <span class="muted small">(oculta)</span>'}${r.mock ? ' <span class="muted small">Mock</span>' : ''}<br><span class="muted small mono">${esc(r.id)}</span></td>
          <td>${r.city ? esc(r.city) : '<span class="muted">-</span>'}</td>
          <td class="num">${r.sales}</td>
          <td class="num">Total ${r.reviewsTotal}<br><span class="muted small">Loja ${avg(r.storeAvg)} (${r.storeCount})<br>Produtos ${avg(r.prodAvg)} (${r.prodCount})</span></td>
          <td><input class="pop-input" type="number" min="0" max="100" step="1" inputmode="numeric" data-score aria-label="Score de ${esc(r.name)}" value="${esc(score)}" ${mode === 'auto' ? 'disabled' : ''}>${mode === 'manual' ? `<br><span class="muted small">Automático: ${r.auto}</span>` : ''}</td>
          <td><select class="pop-mode" data-mode aria-label="Modo de ${esc(r.name)}"><option value="auto"${mode === 'auto' ? ' selected' : ''}>Automático</option><option value="manual"${mode === 'manual' ? ' selected' : ''}>Manual</option></select></td>
          <td class="num">${r.storedScore ?? '-'}${stale ? `<br><span class="flag small">novo: ${next}</span>` : ''}</td>
          <td><button class="btn btn-secondary btn-small" type="button" data-save>Salvar</button></td>
        </tr>`;
      }).join('')}</tbody></table>`
      : '<p class="empty muted">Nenhuma loja encontrada.</p>';
  };

  const run = async (btn, fn) => {
    btn.disabled = true;
    try { await fn(); } catch (e) { toast(friendly(e), 'error'); } finally { btn.disabled = false; }
  };

  const load = async () => {
    try {
      const data = await loadRankingData();
      if (!ctx.isCurrent()) return;
      rows = data.rows;
      info = { reviewsRead: data.reviewsRead, partial: data.partial, salesFailed: data.salesFailed };
      drafts.clear();
      draw();
    } catch (e) {
      console.error('Falha ao carregar o ranqueamento', e);
      if (ctx.isCurrent()) panel.querySelector('#pop-table').innerHTML = '<p class="muted">Não foi possível carregar. Confirme que as regras novas foram publicadas.</p>';
    }
  };

  const save = async (id) => {
    if (info.salesFailed) throw new UserError('As vendas não foram carregadas. Use Atualizar antes de salvar.');
    const r = rows.find((x) => x.id === id);
    if (!r) return;
    const d = drafts.get(id) ?? {};
    const mode = d.mode ?? r.mode;
    const score = mode === 'auto' ? r.auto : Number(d.score ?? r.stored ?? r.auto);
    if (!Number.isInteger(score) || score < 0 || score > 100) throw new UserError('O score deve ser um inteiro de 0 a 100.');
    await setDoc(doc(db, 'dev_popularity', id), { popularity: score, mode, updatedAt: serverTimestamp(), updatedBy: dev.name });
    Object.assign(r, { mode, stored: score });
    drafts.delete(id);
    const { writes } = await syncRanking(rows, dev.name);
    toast(`Salvo. ${writes} ${writes === 1 ? 'gravação' : 'gravações'} de sincronização.`);
    if (ctx.isCurrent()) draw();
  };

  panel.querySelector('#q').addEventListener('input', (e) => { term = e.target.value; draw(); });
  panel.addEventListener('input', (e) => {
    const input = e.target.closest('[data-score]');
    if (!input) return;
    const id = input.closest('tr').dataset.id;
    drafts.set(id, { ...drafts.get(id), score: input.value, mode: 'manual' });
  });
  panel.addEventListener('change', (e) => {
    const sel = e.target.closest('[data-mode]');
    if (!sel) return;
    const id = sel.closest('tr').dataset.id;
    drafts.set(id, { ...drafts.get(id), mode: sel.value });
    draw();
  });
  panel.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.id === 'reload') run(btn, load);
    else if (btn.id === 'sync') {
      run(btn, async () => {
        const { writes } = await syncRanking(rows, dev.name);
        toast(writes ? `${writes} ${writes === 1 ? 'gravação' : 'gravações'} de sincronização.` : 'Tudo já estava sincronizado.');
        if (ctx.isCurrent()) draw();
      });
    } else if (btn.dataset.save !== undefined) {
      run(btn, () => save(btn.closest('tr').dataset.id));
    }
  });

  load();
}