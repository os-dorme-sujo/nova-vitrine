import { db, auth } from '../firebase.js';
import { collection, doc, getDoc, getDocs, writeBatch, serverTimestamp, Timestamp } from '../sdk.js';
import { effPrice, UserError } from '../util.js';

// [nome, categoria, preço, promoção, estoque]. Valores em centavos; há itens esgotados e com estoque baixo de propósito.
const CATALOG = [
  ['Camiseta Básica Algodão', 'Camisetas', 7990, 0, 40],
  ['Camiseta Estampada', 'Camisetas', 8990, 6990, 25],
  ['Regata Dry Fit', 'Camisetas', 5990, 0, 0],
  ['Polo Piquet', 'Camisas', 12990, 0, 18],
  ['Camisa Social Slim', 'Camisas', 19990, 16990, 10],
  ['Camisa Linho Manga Longa', 'Camisas', 22990, 0, 6],
  ['Calça Jeans Reta', 'Calças', 18990, 15990, 22],
  ['Calça Alfaiataria', 'Calças', 24990, 0, 9],
  ['Calça Jogger', 'Calças', 15990, 0, 30],
  ['Bermuda Sarja', 'Bermudas', 11990, 0, 15],
  ['Bermuda Moletom', 'Bermudas', 9990, 7990, 3],
  ['Jaqueta Jeans', 'Jaquetas', 29990, 0, 7],
  ['Jaqueta Corta-Vento', 'Jaquetas', 24990, 0, 0],
  ['Moletom Canguru', 'Moletons', 21990, 17990, 14],
  ['Vestido Midi Floral', 'Vestidos', 25990, 0, 11],
  ['Saia Plissada', 'Saias', 17990, 0, 8],
  ['Tênis Casual Branco', 'Calçados', 29990, 0, 12],
  ['Sandália Rasteira', 'Calçados', 13990, 0, 20],
  ['Cinto de Couro', 'Acessórios', 6990, 0, 35],
  ['Boné Aba Curva', 'Acessórios', 4990, 3990, 50],
];

// [nome, descrição, índice do produto A, índice do produto B]. O preço do combo é 10% abaixo da soma.
const COMBOS = [
  ['Look Casual', 'Camiseta básica com calça jeans reta.', 0, 6],
  ['Look Social', 'Camisa social slim com calça de alfaiataria.', 4, 7],
  ['Look Verão', 'Camiseta estampada com bermuda de sarja.', 1, 9],
];

const COUPONS = [
  { code: 'BOASVINDAS10', type: 'percent', value: 10, maxPerCustomer: 1, minOrder: 0, days: 0 },
  { code: 'FRETE20', type: 'fixed', value: 2000, maxPerCustomer: 3, minOrder: 10000, days: 0 },
  { code: 'VIP15', type: 'percent', value: 15, maxPerCustomer: 2, minOrder: 20000, days: 30 },
];

const CUSTOMERS = ['Ana Souza', 'Bruno Lima', 'Carla Mendes', 'Diego Rocha', 'Elaine Costa', 'Felipe Alves', 'Gabriela Nunes', 'Henrique Dias'];
const STYLES = ['Masculina', 'Feminina', 'Ambos'];
const pick = (list) => list[Math.floor(Math.random() * list.length)];

// Pedidos de teste usam o uid do dev como cliente (as regras exigem customerId == auth.uid).
function addOrders(batch, store, products, count) {
  const sellable = products.filter((p) => p.active !== false && (p.stock ?? 0) > 0);
  if (!sellable.length) throw new UserError('Esta loja não tem produtos em estoque para gerar pedidos.');
  const uid = auth.currentUser.uid;
  for (let n = 0; n < count; n += 1) {
    const items = [...sellable].sort(() => Math.random() - 0.5).slice(0, 1 + Math.floor(Math.random() * 3)).map((p) => ({
      kind: 'product', id: p.id, name: p.name, qty: 1 + Math.floor(Math.random() * 2), unitPrice: effPrice(p),
    }));
    const subtotal = items.reduce((s, i) => s + i.unitPrice * i.qty, 0);
    batch.set(doc(collection(db, 'orders')), {
      storeId: store.id, storeName: store.name, customerId: uid,
      customer: { name: `[MOCK] ${pick(CUSTOMERS)}`, phone: '11912345678', address: 'Rua das Flores, 100, Centro, São Paulo - SP' },
      items, subtotal, discount: 0, total: subtotal, couponCode: null, note: '', status: 'pendente',
      createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    });
  }
}

export async function seedMockStore() {
  const id = `mock_${Date.now().toString(36)}`;
  const name = `[MOCK] Atelier ${id.slice(-4).toUpperCase()}`;
  const now = serverTimestamp();
  const batch = writeBatch(db);

  batch.set(doc(db, 'stores', id), {
    name, style: pick(STYLES), description: 'Loja de teste gerada pelo painel dev.',
    address: 'Rua das Flores, 100, Centro, São Paulo - SP', phone: '11912345678',
    hours: 'Seg a Sex 09h às 18h, Sáb 09h às 13h', logo: '', ownerId: id, active: true, createdAt: now,
  });

  const products = CATALOG.map(([pname, category, price, promoPrice, stock]) => {
    const ref = doc(collection(db, 'stores', id, 'products'));
    const data = {
      name: pname, description: `${pname} de teste para validar vitrine, carrinho e checkout.`,
      category, price, promoPrice, stock, images: [], thumb: '', active: true,
    };
    batch.set(ref, { ...data, createdAt: now, updatedAt: now });
    return { id: ref.id, ...data };
  });

  COMBOS.forEach(([cname, description, a, b]) => {
    const sum = effPrice(products[a]) + effPrice(products[b]);
    batch.set(doc(collection(db, 'stores', id, 'combos')), {
      name: cname, description, image: '', price: Math.round(sum * 0.9),
      productIds: [products[a].id, products[b].id], active: true, createdAt: now, updatedAt: now,
    });
  });

  COUPONS.forEach(({ code, type, value, maxPerCustomer, minOrder, days }) => {
    batch.set(doc(db, 'stores', id, 'coupons', code), {
      code, type, value, maxPerCustomer, minOrder,
      expiresAt: days ? Timestamp.fromDate(new Date(Date.now() + days * 86_400_000)) : null,
      active: true, createdAt: now, updatedAt: now,
    });
  });

  addOrders(batch, { id, name }, products, 6);
  await batch.commit();
  return { id, name };
}

export async function seedMockOrders(storeId, count = 5) {
  if (!storeId.startsWith('mock_')) throw new UserError('Pedidos de teste só podem ser gerados em lojas mock.');
  const [storeSnap, productSnap] = await Promise.all([
    getDoc(doc(db, 'stores', storeId)),
    getDocs(collection(db, 'stores', storeId, 'products')),
  ]);
  if (!storeSnap.exists()) throw new UserError('Loja não encontrada.');
  const batch = writeBatch(db);
  addOrders(batch, { id: storeId, name: storeSnap.data().name }, productSnap.docs.map((d) => ({ id: d.id, ...d.data() })), count);
  await batch.commit();
  return count;
}