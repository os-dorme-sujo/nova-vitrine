-- As permissões da API para novos objetos devem ser explícitas em cada migração.
alter default privileges for role postgres in schema public
    revoke all on tables from anon, authenticated, service_role;
alter default privileges for role postgres in schema public
    revoke all on sequences from anon, authenticated, service_role;
alter default privileges for role postgres in schema public
    revoke all on functions from anon, authenticated, service_role;

-- O PostgreSQL concede EXECUTE a PUBLIC por padrão em todos os esquemas.
-- Novas funções usadas em políticas também precisam de GRANT explícito.
alter default privileges for role postgres
    revoke execute on functions from public;
