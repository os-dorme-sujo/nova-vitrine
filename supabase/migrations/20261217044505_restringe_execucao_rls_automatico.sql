-- O gatilho de DDL do painel executa a função sem precisar dar acesso aos clientes.
-- A função é opcional em projetos criados sem ativação automática do RLS.
do $$
begin
    if exists (
        select 1 from pg_catalog.pg_proc
        where oid = pg_catalog.to_regprocedure('public.rls_auto_enable()')
          and prorettype = 'pg_catalog.event_trigger'::regtype
    ) then
        revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
    end if;
end $$;
