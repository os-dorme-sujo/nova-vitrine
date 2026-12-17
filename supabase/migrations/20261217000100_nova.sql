-- Projeto dedicado. Apenas public fica exposto pela Data API.
begin;
create schema nv;
revoke all on schema nv from public, anon, authenticated;
grant usage on schema nv to authenticated;

create function nv.valid_doc(d text) returns boolean
language plpgsql immutable strict set search_path = '' as $$
declare n int := length(d); i int; j int; s int; w int;
begin
    if n not in (11,14) or d !~ '^[0-9]+$' or d = repeat(left(d,1),n) then return false; end if;
    for i in n-1..n loop
        s := 0;
        for j in 1..i-1 loop
            w := i-j+1;
            if n=14 and w>9 then w := w-8; end if;
            s := s + substr(d,j,1)::int*w;
        end loop;
        if (11-s%11)%11%10 <> substr(d,i,1)::int then return false; end if;
    end loop;
    return true;
end $$;

create function nv.jpeg(v text, maximum int) returns boolean
language sql immutable strict set search_path = '' as $$
    select length(v) between 31 and maximum and v ~ '^data:image/jpeg;base64,/9j/[A-Za-z0-9+/]+={0,2}$'
        and (length(v)-23)%4 = 0
        and right(encode(decode(substr(v,24),'base64'),'hex'),4)='ffd9'
$$;
create function nv.photos(v text[]) returns boolean
language sql immutable strict set search_path = '' as $$
    select cardinality(v) <= 5 and not exists
        (select from unnest(v) as x where nv.jpeg(x,100000) is not true)
$$;

create table public.profiles (
    id uuid primary key references auth.users on delete cascade,
    name text not null check (length(btrim(name)) between 2 and 100 and name ~ '[^[:space:]]'),
    birth_date date not null check (birth_date >= '1900-01-01'),
    guardian_consent boolean not null,
    terms_version text not null check (terms_version = '2026-12-17'),
    terms_accepted_at timestamptz not null default now(),
    marketing_opt_in boolean not null default false,
    document text check (nv.valid_doc(document)),
    phone text not null default '' check (phone = '' or phone ~ '^[0-9]{10,11}$'),
    address text not null default '' check (address = '' or (length(address) between 8 and 200 and address ~ '[^[:space:]]')),
    cep text not null default '' check (cep = '' or cep ~ '^[0-9]{8}$')
);
create table public.stores (
    id uuid primary key default gen_random_uuid(),
    name text not null check (length(name) between 2 and 80 and name ~ '[^[:space:]]'),
    style text not null check (style in ('Masculina','Feminina','Ambos')),
    description text not null default '' check (description='' or length(description) between 10 and 500),
    address text not null default '' check (address = '' or (length(address) between 8 and 200 and address ~ '[^[:space:]]')),
    phone text not null default '' check (phone = '' or phone ~ '^[0-9]{10,11}$'),
    cep text not null default '' check (cep = '' or cep ~ '^[0-9]{8}$'),
    city text not null default '' check (length(city)<=60),
    hours text not null default '' check (length(hours)<=120),
    logo text not null default '' check (logo='' or nv.jpeg(logo,20000)),
    active boolean not null default true,
    rank_score int not null default 0 check (rank_score between 0 and 100),
    version bigint not null default 1
);
create table public.store_members (
    store_id uuid references public.stores on delete cascade,
    user_id uuid references public.profiles on delete restrict,
    role text not null check (role in ('owner','operator')),
    primary key (store_id,user_id)
);
create unique index one_owner on public.store_members(store_id) where role='owner';
create index my_stores on public.store_members(user_id);
create table public.store_payments (
    store_id uuid primary key references public.stores on delete cascade,
    pix_key text not null check (octet_length(pix_key) <= 77 and (pix_key = '' or nv.valid_doc(pix_key)
        or pix_key ~ '^\+55[0-9]{10,11}$' or pix_key ~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
        or pix_key ~ '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$'))
);
create table public.products (
    id uuid primary key default gen_random_uuid(),
    store_id uuid not null references public.stores,
    name text not null check (length(name) between 2 and 120 and name ~ '[^[:space:]]'),
    description text not null check (length(description) between 1 and 2000 and description ~ '[^[:space:]]'),
    category text not null check (length(category) between 1 and 60 and category ~ '[^[:space:]]'),
    price int not null check (price between 1 and 999999999),
    promo_price int not null check (promo_price >= 0 and promo_price < price),
    stock int not null check (stock between 0 and 1000000),
    reserved int not null default 0 check (reserved >= 0 and stock + reserved <= 1000000),
    available boolean generated always as (stock>0) stored,
    thumb text not null check (thumb='' or nv.jpeg(thumb,24000)),
    images text[] not null check (nv.photos(images)),
    active boolean not null,
    version bigint not null default 1,
    unique (store_id,id)
);
create table public.combos (
    id uuid primary key default gen_random_uuid(),
    store_id uuid not null references public.stores,
    name text not null check (length(name) between 2 and 120 and name ~ '[^[:space:]]'),
    description text not null check (length(description) between 1 and 1000 and description ~ '[^[:space:]]'),
    price int not null check (price between 1 and 999999999),
    image text not null check (image='' or (length(image)<=2048 and image ~ '^https://[A-Za-z0-9.-]+[.][A-Za-z]{2,}(/[^[:space:]]*)?$')),
    product_ids uuid[] not null check (cardinality(product_ids) between 2 and 20),
    active boolean not null,
    version bigint not null default 1
);
create index combos_store on public.combos(store_id);
create table public.coupons (
    store_id uuid references public.stores,
    code text check (code ~ '^[A-Z0-9]{3,20}$'),
    type text not null check (type in ('percent','fixed')),
    value int not null check (value between 1 and 999999999 and (type='fixed' or value<=100)),
    max_per_customer int not null check (max_per_customer between 1 and 1000),
    min_order int not null check (min_order between 0 and 999999999),
    expires_at timestamptz check (isfinite(expires_at)),
    active boolean not null,
    version bigint not null default 1,
    primary key (store_id,code)
);
create table public.wishlist (
    user_id uuid references public.profiles on delete cascade,
    store_id uuid not null,
    product_id uuid not null,
    created_at timestamptz not null default now(),
    primary key(user_id,product_id),
    foreign key(store_id,product_id) references public.products(store_id,id) on delete cascade
);
create table public.app_flags (
    id boolean primary key default true check (id),
    maintenance boolean not null default false,
    coupons boolean not null default true,
    combos boolean not null default true
);
insert into public.app_flags default values;

