import { db } from '../firebase.js';
import { doc, getDoc } from '../sdk.js';
import { session } from '../state.js';
import { go } from '../router.js';
import { esc, UserError } from '../util.js';

let mirror = null; // { previous }: loja que a sessão tinha antes de assumir outra

function showBanner(name) {
  let el = document.getElementById('mirror-banner');
  if (!el) {
    el = document.createElement('div');
    el.id = 'mirror-banner';
    el.className = 'update-banner';
    el.setAttribute('role', 'status');
    el.addEventListener('click', (e) => { if (e.target.closest('[data-exit]')) stopMirror(); });
    document.body.append(el);
  }
  el.innerHTML = `<span>Modo espelho (leitura): ${esc(name)}</span><button type="button" class="btn btn-secondary btn-small" data-exit>Sair do espelho</button>`;
  document.body.classList.add('has-update');
}

export function stopMirror(redirect = true) {
  if (mirror) { session.store = mirror.previous; mirror = null; }
  document.getElementById('mirror-banner')?.remove();
  if (document.getElementById('update-banner')?.hidden !== false) document.body.classList.remove('has-update');
  if (redirect) go('dev-painel/lojas');
}

// Só troca session.store no cliente. As regras continuam tratando o dev como dev:
// leitura de lojas e pedidos liberada, escrita em loja real negada.
export async function assume(storeId) {
  const snap = await getDoc(doc(db, 'stores', storeId));
  if (!snap.exists()) throw new UserError('Loja não encontrada.');
  if (!mirror) mirror = { previous: session.store };
  session.store = { id: snap.id, ...snap.data() };
  showBanner(session.store.name);
  go('admin/resumo');
}