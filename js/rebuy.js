import { catalog } from './data.js';
import { cart, lineKey, session } from './state.js';
import { effPrice, safeImg, toast } from './util.js';

// Recompra: usa preço, imagem e estoque atuais (não os do pedido antigo) e pula o que saiu de venda.
export async function buyAgain(order) {
  const user = session.user;
  let added = 0;
  let skipped = 0;
  for (const it of order.items ?? []) {
    const isCombo = it.kind === 'combo';
    const item = await catalog(isCombo ? 'combos' : 'products', order.storeId, it.id);
    if (!item || item.active === false) { skipped += 1; continue; }

    let stock = 99;
    if (isCombo) {
      const parts = await Promise.all((item.productIds ?? []).map((pid) => catalog('products', order.storeId, pid)));
      if (parts.length < 2 || parts.some((p) => !p || p.active === false || !p.available)) { skipped += 1; continue; }
    } else {
      stock = item.available ? 99 : 0;
    }
    const line = { storeId: order.storeId, kind: it.kind, id: it.id };
    const inCart = cart.lines().find((l) => lineKey(l) === lineKey(line))?.qty ?? 0;
    const qty = Math.min(it.qty, stock - inCart);
    if (qty <= 0) { skipped += 1; continue; }
    const image = safeImg(isCombo ? item.image : item.thumb || item.images?.[0]);
    if (session.user !== user) return;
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
