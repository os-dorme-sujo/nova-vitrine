import { PGlite } from '@electric-sql/pglite';
import { readFile, readdir } from 'node:fs/promises';

export async function database() {
    const db = new PGlite();
    await db.exec(`
        create role anon nologin;
        create role authenticated nologin;
        create role service_role nologin;
        alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
        alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
        alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
        create schema auth;
        create table auth.users (
            id uuid primary key, email text, email_confirmed_at timestamptz default now(), is_anonymous boolean default false,
            banned_until timestamptz, deleted_at timestamptz
        );
        create table auth.sessions (id uuid primary key, user_id uuid not null, not_after timestamptz);
        create function auth.jwt() returns jsonb language sql stable as
            $$ select jsonb_build_object('session_id',current_setting('request.jwt.claim.sub',true)) $$;
        create function auth.uid() returns uuid language sql stable as
            $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
        grant usage on schema auth to authenticated,anon;
    `);
    const directory = new URL('../supabase/migrations/', import.meta.url);
    const files = (await readdir(directory)).filter(file => /^\d+_.+\.sql$/.test(file)).sort();
    for (const file of files) {
        const sql = await readFile(new URL(file, directory), 'utf8');
        try {
            await db.exec(sql);
        } catch (error) {
            const offset = Number(error.position);
            await db.close();
            throw new Error(file + ' ' + error.message + ' ' + sql.slice(offset - 70, offset + 120));
        }
    }
    return db;
}
