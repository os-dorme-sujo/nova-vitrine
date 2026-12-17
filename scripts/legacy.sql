-- Uma execução por destino. Requer conexão administrativa e todos os titulares confirmados.
begin;
create table nv.legacy_cutover (completed_at timestamptz not null default now());
alter table nv.legacy_cutover enable row level security;
revoke all on nv.legacy_cutover from public, anon, authenticated;
do $$
declare
    payload jsonb := convert_from(decode('__DATA__','hex'),'UTF8')::jsonb;
    r jsonb;
begin
    for r in select jsonb_array_elements(payload->'accounts') loop
        update public.profiles p set
            phone=coalesce(nullif(p.phone,''),r->>'phone',''),
            address=coalesce(nullif(p.address,''),r->>'address',''),
            cep=coalesce(nullif(p.cep,''),r->>'cep','')
        from auth.users u where p.id=u.id and p.id=(r->>'id')::uuid and lower(u.email)=r->>'email'
            and u.email_confirmed_at is not null and not u.is_anonymous and u.deleted_at is null
            and (u.banned_until is null or u.banned_until<=now());
        if not found then raise exception 'Identidade sem perfil confirmado'; end if;
    end loop;
    for r in select jsonb_array_elements(payload->'stores') loop
        update public.profiles set document=r->>'document'
        where id=(r->>'owner')::uuid and (document is null or document=r->>'document')
          and birth_date <= (now() at time zone 'UTC')::date - interval '18 years';
        if not found then raise exception 'Titular incompatível'; end if;
        insert into public.stores(id,name,style,description,address,phone,cep,city,hours,logo,active)
        values((r->>'id')::uuid,btrim(r->>'name'),r->>'style',coalesce(r->>'description',''),coalesce(r->>'address',''),
            coalesce(r->>'phone',''),coalesce(r->>'cep',''),coalesce(r->>'city',''),coalesce(r->>'hours',''),
            coalesce(r->>'logo',''),(r->>'active')::boolean);
        insert into public.store_members values((r->>'id')::uuid,(r->>'owner')::uuid,'owner');
        insert into public.store_payments values((r->>'id')::uuid,coalesce(r->>'pixKey',''));
    end loop;
    insert into public.products(store_id,id,name,description,category,price,promo_price,stock,thumb,images,active)
    select (x->>'store')::uuid,(x->>'id')::uuid,btrim(x->>'name'),btrim(x->>'description'),btrim(x->>'category'),
        (x->>'price')::int,coalesce((x->>'promoPrice')::int,0),(x->>'stock')::int,coalesce(x->>'thumb',''),
        array(select jsonb_array_elements_text(x->'images')),(x->>'active')::boolean
    from jsonb_array_elements(payload->'products') x;
    insert into public.combos(store_id,id,name,description,image,price,product_ids,active)
    select (x->>'store')::uuid,(x->>'id')::uuid,btrim(x->>'name'),btrim(x->>'description'),coalesce(x->>'image',''),
        (x->>'price')::int,array(select jsonb_array_elements_text(x->'productIds')::uuid),(x->>'active')::boolean
    from jsonb_array_elements(payload->'combos') x;
    insert into public.coupons(store_id,code,type,value,max_per_customer,min_order,expires_at,active)
    select (x->>'store')::uuid,x->>'code',x->>'type',(x->>'value')::int,(x->>'maxPerCustomer')::int,
        coalesce((x->>'minOrder')::int,0),(x->>'expiresAt')::timestamptz,(x->>'active')::boolean
    from jsonb_array_elements(payload->'coupons') x;
    insert into nv.orders(id,store_id,store_name,buyer,request_id,request_hash,customer,note,items,allocation,subtotal,
        discount,coupon_code,status,created_at,updated_at)
    select (x->>'id')::uuid,s.id,s.name,(x->>'buyer')::uuid,gen_random_uuid(),sha256(convert_to(x::text,'UTF8')),
        x->'customer',coalesce(x->>'note',''),x->'items',x->'allocation',(x->>'subtotal')::bigint,(x->>'discount')::bigint,
        x->>'couponCode',x->>'status',(x->>'created')::timestamptz,coalesce(x->>'updated',x->>'created')::timestamptz
    from jsonb_array_elements(payload->'orders') x join public.stores s on s.id=(x->>'store')::uuid;
    insert into public.wishlist(user_id,store_id,product_id)
    select (x->>'user')::uuid,(x->>'store')::uuid,(x->>'product')::uuid from jsonb_array_elements(payload->'wishlist') x;
    insert into nv.reviews(store_id,product_id,author,rating,comment,created_at,updated_at)
    select (x->>'store')::uuid,(x->>'product')::uuid,(x->>'author')::uuid,(x->>'rating')::int,coalesce(x->>'comment',''),
        (x->>'created')::timestamptz,(x->>'created')::timestamptz from jsonb_array_elements(payload->'reviews') x;
    insert into nv.questions(store_id,product_id,author,text,answer,created_at,answered_at)
    select (x->>'store')::uuid,(x->>'product')::uuid,(x->>'author')::uuid,x->>'text',x->>'answer',
        (x->>'created')::timestamptz,(x->>'answered')::timestamptz from jsonb_array_elements(payload->'questions') x;
    insert into nv.legacy_cutover default values;
end $$;
commit;
