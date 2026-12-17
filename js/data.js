import { supabase, checked } from './supabase.js';
import { UserError } from './util.js';

/**
 * @typedef {'products'|'combos'} CatalogTable
 * @typedef {{id:string, role:'owner'|'operator', name:string, version:number}} Membership
 * @typedef {'session'|'register'|'profile'|'create_store'|'store'|'inventory'|'product'|'combo'|'coupon'|
 *   'remove_product'|'remove_combo'|'remove_coupon'|'wish'|'unwish'|'review'|'remove_review'|'ask'|'answer'|
 *   'remove_question'|'quote'|'checkout'|'advance'|'dev_summary'|'dev_flags'|'dev_notes'|'dev_store'|'dev_auto'} Action
 */
const productFields = 'id,store_id,name,description,category,price,promo_price,available,thumb,active';
const storeFields = 'id,name,style,description,address,phone,cep,city,hours,logo,active,rank_score,version';
const row = (record) => record && Object.fromEntries(Object.entries(record)
    .map(([k, v]) => [k.replace(/_([a-z])/g, (_, c) => c.toUpperCase()), v]));
const many = async (query) => (await checked(query)).map(row);
const one = async (query) => row(await checked(query.maybeSingle()));

export const profile = () => one(supabase.from('profiles').select('id,name,birth_date,phone,address,cep'));
export const stores = (all = false) => {
    const query = supabase.from('stores').select(storeFields).order('rank_score', { ascending: false }).order('name');
    return many(all ? query : query.eq('active', true));
};
export const store = (id) => one(supabase.from('stores').select(storeFields).eq('id', id).eq('active', true));
/** @returns {Promise<Membership[]>} */
export async function memberships() {
    const links = await many(supabase.from('store_members').select('store_id,role').order('store_id'));
    if (!links.length) return [];
    const visible = await many(supabase.from('stores').select(storeFields).eq('active', true).in('id', links.map(l => l.storeId)));
    return visible.map(s => ({ ...s, role: links.find(l => l.storeId === s.id).role }));
}
export async function managedStore(id) {
    const [shop, link, payment] = await Promise.all([
        store(id),
        one(supabase.from('store_members').select('role').eq('store_id', id)),
        one(supabase.from('store_payments').select('pix_key').eq('store_id', id)),
    ]);
    if (!shop || !link) throw new UserError('Acesso à loja indisponível.');
    return { ...shop, ...link, ...payment };
}
/** @param {CatalogTable} name @param {string} [storeId] @param {string} [id] */
export function catalog(name, storeId, id) {
    if (!['products','combos'].includes(name)) throw new UserError('Catálogo inválido.');
    const fields = name === 'products' ? productFields + (id ? ',images' : '') : '*';
    let query = supabase.from(name).select(fields).eq('active', true);
    if (storeId) query = query.eq('store_id', storeId);
    return id ? one(query.eq('id', id)) : many(query.order('id').limit(storeId ? 1000 : 150));
}
export const productImages = (storeId, id) => one(supabase.from('products').select('images')
    .eq('store_id', storeId).eq('id', id));
export const favorites = () => many(supabase.from('wishlist').select('store_id,product_id').order('created_at', { ascending: false }));
export const readFlags = () => one(supabase.from('app_flags').select('coupons,combos,maintenance'));
export const orders = (id = null) => many(supabase.rpc('nv_orders', { p_store: id }));
export const reviews = (id, product) => many(supabase.rpc('nv_reviews', { p_store: id, p_product: product }));
export const canReview = (id, product) => checked(supabase.rpc('nv_can_review', { p_store: id, p_product: product }));
export const questions = (id, product = null) => many(supabase.rpc('nv_questions', { p_store: id, p_product: product }));

/** @param {CatalogTable|'coupons'} name @param {string} storeId */
export async function managedList(name, storeId) {
    if (!['products','combos','coupons'].includes(name)) throw new UserError('Lista inválida.');
    if (name === 'products') return (await command('inventory', { storeId })).map(row);
    const items = await many(supabase.from(name).select('*').eq('store_id', storeId));
    return name === 'coupons' ? items.map(c => ({ ...c, id: c.code })) : items;
}

const changes = new EventTarget();
/** @param {Action} action @param {Record<string, unknown>} data */
export async function command(action, data = {}) {
    const result = await checked(supabase.rpc('nv_command', { p_action: action, p_data: data }));
    if (result?.failure) throw new Error(result.failure);
    if (!['inventory', 'quote', 'dev_summary', 'session'].includes(action)) changes.dispatchEvent(new Event('change'));
    return result;
}

// Reconsulta ao gravar, ao retomar a aba e periodicamente. Sem cópia persistente das respostas.
/**
 * @template T
 * @param {() => Promise<T>} load
 * @param {(value:T) => void} draw
 * @param {(error:unknown) => void} [fail]
 * @returns {() => void}
 */
export function observe(load, draw, fail = () => {}) {
    let stopped = false;
    let last;
    let sequence = 0;
    const refresh = async () => {
        const current = ++sequence;
        try {
            const result = await load();
            if (stopped || sequence !== current) return;
            const signature = JSON.stringify(result);
            if (last !== signature) draw(result);
            last = signature;
        } catch (error) {
            if (stopped || sequence !== current) return;
            last = undefined;
            fail(error);
        }
    };
    const resume = () => { if (!document.hidden) refresh(); };
    const timer = setInterval(resume, 30000);
    changes.addEventListener('change', refresh);
    document.addEventListener('visibilitychange', resume);
    refresh();
    return () => {
        stopped = true;
        clearInterval(timer);
        changes.removeEventListener('change', refresh);
        document.removeEventListener('visibilitychange', resume);
    };
}
