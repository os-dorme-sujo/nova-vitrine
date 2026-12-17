// Conversão offline de um export normalizado e reconciliado. Sem credenciais e sem rede.
import { readFile, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';

function requireValid(ok, reason) {
    if (!ok) throw new Error(reason);
}

export function prepare(input) {
    const { accounts, stores, orders, wishlist, reviews, questions } = input;
    requireValid([accounts, stores, orders, wishlist, reviews, questions].every(Array.isArray), 'Coleções ausentes.');
    const users = new Map();
    const shops = new Map();
    const inventory = new Map();
    const seen = new Set();
    const data = { accounts: [], stores: [], products: [], combos: [], coupons: [], orders: [], wishlist: [], reviews: [], questions: [] };
    const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
    const mapped = (map, key) => {
        requireValid(map.has(key), 'Referência sem correspondência.');
        return map.get(key);
    };
    const add = (map, legacy, id) => {
        requireValid(typeof legacy === 'string' && legacy.length && !map.has(legacy), 'Identificador ausente ou duplicado.');
        map.set(legacy, id);
    };
    const productId = (store, id) => mapped(mapped(inventory,store).products, id);
    for (const a of accounts) {
        requireValid(uuid.test(a.supabaseId) && !seen.has(a.supabaseId.toLowerCase()) && a.verified === true &&
            typeof a.authEmail === 'string' && a.authEmail.includes('@'), 'Identidade não conciliada.');
        seen.add(a.supabaseId.toLowerCase());
        add(users, a.uid, a.supabaseId);
        data.accounts.push({ id:a.supabaseId, email:a.authEmail.trim().toLowerCase(), phone:a.phone, address:a.address, cep:a.cep });
    }
    for (const shop of stores) {
        requireValid(shop.ownerId === shop.id && !shop.id.startsWith('mock_') && shop.document, 'Titular de loja não conciliado.');
        const store = randomUUID();
        add(shops,shop.id,store);
        const products = new Map(), combos = new Map();
        inventory.set(shop.id,{products,combos});
        data.stores.push({
            id:store, owner:mapped(users,shop.ownerId), document:shop.document, name:shop.name,
            style:shop.style, description:shop.description, phone:shop.phone, address:shop.address, cep:shop.cep, city:shop.city,
            hours:shop.hours, logo:shop.logo, pixKey:shop.pixKey, active:shop.active,
        });
        for (const p of shop.products) {
            const id = randomUUID();
            add(products,p.id,id);
            data.products.push({ store, id, name:p.name, description:p.description, category:p.category,
                price:p.price, promoPrice:p.promoPrice, stock:p.stock, thumb:p.thumb, images:p.images, active:p.active });
        }
        for (const c of shop.combos) {
            const id = randomUUID();
            add(combos,c.id,id);
            const ids = c.productIds.map(k => mapped(products,k));
            requireValid(new Set(ids).size === ids.length,'Combo duplicado.');
            data.combos.push({ store, id, name:c.name, description:c.description, image:c.image, price:c.price,
                productIds:ids, active:c.active });
        }
        for (const c of shop.coupons) data.coupons.push({ store, code:c.code, type:c.type, value:c.value,
            maxPerCustomer:c.maxPerCustomer, minOrder:c.minOrder, expiresAt:c.expiresAt, active:c.active });
    }
    const purchases = new Map();
    for (const o of orders) {
        requireValid(o.reconciled === true && ['cancelado','entregue'].includes(o.status),
            'Concilie os pedidos em aberto e confira os valores antes de migrar.');
        const shop = mapped(inventory,o.storeId);
        const buyer = mapped(users,o.customerId);
        const store = mapped(shops,o.storeId);
        const allocation = {};
        let subtotal = 0;
        const items = o.items.map(i => {
            requireValid(['product','combo'].includes(i.kind) && Number.isInteger(i.qty) && i.qty >= 1 && i.qty <= 99
                && Number.isInteger(i.unitPrice) && i.unitPrice > 0 && i.unitPrice <= 999999999
                && typeof i.name === 'string' && i.name.trim() && i.name.length <= 120,'Item inválido.');
            const id = mapped(i.kind === 'product' ? shop.products : shop.combos, i.id);
            if (i.kind === 'product') allocation[id] = i.qty;
            subtotal += i.qty * i.unitPrice;
            return { id, kind:i.kind, name:i.name, qty:i.qty, unitPrice:i.unitPrice };
        });
        requireValid(items.length > 0 && items.length <= 50 && subtotal === o.subtotal && Number.isInteger(o.discount)
            && o.total === subtotal - o.discount && o.total >= 0 && o.discount >= 0, 'Totais não conciliados.');
        const { name, phone, address, cep } = o.customer;
        requireValid(typeof name === 'string' && name.trim().length >= 3 && name.length <= 100 &&
            typeof address === 'string' && address.trim().length >= 8 && address.length <= 200 &&
            /^[0-9]{10,11}$/.test(phone) && /^([0-9]{8})?$/.test(cep ?? '') &&
            /^[A-Z0-9]{3,20}$/.test(o.couponCode ?? 'NONE'), 'Dados de entrega ou cupom inválidos.');
        const id = randomUUID();
        add(purchases,o.id,{ buyer,store,allocation,status:o.status });
        data.orders.push({ id, store, buyer, customer:{name,phone,address,cep}, items, subtotal, discount:o.discount,
            status:o.status, couponCode:o.couponCode, note:o.note, allocation, created:o.createdAt, updated:o.updatedAt });
    }
    for (const w of wishlist) data.wishlist.push({ user:mapped(users,w.uid),store:mapped(shops,w.storeId),
        product:productId(w.storeId,w.productId) });
    for (const r of reviews) {
        const purchase = mapped(purchases,r.orderId);
        const product = productId(r.storeId,r.productId);
        requireValid(purchase.buyer === mapped(users,r.uid) && purchase.store === mapped(shops,r.storeId) &&
            purchase.status === 'entregue' && purchase.allocation[product], 'Avaliação sem compra entregue.');
        data.reviews.push({ author:purchase.buyer,store:purchase.store,product,rating:r.rating,comment:r.comment,created:r.createdAt });
    }
    for (const q of questions) data.questions.push({ author:mapped(users,q.authorId),store:mapped(shops,q.storeId),
        product:productId(q.storeId,q.productId),text:q.text,answer:q.answer,created:q.createdAt,answered:q.answeredAt });
    return data;
}

export async function migration(input) {
    const template = await readFile(new URL('./legacy.sql',import.meta.url), 'utf8');
    // Uma única constante hexadecimal. Nenhum texto do export vira código SQL.
    const hex = Buffer.from(JSON.stringify(prepare(input))).toString('hex');
    return template.replace('__DATA__',hex);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    try {
        const sql = await migration(JSON.parse(await readFile('private-data/legacy.json','utf8')));
        await writeFile('private-data/import.sql',sql,{flag:'wx',mode:0o600});
        console.info('Arquivo privado preparado. Revise e ensaie em homologação.');
    } catch (error) {
        console.error(error.constructor === Error && !error.code ? error.message : 'Falha ao processar o export privado. Verifique o formato e o destino.');
        process.exitCode = 1;
    }
}
