import test from 'node:test';
import assert from 'node:assert/strict';
import { database } from './db.mjs';
import { migration, prepare } from '../scripts/legacy.mjs';

test('importação de identidades e histórico reconciliado em banco descartável', async t => {
    const db = await database();
    t.after(() => db.close());
    const accounts = ['a','b'].map(uid => ({
        uid, supabaseId:crypto.randomUUID(), verified:true, authEmail:uid + '@example.org',
    }));
    for (const a of accounts) {
        await db.query('insert into auth.users(id,email) values($1,$2)',[a.supabaseId,a.authEmail]);
        await db.query("insert into public.profiles(id,name,birth_date,guardian_consent,terms_version) values($1,'Teste','1990-01-01',false,'2026-12-17')",[a.supabaseId]);
    }
    const products = ['a','b'].map(id => ({
        id, name:"Peça d'água", price:100, description:'Descrição', category:'Moda', active:true, stock:10, images:[],
    }));
    const createdAt = '2026-01-02T12:00:00Z';
    const data = {
        accounts,
        stores:[{ id:'a',ownerId:'a', name:'Loja', document:'52998224725', style:'Ambos',active:true,products,
            combos:[{ id:'c',name:'Conjunto',description:'Duas peças',price:150,active:true,productIds:['a','b'] }],
            coupons:[{ code:'COD',type:'fixed',value:5,maxPerCustomer:1,active:true }] }],
        orders:[{ id:'order',storeId:'a', customerId:'b', customer:{name:'Cliente',address:'Rua Exemplo',phone:'11999999999'},
            items:[{kind:'product',id:'a',qty:1,name:'Peça',unitPrice:100}],subtotal:100,discount:5,total:95,
            status:'entregue',couponCode:'COD',createdAt,reconciled:true }],
        wishlist:[{uid:'b',storeId:'a',productId:'b'}],
        reviews:[{ uid:'b',orderId:'order',storeId:'a',productId:'a',rating:5,createdAt }],
        questions:[{authorId:'b',storeId:'a',productId:'a',text:'Pergunta?',createdAt}],
    };
    assert.throws(() => prepare({...data,accounts:accounts.slice(1)}),/correspondência/);
    assert.throws(() => prepare({...data,orders:[{...data.orders[0],total:0}]}),/Totais/);
    const invalid = structuredClone(data);
    invalid.accounts[0].authEmail = 'different@example.org';
    await assert.rejects(db.exec(await migration(invalid)),/Identidade/);
    await db.exec('rollback');
    await db.exec(await migration(data));
    const result = await db.query('select buyer, total, status from nv.orders');
    assert.deepEqual(result.rows,[{buyer:accounts[1].supabaseId,total:95,status:'entregue'}]);
    assert.equal((await db.query('select count(*) from nv.reviews')).rows[0].count,1);
    await assert.rejects(db.exec(await migration(data)),/already exists/);
});
