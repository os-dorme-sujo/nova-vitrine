// Avaliações (stores/{sid}/reviews/{productId_uid}) e perguntas (stores/{sid}/questions/{id}) na página do produto.
import { auth, db } from '../firebase.js';
import {
  collection, doc, query, where, onSnapshot, getDocs, addDoc, setDoc, updateDoc, deleteDoc, serverTimestamp,
} from '../sdk.js';
import { session } from '../state.js';
import { esc, icon, fmtDate, toast, friendly, bindForm, UserError } from '../util.js';

const newest = (a, b) => (b.createdAt?.toMillis?.() ?? Infinity) - (a.createdAt?.toMillis?.() ?? Infinity);
const errorBox = '<p class="form-error" role="alert" tabindex="-1" hidden></p>';

function displayName() {
  const parts = String(session.profile?.name || auth.currentUser?.displayName || 'Cliente').trim().split(/\s+/);
  const name = parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.` : parts[0];
  return name.slice(0, 60);
}

export const starsHtml = (n) => `<span class="stars" role="img" aria-label="${n.toFixed(1).replace('.', ',')} de 5 estrelas">${
  [1, 2, 3, 4, 5].map((i) => `<span class="star${i <= Math.round(n) ? ' on' : ''}">${icon('star')}</span>`).join('')}</span>`;

/* ---------- Avaliações ---------- */

export function mountReviews(el, ctx, store, product) {
  if (!el) return;
  const uid = auth.currentUser.uid;
  const myId = `${product.id}_${uid}`;
  const col = collection(db, 'stores', store.id, 'reviews');
  let reviews = [];
  let orderId = null;
  let formKey = '';

  el.innerHTML = `
    <h2>Avaliações</h2>
    <div data-sum><p class="loading">Carregando avaliações...</p></div>
    <div data-form></div>
    <div data-list></div>`;
  const sumEl = el.querySelector('[data-sum]');
  const formEl = el.querySelector('[data-form]');
  const listEl = el.querySelector('[data-list]');

  const drawSummary = () => {
    if (!reviews.length) { sumEl.innerHTML = '<p class="muted">Este produto ainda não tem avaliações.</p>'; return; }
    const avg = reviews.reduce((s, r) => s + r.rating, 0) / reviews.length;
    const bars = [5, 4, 3, 2, 1].map((n) => {
      const c = reviews.filter((r) => r.rating === n).length;
      return `<div class="rev-bar"><span>${n} ${icon('star')}</span><i><b style="width:${Math.round((c / reviews.length) * 100)}%"></b></i><span>${c}</span></div>`;
    }).join('');
    sumEl.innerHTML = `
      <div class="rev-sum">
        <div class="rev-avg"><strong>${avg.toFixed(1).replace('.', ',')}</strong>${starsHtml(avg)}<span class="muted small">${reviews.length} ${reviews.length === 1 ? 'avaliação' : 'avaliações'}</span></div>
        <div class="rev-bars">${bars}</div>
      </div>`;
  };

  const drawList = () => {
    listEl.innerHTML = reviews.slice(0, 30).map((r) => `
      <article class="rev-item">
        <div class="rev-head">${starsHtml(r.rating)}<strong>${esc(r.authorName)}</strong><span class="muted small">${esc(fmtDate(r.updatedAt ?? r.createdAt))}</span></div>
        ${r.comment ? `<p class="desc">${esc(r.comment)}</p>` : ''}
      </article>`).join('');
  };

  const drawForm = () => {
    const mine = reviews.find((r) => r.id === myId);
    const key = JSON.stringify([!!orderId, mine?.rating, mine?.comment]);
    if (key === formKey) return;
    formKey = key;
    if (!mine && !orderId) {
      formEl.innerHTML = '<p class="muted small">Só clientes com pedido entregue deste produto podem avaliá-lo.</p>';
      return;
    }
    formEl.innerHTML = `
      <form class="panel rev-form" novalidate>
        <h3>${mine ? 'Sua avaliação' : 'Avalie este produto'}</h3>
        ${errorBox}
        <fieldset class="field"><legend>Sua nota</legend>
          <div class="rate-options">${[1, 2, 3, 4, 5].map((i) => `
            <label class="rate-opt"><input type="radio" name="rating" value="${i}"${mine?.rating === i ? ' checked' : ''}><span>${i} ${icon('star')}</span></label>`).join('')}
          </div>
        </fieldset>
        <label class="field"><span>Comentário (opcional)</span><textarea id="${ctx.preview ? 'preview-' : ''}rev-comment" name="comment" rows="3" maxlength="1000">${esc(mine?.comment ?? '')}</textarea></label>
        <div class="actions">
          ${mine ? '<button type="button" class="btn btn-secondary" data-del-review>Excluir avaliação</button>' : ''}
          <button class="btn btn-primary" type="submit">${mine ? 'Atualizar avaliação' : 'Publicar avaliação'}</button>
        </div>
      </form>`;
    bindForm(formEl.querySelector('form'), async (fd) => {
      const rating = Number(fd.get('rating'));
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new UserError('Escolha uma nota de 1 a 5.');
      const comment = String(fd.get('comment')).trim();
      if (mine) {
        await updateDoc(doc(col, myId), { rating, comment, updatedAt: serverTimestamp() });
      } else {
        await setDoc(doc(col, myId), {
          productId: product.id, rating, comment, authorName: displayName(), orderId,
          createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
        });
      }
      toast('Avaliação salva.');
    });
  };

  formEl.addEventListener('click', async (e) => {
    if (!e.target.closest('[data-del-review]') || !confirm('Excluir sua avaliação?')) return;
    try { await deleteDoc(doc(col, myId)); toast('Avaliação excluída.'); } catch (ex) { toast(friendly(ex), 'error'); }
  });

  ctx.onCleanup(onSnapshot(query(col, where('productId', '==', product.id)), (snap) => {
    if (!ctx.isCurrent()) return;
    reviews = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort(newest);
    drawSummary();
    drawList();
    drawForm();
  }, (e) => { console.error(e); sumEl.innerHTML = '<p class="muted">Não foi possível carregar as avaliações.</p>'; }));

  // Elegibilidade: pedido entregue desta loja que contenha o produto. As regras exigem um pedido entregue do próprio cliente.
  getDocs(query(collection(db, 'orders'), where('customerId', '==', uid))).then((snap) => {
    const hit = snap.docs.find((d) => {
      const o = d.data();
      return o.status === 'entregue' && o.storeId === store.id && (o.items ?? []).some((i) => i.kind === 'product' && i.id === product.id);
    });
    orderId = hit?.id ?? null;
    if (ctx.isCurrent()) drawForm();
  }).catch((e) => console.error('Falha ao verificar pedidos entregues', e));
}

/* ---------- Perguntas e respostas ---------- */

export function mountQuestions(el, ctx, store, product) {
  if (!el) return;
  const uid = auth.currentUser.uid;
  const col = collection(db, 'stores', store.id, 'questions');

  el.innerHTML = `
    <h2>Perguntas e respostas</h2>
    <form class="panel qa-form" novalidate>
      ${errorBox}
      <label class="field"><span>Tire uma dúvida diretamente com a loja</span>
        <textarea id="${ctx.preview ? 'preview-' : ''}qa-text" name="text" rows="2" maxlength="300" required minlength="5"></textarea>
      </label>
      <button class="btn btn-secondary" type="submit">Enviar pergunta</button>
    </form>
    <div data-qa-list><p class="loading">Carregando perguntas...</p></div>`;
  const listEl = el.querySelector('[data-qa-list]');

  bindForm(el.querySelector('form'), async (fd, form) => {
    const text = String(fd.get('text')).trim();
    if (text.length < 5) throw new UserError('Escreva a pergunta com pelo menos 5 caracteres.');
    await addDoc(col, {
      productId: product.id, productName: product.name, text, authorId: uid, authorName: displayName(), createdAt: serverTimestamp(),
    });
    form.reset();
    toast('Pergunta enviada. A resposta da loja aparece aqui.');
  });

  listEl.addEventListener('click', async (e) => {
    const del = e.target.closest('[data-del-q]');
    if (!del || !confirm('Excluir sua pergunta?')) return;
    try { await deleteDoc(doc(col, del.dataset.delQ)); } catch (ex) { toast(friendly(ex), 'error'); }
  });

  ctx.onCleanup(onSnapshot(query(col, where('productId', '==', product.id)), (snap) => {
    if (!ctx.isCurrent()) return;
    const qs = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort(newest).slice(0, 20);
    listEl.innerHTML = qs.length ? qs.map((q) => `
      <article class="qa-item">
        <p><strong>Pergunta:</strong> ${esc(q.text)}</p>
        <p class="muted small">${esc(q.authorName)} · ${esc(fmtDate(q.createdAt))}</p>
        ${q.answer
          ? `<p class="qa-a"><strong>Resposta da loja:</strong> ${esc(q.answer)}<br><span class="muted small">${esc(fmtDate(q.answeredAt))}</span></p>`
          : '<p class="muted small">Aguardando resposta da loja.</p>'}
        ${q.authorId === uid ? `<button type="button" class="linkbtn" data-del-q="${esc(q.id)}">Excluir minha pergunta</button>` : ''}
      </article>`).join('') : '<p class="muted">Nenhuma pergunta ainda. Seja o primeiro a perguntar.</p>';
  }, (e) => { console.error(e); listEl.innerHTML = '<p class="muted">Não foi possível carregar as perguntas.</p>'; }));
}
