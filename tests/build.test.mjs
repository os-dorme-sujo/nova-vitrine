import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cp, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

test('build isolado exige configuração pública e distribui só os arquivos necessários', async t => {
    const cwd = await mkdtemp(join(process.cwd(), 'node_modules', 'nv-build-'));
    t.after(() => rm(cwd, { recursive:true, force:true }));
    const build = (config) => spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/build.mjs', import.meta.url))], {
        cwd, env: { ...process.env, ...config }, encoding:'utf8',
    });
    const url = 'https://abcdefghijklmnopqrst.supabase.co';
    const env = {
        SUPABASE_URL:url, SUPABASE_PUBLISHABLE_KEY:'sb_secret_' + crypto.randomUUID(),
        PUBLIC_LEGAL_NAME:'Empresa de teste', PUBLIC_LEGAL_DOCUMENT:'Documento de teste', PUBLIC_LEGAL_ADDRESS:'Endereço de teste',
        PUBLIC_SUPPORT_EMAIL:'test@example.org', PUBLIC_DPO_EMAIL:'dpo@example.org', PRIVATE_CANARY:crypto.randomUUID(),
    };
    assert.match(build(env).stderr,/sb_publishable_/);
    await Promise.all(['js','css','icons','sw.js','index.html','manifest.webmanifest','vercel.json'].map(path =>
        cp(path,join(cwd,path),{ recursive:true })));
    env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_' + crypto.randomUUID();
    for (let i=0; i<2; i++) {
        const result = build(env);
        assert.equal(result.status,0,result.stderr);
    }
    const dir = join(cwd,'dist');
    const paths = await readdir(dir,{recursive:true});
    assert.ok(!paths.some(p => /\.sql$|\.json$|\.env|\.map$|test|private-data|supabase-config/.test(p)));
    const [html,js,worker] = await Promise.all(['index.html','js/app.js','sw.js'].map(path => readFile(join(dir,path),'utf8')));
    assert.ok(html.includes("connect-src 'self' " + url));
    assert.ok(js.includes(env.SUPABASE_PUBLISHABLE_KEY));
    assert.ok(!js.includes(env.PRIVATE_CANARY));
    assert.ok(!js.includes('firebasejs') && !worker.includes('__SHELL__'));
    assert.ok(worker.includes('js/app.js') && worker.includes('index.html'));
});
