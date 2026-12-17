import { build } from 'esbuild';
import { mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { dirname, extname } from 'node:path';

const serve = process.argv.includes('--serve');
const env = process.env;
const url = (env.SUPABASE_URL ?? '').trim().replace(/\/$/, '');
const key = (env.SUPABASE_PUBLISHABLE_KEY ?? '').trim();
const legal = {
    legalName: env.PUBLIC_LEGAL_NAME, document: env.PUBLIC_LEGAL_DOCUMENT, address: env.PUBLIC_LEGAL_ADDRESS,
    supportEmail: env.PUBLIC_SUPPORT_EMAIL, dpoName: env.PUBLIC_DPO_NAME, dpoEmail: env.PUBLIC_DPO_EMAIL,
};
if (url || key || !serve) {
    if (!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url) || !/^sb_publishable_[\w-]{20,200}$/.test(key)) {
        throw new Error('Informe a URL HTTPS do projeto e apenas a chave sb_publishable_ em .env.');
    }
    if (!serve && ['legalName', 'document', 'address', 'supportEmail', 'dpoEmail'].some(k => !legal[k]?.trim())) {
        throw new Error('Complete os dados públicos de identificação e privacidade antes da publicação.');
    }
}

const [entry, worker, icons, config, bundle] = await Promise.all([
    readFile('index.html', 'utf8'), readFile('sw.js', 'utf8'), readdir('icons'), readFile('vercel.json','utf8'),
    build({
        entryPoints: ['js/app.js'], bundle: true, write: false, format: 'esm', target: 'es2022',
        platform: 'browser', minify: true, legalComments: 'inline',
        define: {
            PUBLIC_SUPABASE_URL: JSON.stringify(url), PUBLIC_SUPABASE_KEY: JSON.stringify(key),
            PUBLIC_LEGAL: JSON.stringify(legal),
        },
    }),
]);
const assets = [
    'manifest.webmanifest', 'css/theme-nova.css', 'css/styles.css', 'css/painel.css',
    ...icons.filter(icon => /^[a-z0-9-]+\.(png|webp|svg)$/.test(icon)).sort().map(icon => 'icons/' + icon),
];
const files = new Map(await Promise.all(assets.map(async path => [path, await readFile(path)])));
files.set('index.html', entry.replace('__SUPABASE_ORIGIN__', url));
files.set('js/app.js', bundle.outputFiles[0].contents);
const hash = createHash('sha256').update(worker);
for (const [path, body] of files) hash.update(path).update(body);
files.set('sw.js', worker.replace('__HASH__', hash.digest('hex').slice(0,16))
    .replace('/*__SHELL__*/ []', JSON.stringify([...files.keys()])));

if (serve) {
    const types = {
        '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json',
        '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml',
    };
    const headers = Object.fromEntries(JSON.parse(config).headers[0].headers.map(h => [h.key, h.value]));
    const port = Number(env.PORT ?? 3000);
    createServer((req,res) => {
        const path = req.url.split('?')[0].slice(1) || 'index.html';
        if (!files.has(path) || !['GET','HEAD'].includes(req.method)) return res.writeHead(404).end();
        res.writeHead(200, { ...headers, 'Content-Type': types[extname(path)], 'Cache-Control': 'no-store' });
        res.end(files.get(path));
    }).listen(port, '127.0.0.1', () => console.info('NOVA Vitrine em http://127.0.0.1:' + port));
} else {
    // Nunca publique arquivos antigos que tenham sobrado em dist.
    const existing = await readdir('dist', { recursive:true, withFileTypes:true }).catch(error => {
        if (error.code !== 'ENOENT') throw error;
        return [];
    });
    for (const entry of existing) {
        const path = (entry.parentPath + '/' + entry.name).replaceAll('\\','/').replace(/^dist\//,'');
        if (entry.isSymbolicLink() || (!entry.isDirectory() && !files.has(path))) throw new Error('Saída inesperada em dist. Use uma pasta limpa.');
    }
    await Promise.all([...files].map(async ([path, body]) => {
        await mkdir(dirname('dist/' + path), {recursive: true});
        await writeFile('dist/' + path, body);
    }));
    console.info('Distribuição gerada com ' + files.size + ' arquivos públicos.');
}