create table nv.developers (user_id uuid primary key references public.profiles on delete cascade);
create table nv.dev_notes (id boolean primary key default true check (id), body text not null check(length(body)<=4000));
create table nv.rate_limits (
    actor uuid references public.profiles on delete cascade,
    operation text, started timestamptz not null, hits int not null,
    primary key(actor,operation)
);
create table nv.orders (
    id uuid primary key default gen_random_uuid(),
    store_id uuid not null references public.stores,
    store_name text not null,
    buyer uuid not null references public.profiles,
    request_id uuid not null,
    request_hash bytea not null,
    customer jsonb not null,
    note text not null check (length(note)<=300),
    items jsonb not null,
    allocation jsonb not null,
    subtotal bigint not null check (subtotal>0),
    discount bigint not null check (discount between 0 and subtotal),
    total bigint generated always as (subtotal-discount) stored,
    shipping_estimate jsonb,
    coupon_code text,
    status text not null default 'pendente' check(status in ('pendente','confirmado','separando','enviado','entregue','cancelado')),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (buyer,request_id)
);
create index store_orders on nv.orders(store_id,created_at desc);
create index coupon_uses on nv.orders(buyer,store_id,coupon_code) where status <> 'cancelado';
create table nv.reviews (
    id uuid primary key default gen_random_uuid(),
    store_id uuid not null, product_id uuid not null,
    author uuid not null references public.profiles on delete cascade,
    rating int not null check (rating between 1 and 5),
    comment text not null check (length(comment)<=1000),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique(product_id,author),
    foreign key(store_id,product_id) references public.products(store_id,id) on delete cascade
);
create table nv.questions (
    id uuid primary key default gen_random_uuid(),
    store_id uuid not null, product_id uuid not null,
    author uuid not null references public.profiles on delete cascade,
    text text not null check (length(text) between 5 and 300 and text ~ '[^[:space:]]'),
    answer text check (length(answer) between 1 and 500 and answer ~ '[^[:space:]]'),
    created_at timestamptz not null default now(), answered_at timestamptz,
    foreign key(store_id,product_id) references public.products(store_id,id) on delete cascade
);
create index questions_store on nv.questions(store_id,product_id);

-- Nenhuma tabela aceita DML direto da Data API, inclusive para membros e devs.
do $$
declare t regclass;
begin
    foreach t in array array['public.profiles','public.stores','public.store_members','public.store_payments',
        'public.products','public.combos','public.coupons','public.wishlist','public.app_flags',
        'nv.developers','nv.dev_notes','nv.rate_limits','nv.orders','nv.questions','nv.reviews']::regclass[] loop
        execute format('alter table %s enable row level security',t);
        execute format('revoke all on %s from public, anon, authenticated',t);
    end loop;
