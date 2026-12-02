// Aba "Perguntas" do painel do lojista: responde as dúvidas feitas nas páginas dos produtos.
import { db } from '../firebase.js';
import { collection, doc, updateDoc, deleteDoc, onSnapshot, serverTimestamp } from '../sdk.js';
import { session } from '../state.js';
import { esc, fmtDate, toast, friendly } from '../util.js';

export function tabPerguntas(panel, ctx) {
  const sid = session.store.id;
  const col = collection(db, 'stores', sid, 'questions');
  const drafts = new Map(); // rascunhos sobrevivem aos redesenhos em tempo real
  let items = [];

  panel.innerHTML = `
    <div class="page-head"><h1>Perguntas dos clientes</h1><p class="muted">As respostas aparecem na página do produto, para todos os clientes.</p></div>
    <div id="qs"><p class="loading">Carregando perguntas...</p></div>`;

  const draw = () => {
    const pending = items.filter((q) => !q.answer);
    const answered = items.filter((q) => q.answer);
    const card = (q) => `
      <article class="panel qa-admin" data-id="${esc(q.id)}">
        <p class="muted small">${esc(q.productName)} · ${esc(q.authorName)} · ${esc(fmtDate(q.createdAt))}</p>
        <p><strong>${esc(q.text)}</strong></p>
        <form class="qa-answer" novalidate>
          <label class="field" for="a-${esc(q.id)}"><span>${q.answer ? 'Resposta publicada' : 'Sua resposta'}</span>
            <textarea id="a-${esc(q.id)}" name="answer" rows="2" maxlength="500" required>${esc(drafts.get(q.id) ?? q.answer ?? '')}</textarea>
          </label>
          <div class="actions">
            <button type="button" class="btn btn-secondary btn-small" data-del>Excluir pergunta</button>
            <button class="btn btn-primary btn-small" type="submit">${q.answer ? 'Atualizar resposta' : 'Responder'}</button>
          </div>
        </form>
      </article>`;
    panel.querySelector('#qs').innerHTML = items.length
      ? `${pending.length ? `<h2>Aguardando resposta (${pending.length})</h2>${pending.map(card).join('')}` : '<p class="muted">Nenhuma pergunta pendente.</p>'}
         ${answered.length ? `<h2 class="section-title">Respondidas</h2>${answered.map(card).join('')}` : ''}`
      : '<p class="empty muted">Nenhuma pergunta recebida ainda.</p>';
  };

  ctx.onCleanup(onSnapshot(col, (snap) => {
    if (!ctx.isCurrent()) return;
    items = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.createdAt?.toMillis?.() ?? Infinity) - (a.createdAt?.toMillis?.() ?? Infinity));
    draw();
  }, (e) => { console.error(e); toast('Falha ao carregar as perguntas.', 'error'); }));

  panel.addEventListener('input', (e) => {
    const ta = e.target.closest('textarea[name=answer]');
    if (ta) drafts.set(ta.closest('[data-id]').dataset.id, ta.value);
  });

  panel.addEventListener('submit', async (e) => {
    const form = e.target.closest('.qa-answer');
    if (!form) return;
    e.preventDefault();
    const id = form.closest('[data-id]').dataset.id;
    const answer = form.elements.answer.value.trim();
    if (!answer) { toast('Escreva a resposta.', 'error'); return; }
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      await updateDoc(doc(col, id), { answer, answeredAt: serverTimestamp() });
      drafts.delete(id);
      toast('Resposta publicada.');
    } catch (ex) {
      toast(friendly(ex), 'error');
    } finally {
      btn.disabled = false;
    }
  });

  panel.addEventListener('click', async (e) => {
    const del = e.target.closest('[data-del]');
    if (!del || !confirm('Excluir esta pergunta? Esta ação não pode ser desfeita.')) return;
    try { await deleteDoc(doc(col, del.closest('[data-id]').dataset.id)); toast('Pergunta excluída.'); } catch (ex) { toast(friendly(ex), 'error'); }
  });
}