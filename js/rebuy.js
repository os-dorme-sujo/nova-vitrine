import { db } from './firebase.js';
import { doc, getDoc } from './sdk.js';
import { cart, lineKey } from './state.js';
import { effPrice, safeImg, toast } from './util.js';

const read = (path) => getDoc(doc(db, ...path)).then((s) => (s.exists() ? { id: s.id, ...s.data() } : null)).catch(() => null);

// Recompra: usa preço, imagem e estoque atuais (não os do pedido antigo) e pula o que saiu de venda.
export async function buyAgain(order) {
  let added = 0;
  let skipped = 0;
  for (const it of order.items ?? []) {
    const isCombo = it.kind === 'combo';
    const item = await read(['stores', order.storeId, isCombo ? 'combos' : 'products', it.id]);
    if (!item || item.active === false) { skipped += 1; continue; }

    let stock = 99;
    if (isCombo) {
      const parts = await Promise.all((item.productIds ?? []).map((pid) => read(['stores', order.storeId, 'products', pid])));
      if (parts.length < 2 || parts.some((p) => !p || p.active === false || (p.stock ?? 0) <= 0)) { skipped += 1; continue; }
    } else {
      stock = Math.min(item.stock ?? 0, 99);
    }
    const line = { storeId: order.storeId, kind: it.kind, id: it.id };
    const inCart = cart.lines().find((l) => lineKey(l) === lineKey(line))?.qty ?? 0;
    const qty = Math.min(it.qty, stock - inCart);
    if (qty <= 0) { skipped += 1; continue; }
    const image = safeImg(isCombo ? item.image : item.thumb || item.images?.[0]);
    cart.add({
      ...line, storeName: order.storeName, name: item.name,
      image: image.length > 40_000 ? '' : image, price: isCombo ? item.price : effPrice(item), qty,
    });
    added += 1;
  }
  if (added) toast(`${added} ${added === 1 ? 'item adicionado' : 'itens adicionados'} ao carrinho${skipped ? `; ${skipped} indisponível(is)` : ''}.`);
  else toast('Nenhum item deste pedido está disponível agora.', 'error');
  return added;
}