end $$;
grant select on public.profiles, public.stores, public.store_members, public.store_payments,
    public.combos, public.coupons, public.wishlist, public.app_flags to authenticated;
grant select(id,store_id,name,description,category,price,promo_price,available,thumb,images,active)
    on public.products to authenticated;
-- Acesso somente por projeções invoker em public. nv nunca deve ser exposto no PostgREST.
grant select on nv.orders,nv.questions,nv.reviews to authenticated;

create function nv.verified() returns boolean language sql stable security definer set search_path = '' as $$
    select exists(select from auth.users where id=auth.uid() and email_confirmed_at is not null
        and not is_anonymous and (banned_until is null or banned_until<=now()) and deleted_at is null)
        and exists(select from auth.sessions where user_id=auth.uid()
            and id=(auth.jwt()->>'session_id')::uuid and (not_after is null or not_after>now()))
$$;
create function nv.ready() returns boolean language sql stable security definer set search_path = '' as $$
    select nv.verified() and exists(select from public.profiles where id=auth.uid())
$$;
create function nv.member(s uuid, owner_only boolean default false) returns boolean
language sql stable security definer set search_path = '' as $$
    select nv.ready() and exists(select from public.store_members m join public.stores t on t.id=m.store_id
        where m.user_id=auth.uid() and m.store_id=s and t.active and (not owner_only or m.role='owner'))
$$;
create function nv.developer() returns boolean language sql stable security definer set search_path = '' as $$
    select nv.ready() and exists(select from nv.developers where user_id=auth.uid())
$$;

create policy own_profile on public.profiles for select to authenticated using (id=(select auth.uid()) and (select nv.verified()));
create policy own_links on public.store_members for select to authenticated using (user_id=(select auth.uid()) and (select nv.ready()));
create policy storefront on public.stores for select to authenticated using ((select nv.ready()) and (active or (select nv.developer())));
create policy owner_payment on public.store_payments for select to authenticated using (nv.member(store_id,true));
create policy products_read on public.products for select to authenticated using (
    (select nv.ready()) and ((active and exists(select from public.stores s where s.id=store_id and s.active)) or nv.member(store_id)));
create policy combo_read on public.combos for select to authenticated using (
    (select nv.ready()) and ((active and exists(select from public.stores s where s.id=store_id and s.active)
        and (select combos from public.app_flags)) or nv.member(store_id)));
create policy owner_coupons on public.coupons for select to authenticated using (nv.member(store_id,true));
create policy own_wishlist on public.wishlist for select to authenticated using (user_id=(select auth.uid()) and (select nv.ready()));
create policy flags_read on public.app_flags for select to authenticated using ((select nv.ready()));
create policy order_parties on nv.orders for select to authenticated using (
    ((select nv.ready()) and buyer=(select auth.uid())) or nv.member(store_id));
create policy published_reviews on nv.reviews for select to authenticated using (
    exists(select p.id from public.products p where p.id=product_id));
create policy published_questions on nv.questions for select to authenticated using (
    exists(select p.id from public.products p where p.id=product_id));

create function public.nv_orders(p_store uuid default null) returns setof jsonb
language sql stable security invoker set search_path = '' as $$
    select (to_jsonb(o) - array['buyer','request_id','request_hash','allocation'])
        - case when p_store is null then array['customer','note'] else array[]::text[] end
    from nv.orders o where case when p_store is null then o.buyer=auth.uid()
        else o.store_id=p_store and nv.member(p_store) end
    order by o.created_at desc, o.id
$$;
create function public.nv_reviews(p_store uuid,p_product uuid) returns setof jsonb
language sql stable security invoker set search_path = '' as $$
    select (to_jsonb(r)-'author') || jsonb_build_object('mine',r.author=auth.uid(),'authorName','Cliente')
        from nv.reviews r where r.store_id=p_store and r.product_id=p_product order by r.created_at desc
$$;
create function public.nv_questions(p_store uuid,p_product uuid default null) returns setof jsonb
language sql stable security invoker set search_path = '' as $$
    select (to_jsonb(q)-'author') || jsonb_build_object('mine',q.author=auth.uid(),'authorName','Cliente','productName',p.name)
        from nv.questions q join public.products p on p.id=q.product_id
        where q.store_id=p_store and (q.product_id=p_product or (p_product is null and nv.member(p_store)))
        order by q.created_at desc
