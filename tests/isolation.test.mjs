import test from 'node:test';
import assert from 'node:assert/strict';
import { database } from './db.mjs';

test('autorização e transações em PostgreSQL local', async (t) => {
    const db = await database();
    t.after(() => db.close());
    const [a,b,client,operator,dev,pending] = Array.from({ length: 6 }, () => crypto.randomUUID());
    const rows = async (sql, params = []) => (await db.query(sql, params)).rows;
    const login = async (uid) => {
        await db.exec('reset role');
        await rows("select set_config('request.jwt.claim.sub',$1,false)", [uid]);
        await db.exec('set role authenticated');
    };
    const call = async (action, data = {}) => {
        const result = (await rows('select public.nv_command($1,$2) as result', [action, data]))[0].result;
        if (result?.failure) throw new Error(result.failure);
        return result;
    };
    const profile = { name:'Pessoa de teste', birthDate:'2000-02-01', accepted:true, termsVersion:'2026-12-17' };
    const merchant = { ...profile, document:'52998224725', store:{ name:'Loja teste', style:'Ambos' } };
    const product = { name:'Camisa', price:1500, promoPrice:1000, stock:5, category:'Moda', active:true,
        thumb:'', images:[], description:'Camisa de teste' };
    let storeId, storeB, id, second, combo, order;
    const inventory = () => call('inventory', { storeId });
    const mine = () => rows('select * from public.nv_orders()');
    const orders = () => rows('select * from public.nv_orders($1)',[storeId]);
    const advance = (status) => call('advance',{ id:order.id, storeId, status });
    const request = { requestId:crypto.randomUUID(), customer:{ name:'Cliente', phone:'11999999999', address:'Rua Teste 20', cep:'60000000' },
        couponCode:'DESC', expectedTotal:2700 };
    await t.test('novos objetos exigem permissões explícitas', async () => {
        await db.exec(`
            begin;
            create table public.test_private (id int);
            create sequence public.test_sequence;
            create function public.test_rpc() returns int language sql as $$ select 1 $$;
        `);
        for (const role of ['anon', 'authenticated', 'service_role']) {
            const [access] = await rows(`
                select has_table_privilege($1::name, 'public.test_private',
                    'select,insert,update,delete,truncate,references,trigger,maintain') as table_access,
                    has_sequence_privilege($1::name, 'public.test_sequence', 'usage,select,update') as seq_access,
                    has_function_privilege($1::name, 'public.test_rpc()', 'execute') as rpc_access
            `, [role]);
            assert.deepEqual(access, { table_access: false, seq_access: false, rpc_access: false });
        }
        await db.exec('rollback');
    });
    await t.test('contratos de privilégios e cadastro verificado', async () => {
        for (const uid of [a,b,client,operator,dev,pending]) await rows('insert into auth.users(id) values($1)',[uid]);
        await rows('insert into auth.sessions(id,user_id) select id,id from auth.users');
        await rows('update auth.users set email_confirmed_at=null where id=$1',[pending]);
        assert.equal((await rows("select count(*) from pg_class where relnamespace in ('nv'::regnamespace,'public'::regnamespace) and relkind='r' and not relrowsecurity"))[0].count,0);
        await db.exec('set role anon');
        await assert.rejects(call('register',profile),/permission denied/);
        await login(pending);
        await assert.rejects(call('register',profile),/denied/);
        await login(a);
        await assert.rejects(call('register',{...profile, birthDate:'2020-05-01'}),/consent/);
        await assert.rejects(call('register',{...merchant, document:'11111111111'}),/invalid/);
        storeId = (await call('register',merchant)).id;
        await login(b);
        storeB = (await call('register',{ ...merchant,document:'11222333000181' })).id;
        for (const uid of [client,operator,dev]) {
            await login(uid);
            await call('register',{ ...profile,role:'dev' });
            await assert.rejects(call('dev_summary'),/denied/);
        }
        await db.exec('reset role');
        await rows("insert into public.store_members values($1,$2,'operator')",[storeId,operator]);
        await rows('insert into nv.developers values($1)',[dev]);
    });
    await t.test('RLS de titulares e operadores, catálogo e PIX', async () => {
        await login(a);
        assert.deepEqual(await rows('select id from public.profiles'),[{ id:a }]);
        assert.equal((await rows('select * from public.store_members')).length,1);
        await assert.rejects(rows('update public.profiles set name=name'),/permission denied/);
        await call('store',{ storeId, version:1, name:'Minha loja', style:'Ambos', description:'', address:'Rua teste 2',
            city:'Fortaleza', hours:'', phone:'85999999999', cep:'60100000', pixKey:'loja@example.org',logo:'' });
        id = (await call('product',{storeId,...product})).id;
        second = (await call('product',{storeId,...product})).id;
        await call('product',{storeId,...product,active:false});
        await assert.rejects(call('product',{storeId,...product,stock:-1}),/invalid/);
        const pack = {storeId, name:'Conjunto', description:'Peças',price:2000,productIds:[id,second],active:true,image:''};
        combo = (await call('combo',pack)).id;
        await assert.rejects(call('combo',{...pack,productIds:[id,id]}),/invalid/);
        const coupon = {storeId,code:'DESC',type:'percent',value:10,maxPerCustomer:1,minOrder:0,active:true};
        await call('coupon',coupon);
        await login(operator);
        assert.equal((await inventory()).length,3);
        assert.equal((await inventory())[0].images,undefined);
        assert.equal((await rows('select images from public.products where id=$1',[id])).length,1);
        assert.equal((await rows('select * from public.store_payments')).length,0);
        await assert.rejects(call('coupon',coupon),/denied/);
        await login(b);
        assert.equal((await rows('select id from public.products')).length,2);
        assert.equal((await rows('select * from public.coupons')).length,0);
        assert.equal((await rows('select * from public.store_payments')).length,1);
        await assert.rejects(inventory(),/denied/);
        await assert.rejects(call('product',{storeId,...product}),/denied/);
        await assert.rejects(call('combo',{...pack,storeId:storeB}),/invalid/);
        await assert.rejects(rows('select stock from public.products'),/permission denied/);
    });
    await t.test('favoritos, pedidos, cálculo e idempotência', async () => {
        await login(client);
        await call('wish',{storeId,productId:id});
        assert.equal((await rows('select * from public.wishlist')).length,1);
        assert.equal((await call('quote',{storeId,code:'DESC'})).value,10);
        Object.assign(request,{ storeId, items:[{kind:'product',id,qty:1},{kind:'combo',id:combo,qty:1}] });
        await assert.rejects(call('checkout',{...request,expectedTotal:1}),/price/);
        await assert.rejects(call('checkout',{...request,items:[{kind:'product',id,qty:7}],expectedTotal:6300}),/unavailable/);
        order = await call('checkout',request);
        assert.equal(order.total,2700);
        assert.equal(order.pixKey,'loja@example.org');
        assert.deepEqual(await call('checkout',request),order);
        await assert.rejects(call('checkout',{...request,requestId:crypto.randomUUID()}),/coupon/);
        assert.equal((await mine()).length,1);
        assert.equal((await orders()).length,0);
        await assert.rejects(advance('confirmado'),/denied/);
        for (let i=0;i<11;i++) await call('quote',{storeId,code:'DESC'});
        await assert.rejects(call('quote',{storeId,code:'DESC'}),/limited/);
        await login(b);
        assert.equal((await mine()).length,0);
        assert.equal((await orders()).length,0);
        assert.equal((await rows('select * from public.wishlist')).length,0);
        await login(a);
        assert.equal((await orders()).length,1);
        assert.equal((await inventory()).find(p=>p.id===id).stock,3);
        await assert.rejects(call('product',{...product,id,storeId,version:1}),/changed/);
        await assert.rejects(advance('entregue'),/transition/);
        await advance('cancelado');
        await advance('cancelado');
        assert.equal((await inventory()).find(p=>p.id===id).stock,5);
    });
    await t.test('entrega, avaliações e moderação por loja', async () => {
        await login(client);
        const review = {storeId,productId:id,comment:'Teste',rating:5};
        await assert.rejects(call('review',review),/denied/);
        order = await call('checkout',{...request,requestId:crypto.randomUUID()});
        await login(operator);
        for (const status of ['confirmado','separando','enviado','entregue']) await advance(status);
        await assert.rejects(advance('cancelado'),/transition/);
        await login(client);
        await call('review',review);
        await call('ask',{storeId,productId:id,text:'Pergunta de teste'});
        const questions = () => rows('select public.nv_questions($1,$2) as q',[storeId,id]);
        const q = (await questions())[0].q;
        assert.equal(q.mine,true);
        assert.equal(q.author,undefined);
        await login(b);
        const reply = {storeId,id:q.id,answer:'Resposta'};
        await assert.rejects(call('answer',reply),/denied/);
        await login(a);
        await call('answer',reply);
        assert.equal((await questions())[0].q.answer,reply.answer);
    });
    await t.test('vários vínculos, papéis por loja e revogação do operador', async () => {
        await login(a);
        const other = (await call('create_store', {document:merchant.document, store:{name:'Segunda loja',style:'Ambos'}})).id;
        assert.notEqual(other,storeId);
        assert.equal((await rows('select store_id from public.store_members')).length,2);
        await call('profile',{id:b,name:'Nome alterado',role:'dev'});
        assert.equal((await rows('select name from public.profiles'))[0].name,'Nome alterado');
        await login(b);
        assert.equal((await rows('select name from public.profiles'))[0].name,profile.name);
        await login(operator);
        await assert.rejects(call('inventory',{storeId:other}),/denied/);
        await db.exec('reset role');
        await rows('delete from public.store_members where user_id=$1',[operator]);
        await login(operator);
        assert.deepEqual(await orders(),[]);
        await assert.rejects(inventory(),/denied/);
    });
    await t.test('dev sem acesso operacional, manutenção e revogação', async () => {
        await login(dev);
        assert.equal((await call('dev_summary')).orders,2);
        assert.equal((await orders()).length,0);
        await assert.rejects(inventory(),/denied/);
        const shop = (await rows('select version from public.stores where id=$1',[storeId]))[0];
        await call('dev_store',{storeId,version:shop.version,active:false});
        await login(a);
        await assert.rejects(inventory(),/denied/);
        assert.deepEqual(await orders(),[]);
        await login(dev);
        await call('dev_store',{storeId,version:shop.version+1,active:true});
        await call('dev_auto');
        await call('dev_notes',{notes:'Teste'});
        assert.equal((await call('dev_summary')).notes,'Teste');
        await call('dev_flags',{maintenance:true});
        await login(client);
        await assert.rejects(call('checkout',{...request,requestId:crypto.randomUUID()}),/maintenance/);
        await db.exec('reset role; delete from nv.developers');
        await login(dev);
        await assert.rejects(call('dev_summary'),/denied/);
        await db.exec('reset role; delete from auth.sessions');
        await login(a);
        assert.deepEqual(await rows('select id from public.profiles'),[]);
        await assert.rejects(call('session'),/denied/);
    });
});