$$;
create function public.nv_can_review(p_store uuid,p_product uuid) returns boolean
language sql stable security invoker set search_path = '' as $$
    select not nv.member(p_store) and exists(select from nv.orders o where o.buyer=auth.uid() and o.store_id=p_store
        and o.status='entregue' and o.allocation ? p_product::text)
$$;

-- Atualização atômica por usuário e operação, sem acumular linhas a cada janela.
create function nv.consume(op text, maximum int, period interval default '1 minute') returns void
language plpgsql set search_path = '' as $$
declare n int;
begin
    insert into nv.rate_limits as r values (auth.uid(),op,now(),1)
    on conflict (actor,operation) do update set
        started=case when r.started+period<=now() then now() else r.started end,
        hits=case when r.started+period<=now() then 1 else r.hits+1 end
    returning hits into n;
    if n>maximum then raise exception 'limited'; end if;
end $$;

create function nv.account(op text, d jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
    u uuid := auth.uid(); birth date; s uuid; doc text := d->>'document';
    today date := (now() at time zone 'UTC')::date;
begin
    if op='register' then
        if coalesce(d->>'birthDate','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'consent'; end if;
        birth := (d->>'birthDate')::date;
        if d->>'termsVersion' is distinct from '2026-12-17' or d->'accepted' is distinct from 'true'::jsonb
            or birth is null or birth > today - interval '14 years'
            or (birth > today - interval '18 years' and d->'guardianConsent' is distinct from 'true'::jsonb)
            then raise exception 'consent'; end if;
        insert into public.profiles(id,name,birth_date,guardian_consent,terms_version,marketing_opt_in,phone,address)
        values(u,btrim(d->>'name'),birth,coalesce(d->'guardianConsent'='true'::jsonb,false),d->>'termsVersion',
            coalesce(d->'marketingOptIn'='true'::jsonb,false),coalesce(d->>'phone',''),btrim(coalesce(d->>'address','')));
        if not (d ? 'store') then return '{}'::jsonb; end if;
    elsif op='profile' then
        update public.profiles p set name=btrim(coalesce(d->>'name',p.name)),
            phone=coalesce(d->>'phone',p.phone),address=btrim(coalesce(d->>'address',p.address)),
            cep=coalesce(d->>'cep',p.cep) where p.id=u;
        return '{}'::jsonb;
    end if;
    perform nv.consume('new_store',3,'1 day');
    update public.profiles set document=doc where id=u and birth_date <= today - interval '18 years'
        and doc is not null and (document is null or document=doc);
    if not found then raise exception 'merchant'; end if;
    insert into public.stores(name,style,address,phone,description) values(
        btrim(d#>>'{store,name}'),d#>>'{store,style}',btrim(coalesce(d#>>'{store,address}','')),
        coalesce(d#>>'{store,phone}',''),btrim(coalesce(d#>>'{store,description}',''))) returning id into s;
    insert into public.store_members values(s,u,'owner');
    insert into public.store_payments values(s,'');
    return jsonb_build_object('id',s);
end $$;

create function nv.manage(op text,s uuid,d jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
    item uuid := (d->>'id')::uuid;
    v bigint := (d->>'version')::bigint;
    ids uuid[]; photos text[]; code_in text := upper(btrim(d->>'code'));
    new_name text := btrim(d->>'name'); descr text := btrim(d->>'description');
    enabled boolean := (d->>'active')::boolean;
begin
    -- Mesmo bloqueio do checkout. Impede substituir saldos com uma edição antiga.
    perform from public.stores where id=s and active for update;
    if not found or not nv.member(s,op in ('store','coupon','remove_coupon')) then raise exception 'denied'; end if;
    perform nv.consume('manage',90);
    case op
    when 'store' then
        update public.stores set name=new_name,description=descr,phone=d->>'phone',address=btrim(d->>'address'),
            logo=d->>'logo',city=btrim(d->>'city'),cep=d->>'cep',hours=btrim(d->>'hours'),style=d->>'style',version=version+1
            where id=s and version=v and d->>'phone'<>'' and btrim(d->>'address')<>'';
        if not found then raise exception 'changed'; end if;
        update public.store_payments set pix_key=btrim(d->>'pixKey') where store_id=s;
    when 'product' then
        photos := array(select jsonb_array_elements_text(d->'images'));
        if item is null then
            insert into public.products(store_id,name,description,category,price,promo_price,stock,images,thumb,active)
                values(s,new_name,descr,btrim(d->>'category'),(d->>'price')::int,(d->>'promoPrice')::int,
                    (d->>'stock')::int,photos,d->>'thumb',enabled) returning id into item;
        else
            update public.products set name=new_name,description=descr,category=btrim(d->>'category'),
                price=(d->>'price')::int,promo_price=(d->>'promoPrice')::int,stock=(d->>'stock')::int,
                images=photos,thumb=d->>'thumb',active=enabled,version=version+1
                where store_id=s and id=item and version=v;
        end if;
    when 'combo' then
        ids := array(select jsonb_array_elements_text(d->'productIds')::uuid);
        if (select count(*) from public.products where store_id=s and id=any(ids)) <> cardinality(ids)
            then raise exception 'invalid'; end if;
        if item is null then
            insert into public.combos(store_id,name,description,price,product_ids,image,active)
                values(s,new_name,descr,(d->>'price')::int,ids,d->>'image',enabled) returning id into item;
        else
            update public.combos set name=new_name,description=descr,price=(d->>'price')::int,product_ids=ids,
                image=d->>'image',active=enabled,version=version+1 where store_id=s and id=item and version=v;
        end if;
    when 'coupon' then
        if v is null then
            insert into public.coupons(store_id,code,type,value,max_per_customer,min_order,expires_at,active)
                values(s,code_in,d->>'type',(d->>'value')::int,(d->>'maxPerCustomer')::int,
                    (d->>'minOrder')::int,(d->>'expiresAt')::timestamptz,enabled);
        else
            update public.coupons set type=d->>'type',value=(d->>'value')::int,max_per_customer=(d->>'maxPerCustomer')::int,
                min_order=(d->>'minOrder')::int,expires_at=(d->>'expiresAt')::timestamptz,active=enabled,version=version+1
                where store_id=s and code=code_in and version=v;
        end if;
    when 'remove_product' then
        if exists(select from public.combos where store_id=s and item=any(product_ids)) then raise exception 'in_combo'; end if;
        delete from public.products where store_id=s and id=item and reserved=0 and version=v;
    when 'remove_combo' then
        delete from public.combos where store_id=s and id=item and version=v;
    when 'remove_coupon' then
        delete from public.coupons where store_id=s and code=code_in and version=v;
    else raise exception 'invalid';
    end case;
    if not found then raise exception 'changed'; end if;
    return jsonb_build_object('id',item);
end $$;

create function nv.social(op text,s uuid,d jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare u uuid := auth.uid(); p uuid := (d->>'productId')::uuid; k uuid := (d->>'id')::uuid;
begin
    perform nv.consume('social',30);
    if op in ('wish','review','ask') and not exists(
        select from public.products a join public.stores b on b.id=a.store_id
            where a.store_id=s and a.id=p and a.active and b.active) then raise exception 'invalid'; end if;
    case op
    when 'wish' then
        insert into public.wishlist(user_id,store_id,product_id) values(u,s,p) on conflict do nothing;
    when 'unwish' then
        delete from public.wishlist where user_id=u and store_id=s and product_id=p;
    when 'review' then
        if not public.nv_can_review(s,p) then raise exception 'denied'; end if;
        insert into nv.reviews(store_id,product_id,author,rating,comment) values(s,p,u,(d->>'rating')::int,btrim(d->>'comment'))
            on conflict(product_id,author) do update set rating=excluded.rating,comment=excluded.comment,updated_at=now();
    when 'remove_review' then
        delete from nv.reviews where store_id=s and product_id=p and author=u;
    when 'ask' then
        perform nv.consume('ask',5);
        insert into nv.questions(store_id,product_id,author,text) values(s,p,u,btrim(d->>'text'));
    when 'answer' then
        update nv.questions set answer=btrim(d->>'answer'),answered_at=now()
            where id=k and store_id=s and nv.member(s) and d->>'answer' is not null;
        if not found then raise exception 'denied'; end if;
    when 'remove_question' then
        delete from nv.questions where id=k and store_id=s and (author=u or nv.member(s));
        if not found then raise exception 'denied'; end if;
    else raise exception 'invalid';
    end case;
    return '{}'::jsonb;
end $$;

-- Mesma estimativa regional de js/shipping.js. Fora do total a pagar.
create function nv.shipping(origin text,dest text) returns jsonb language plpgsql immutable set search_path = '' as $$
declare
    x float[] := array[5,5,5,7,6,8,5,4,4,4]; y float[] := array[7,7,6.5,4.5,4.5,3,1.5,5,8,9.5];
    i int; j int; dist float; cents int; days int; last_day int;
begin
    if origin='' or dest='' then return null; end if;
    i := left(origin,1)::int+1; j := left(dest,1)::int+1;
    if left(origin,5)=left(dest,5) then cents:=1090; days:=1; last_day:=2;
    elsif left(origin,3)=left(dest,3) then cents:=1390; days:=2; last_day:=3;
    elsif i=j then cents:=1790; days:=3; last_day:=5;
    else
        dist:=sqrt((x[i]-x[j])^2+(y[i]-y[j])^2);
        cents:=floor((1790+dist*320)/10+0.5)*10; days:=floor(3.5+dist*0.9); last_day:=days+ceil(2+dist*0.4);
    end if;
    return jsonb_build_object('cents',cents,'minDays',days,'maxDays',last_day);
end $$;

create function nv.coupon(s uuid,k text) returns jsonb language sql set search_path = '' as $$
    select jsonb_build_object('code',code,'type',type,'value',value,'minOrder',min_order)
    from public.coupons c where c.store_id=s and c.code=k and c.active and (c.expires_at is null or c.expires_at>=clock_timestamp())
        and exists(select from public.stores where id=s and active)
        and (select coupons from public.app_flags)
        and (select count(*) from nv.orders o where o.store_id=s and o.coupon_code=k
            and o.buyer=auth.uid() and o.status<>'cancelado') < c.max_per_customer
$$;

create function nv.checkout(s uuid,d jsonb) returns jsonb language plpgsql set search_path = '' as $$
declare
    u uuid := auth.uid(); req uuid := (d->>'requestId')::uuid; fingerprint bytea := sha256(convert_to(d::text,'UTF8'));
    shop public.stores; flags public.app_flags; receipt nv.orders; line jsonb; part uuid; product uuid;
    units int; unit_price int; label text; parts uuid[]; needed jsonb := '{}'; lines jsonb := '[]';
    amount bigint := 0; rebate bigint := 0; k text := nullif(upper(btrim(d->>'couponCode')),''); promo jsonb;
    recipient text := btrim(d#>>'{customer,name}'); phone text := d#>>'{customer,phone}';
    address text := btrim(d#>>'{customer,address}'); cep text := coalesce(d#>>'{customer,cep}','');
begin
    if req is null or s is null or jsonb_typeof(d->'items') is distinct from 'array'
        or jsonb_array_length(d->'items') not between 1 and 50
        or coalesce(length(recipient),0) not between 3 and 100 or recipient !~ '[^[:space:]]'
        or coalesce(length(address),0) not between 8 and 200 or address !~ '[^[:space:]]'
        or coalesce(phone,'') !~ '^[0-9]{10,11}$' or cep !~ '^([0-9]{8})?$'
        then raise exception 'invalid'; end if;

    -- Serializa retries do comprador e mutações da mesma loja em uma única transação.
    perform from public.profiles where id=u for update;
    select * into receipt from nv.orders where buyer=u and request_id=req;
    if found then
        if receipt.request_hash<>fingerprint then raise exception 'retry_mismatch'; end if;
    else
        select * into flags from public.app_flags for share;
        if not found or flags.maintenance then raise exception 'maintenance'; end if;
        select * into shop from public.stores where id=s and active for update;
        if not found or nv.member(s) then raise exception 'denied'; end if;
        perform nv.consume('checkout',5);
        if (select count(*) from nv.orders where buyer=u and store_id=s and status='pendente')>=5
            then raise exception 'limited'; end if;
        for line in select jsonb_array_elements(d->'items') loop
            product := (line->>'id')::uuid;
            units := (line->>'qty')::int;
            if units is null or units not between 1 and 99 or jsonb_typeof(line->'qty')<>'number'
                or lines @> jsonb_build_array(jsonb_build_object('kind',line->>'kind','id',product))
                then raise exception 'invalid'; end if;
            if line->>'kind'='product' then
                select name,coalesce(nullif(promo_price,0),price),array[id] into label,unit_price,parts
                    from public.products where id=product and store_id=s and active;
            elsif line->>'kind'='combo' and flags.combos then
                select name,price,product_ids into label,unit_price,parts from public.combos where id=product and store_id=s and active;
            else raise exception 'invalid';
            end if;
            if not found then raise exception 'unavailable'; end if;
            foreach part in array parts loop
                needed := jsonb_set(needed,array[part::text],to_jsonb(coalesce((needed->>part::text)::int,0)+units));
            end loop;
            amount := amount+unit_price::bigint*units;
            lines := lines||jsonb_build_object('id',product,'kind',line->>'kind','name',label,'qty',units,'unitPrice',unit_price);
        end loop;
        if k is not null then
            promo := nv.coupon(s,k);
            if promo is null or amount<(promo->>'minOrder')::int then raise exception 'coupon'; end if;
            rebate := least(amount, case when promo->>'type'='percent'
                then (amount*(promo->>'value')::int+50)/100 else (promo->>'value')::bigint end);
        end if;
        if amount-rebate is distinct from (d->>'expectedTotal')::bigint then raise exception 'price'; end if;
        for part,units in select key::uuid,value::int from jsonb_each_text(needed) order by key loop
            update public.products set stock=stock-units,reserved=reserved+units,version=version+1
                where store_id=s and id=part and active and stock>=units and units<=99;
            if not found then raise exception 'unavailable'; end if;
        end loop;
        insert into nv.orders(store_id,store_name,buyer,request_id,request_hash,customer,note,items,allocation,
            subtotal,discount,coupon_code,shipping_estimate)
        values(s,shop.name,u,req,fingerprint,jsonb_build_object('name',recipient,'phone',phone,'address',address,'cep',cep),
            btrim(coalesce(d->>'note','')),lines,needed,amount,rebate,k,nv.shipping(shop.cep,cep)) returning * into receipt;
    end if;
    return jsonb_build_object('id',receipt.id,'total',receipt.total,'storeName',receipt.store_name,'ship',receipt.shipping_estimate,
        'pixKey',case when receipt.status='pendente' and receipt.total>0 then
            (select p.pix_key from public.store_payments p join public.stores t on p.store_id=t.id where t.id=s and t.active) end);
end $$;

create function nv.advance(s uuid,d jsonb) returns jsonb language plpgsql set search_path = '' as $$
declare o nv.orders; next_status text := d->>'status'; part uuid; n int;
begin
    perform from public.stores where id=s and active for update;
    if not found or not nv.member(s) then raise exception 'denied'; end if;
    select * into o from nv.orders where store_id=s and id=(d->>'id')::uuid for update;
    if not found then raise exception 'denied'; end if;
    if next_status=o.status then return '{}'::jsonb; end if;
    if next_status is null or not (
        (o.status='pendente' and next_status in ('confirmado','cancelado')) or
        (o.status='confirmado' and next_status in ('separando','cancelado')) or
        (o.status='separando' and next_status in ('enviado','cancelado')) or
        (o.status='enviado' and next_status='entregue')
    ) then raise exception 'transition'; end if;
    if next_status in ('cancelado','enviado') then
        for part,n in select key::uuid,value::int from jsonb_each_text(o.allocation) order by key loop
            update public.products set stock=stock+case when next_status='cancelado' then n else 0 end,
                reserved=reserved-n,version=version+1 where store_id=s and id=part;
            if not found then raise exception 'unavailable'; end if;
        end loop;
    end if;
    update nv.orders set status=next_status,updated_at=now() where id=o.id;
    return '{}'::jsonb;
end $$;

create function nv.platform(op text,s uuid,d jsonb) returns jsonb language plpgsql set search_path = '' as $$
begin
    if not nv.developer() then raise exception 'denied'; end if;
    case op
    when 'dev_summary' then
        return jsonb_build_object('notes',coalesce((select body from nv.dev_notes),''),
            'stores',(select count(*) from public.stores),'orders',(select count(*) from nv.orders),
            'redeemed',(select count(*) from nv.orders where coupon_code is not null and status<>'cancelado'));
    when 'dev_flags' then
        update public.app_flags set maintenance=coalesce((d->>'maintenance')::boolean,maintenance),
            coupons=coalesce((d->>'coupons')::boolean,coupons),combos=coalesce((d->>'combos')::boolean,combos);
    when 'dev_auto' then
        -- Pontuação em lote sem devolver vendas, identidade dos compradores ou pedidos ao painel.
        with ratings as (
            select store_id,(sum(rating)*20.0+500)/(count(*)+10) as quality
            from nv.reviews group by store_id
        ), sales as (
            select store_id,count(*) as delivered from nv.orders where status='entregue' group by store_id
        ), scores as (
            select t.id,round(0.8*coalesce(r.quality,50)+0.2*(100-50*exp(-coalesce(a.delivered,0)/50.0)))::int as score
                from public.stores t left join ratings r on r.store_id=t.id left join sales a on a.store_id=t.id
        )
        update public.stores t set rank_score=p.score,version=version+1 from scores p where t.id=p.id;
    when 'dev_notes' then
        insert into nv.dev_notes(body) values(d->>'notes') on conflict(id) do update set body=excluded.body;
    when 'dev_store' then
        update public.stores set active=coalesce((d->>'active')::boolean,active),
            rank_score=coalesce((d->>'score')::int,rank_score),version=version+1 where id=s and version=(d->>'version')::bigint;
        if not found then raise exception 'changed'; end if;
    else raise exception 'denied';
    end case;
    return '{}'::jsonb;
end $$;

-- Ponto de entrada privilegiado fechado. Nenhum identificador de usuário, papel ou nome SQL vem do cliente.
create function nv.command(op text,d jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s uuid := (d->>'storeId')::uuid;
begin
    if not nv.verified() or jsonb_typeof(d) is distinct from 'object' or octet_length(d::text)>700000 then raise exception 'denied'; end if;
    if op='session' then return jsonb_build_object('id',auth.uid()); end if;
    if exists(select from jsonb_each(d) e where e.key in
        ('name','birthDate','phone','address','cep','document','note','style','description','logo','city','hours','pixKey',
         'category','thumb','image','code','type','text','comment','answer','notes','status')
        and jsonb_typeof(e.value)<>'string') then raise exception 'invalid'; end if;
    if exists(select from jsonb_each(d) e where e.key in
        ('price','stock','promoPrice','minOrder','value','maxPerCustomer','rating','score','expectedTotal','version')
        and jsonb_typeof(e.value)<>'number') then raise exception 'invalid'; end if;
    if exists(select from jsonb_each(d) e where e.key in
        ('active','guardianConsent','accepted','marketingOptIn','combos','maintenance','coupons')
        and jsonb_typeof(e.value)<>'boolean') then raise exception 'invalid'; end if;
    if op in ('register','create_store') and d ? 'store' and
        (jsonb_typeof(d->'store')<>'object' or exists(select from jsonb_each(d->'store') f where jsonb_typeof(f.value)<>'string'))
        then raise exception 'invalid'; end if;
    if op='checkout' and (jsonb_typeof(d->'customer') is distinct from 'object' or
        exists(select from jsonb_each(d->'customer') f where jsonb_typeof(f.value)<>'string')) then raise exception 'invalid'; end if;
    if op='register' then return nv.account(op,d); end if;
    if not nv.ready() then raise exception 'denied'; end if;
    if op='profile' then perform nv.consume('profile',15); end if;
    case
    when op in ('profile','create_store') then return nv.account(op,d);
    when op='inventory' then
        if not nv.member(s) then raise exception 'denied'; end if;
        return (select coalesce(jsonb_agg(to_jsonb(p) order by p.id),'[]'::jsonb) from
            (select id,store_id,name,description,category,price,promo_price,stock,active,thumb,version from public.products
                where store_id=s) p);
    when op in ('store','product','combo','coupon','remove_product','remove_combo','remove_coupon') then return nv.manage(op,s,d);
    when op in ('wish','unwish','ask','answer','remove_question','review','remove_review') then return nv.social(op,s,d);
    when op='quote' then
        perform nv.consume('quote',12);
        return nv.coupon(s,upper(btrim(d->>'code')));
    when op='checkout' then
        -- Uma tentativa inválida de cupom também consome a cota. O bloco interno desfaz qualquer reserva parcial.
        perform nv.consume('checkout_attempt',20);
        begin
            return nv.checkout(s,d);
        exception when raise_exception then
            if sqlerrm in ('coupon','price','unavailable') then return jsonb_build_object('failure',sqlerrm); end if;
            raise;
        end;
    when op='advance' then return nv.advance(s,d);
    when op like 'dev\_%' then
        if op<>'dev_summary' then perform nv.consume('platform',20); end if;
        return nv.platform(op,s,d);
    else raise exception 'denied';
    end case;
exception
    when unique_violation then raise exception 'duplicate';
    when check_violation or not_null_violation or data_exception or foreign_key_violation then raise exception 'invalid';
end $$;

create function public.nv_command(p_action text,p_data jsonb) returns jsonb
language sql security invoker set search_path = '' as $$ select nv.command(p_action,p_data) $$;

revoke all on all functions in schema nv from public, anon, authenticated;
grant execute on function nv.verified(),nv.ready(),nv.member(uuid,boolean),nv.developer(),nv.command(text,jsonb) to authenticated;
revoke all on function public.nv_command(text,jsonb),public.nv_questions(uuid,uuid),public.nv_reviews(uuid,uuid),
    public.nv_can_review(uuid,uuid),public.nv_orders(uuid) from public, anon, authenticated;
grant execute on function public.nv_command(text,jsonb),public.nv_questions(uuid,uuid),public.nv_reviews(uuid,uuid),
    public.nv_can_review(uuid,uuid),public.nv_orders(uuid) to authenticated;
commit;
