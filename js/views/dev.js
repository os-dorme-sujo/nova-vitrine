import { auth } from '../firebase.js';
import { signOut } from '../sdk.js';
import { go } from '../router.js';
import { esc, icon, markSvg, toast, bindForm, field, UserError, friendly } from '../util.js';
import { isDev, signInDev, resetDevCache, BAD_LOGIN } from '../dev/access.js';
import { stopMirror } from '../dev/mirror.js';
import { tabGeral, tabLojas, tabMonitor, tabFlags, tabAuditoria, tabEquipa } from '../dev/tabs.js';
import { tabRede, tabTestes } from '../dev/tools.js';
import { tabPopularidade } from '../dev/popularity.js';
import { installPalette } from '../dev/palette.js';
import { exportLogs } from '../dev/export.js';

const TABS = [
  { key: 'geral', label: 'Visão geral', icon: 'dashboard', render: tabGeral, keywords: 'inicio saude ambiente cache pwa service worker' },
  { key: 'lojas', label: 'Lojas', icon: 'store', render: tabLojas, keywords: 'seed mock seeder gerar espelho pedidos' },
  { key: 'monitor', label: 'Monitor', icon: 'trending', render: tabMonitor, keywords: 'logs telemetria erros eventos' },
  { key: 'rede', label: 'Rede e falhas', icon: 'clock', render: tabRede, keywords: 'latencia atraso offline chaos simulador unavailable timeout' },
  { key: 'testes', label: 'Crash test', icon: 'shield', render: tabTestes, keywords: 'erro excecao unhandledrejection permissao csp injetor' },
  { key: 'flags', label: 'Feature flags', icon: 'tag', render: tabFlags, keywords: 'manutencao combos cupons' },
  { key: 'popularidade', label: 'Popularidade', icon: 'layers', render: tabPopularidade, keywords: 'ranking ranqueamento score lojas ordem posicao' },
  { key: 'auditoria', label: 'Auditoria', icon: 'orders', render: tabAuditoria, keywords: 'pedidos resgates cupons' },
  { key: 'equipa', label: 'Equipa', icon: 'user', render: tabEquipa, keywords: 'devs credenciais notas scratchpad' },
];
// Atalhos de rota: /#/dev-painel/seed abre a aba Lojas, onde fica o gerador de lojas mock.
const ALIASES = { seed: 'lojas', logs: 'monitor', chaos: 'rede', crash: 'testes', ranking: 'popularidade', popularity: 'popularidade' };

// O tema do dev é escopado em main.dev-theme; o CSS é carregado só quando alguém entra na área dev.
function applyTheme(ctx) {
  if (!document.getElementById('dev-css')) {
    const link = document.createElement('link');
    link.id = 'dev-css';
    link.rel = 'stylesheet';
    link.href = 'css/dev.css';
    document.head.append(link);
  }
  ctx.root.classList.add('dev-theme');
  ctx.onCleanup(() => ctx.root.classList.remove('dev-theme'));
}

export async function devLoginView(ctx) {
  const { root } = ctx;
  if (auth.currentUser && (await isDev())) { go('dev-painel'); return; }
  if (!ctx.isCurrent()) return;
  applyTheme(ctx);

  root.innerHTML = `
    <section class="auth">
      <a class="auth-brand" href="#/">${markSvg('mark')}<span>NOVA VITRINE</span></a>
      <div class="auth-card">
        <h1>Acesso dev</h1>
        <p class="muted">Área restrita aos programadores da plataforma.</p>
        <form id="devlogin">
          <p class="form-error" role="alert" tabindex="-1" hidden></p>
          ${field('username', 'Utilizador', 'autocomplete="username" autocapitalize="none" spellcheck="false" required maxlength="30"')}
          ${field('password', 'Palavra-passe', 'type="password" autocomplete="current-password" required')}
          <button class="btn btn-primary btn-block" type="submit">Entrar</button>
        </form>
      </div>
    </section>`;

  bindForm(root.querySelector('#devlogin'), async (fd) => {
    const ok = await signInDev(String(fd.get('username')).trim().toLowerCase(), String(fd.get('password')));
    if (!ok) throw new UserError(BAD_LOGIN);
    go('dev-painel');
  });
}

export async function devPanelView(ctx) {
  const user = auth.currentUser;
  if (!user || !(await isDev(user))) { go('jheyriq'); return; }
  if (!ctx.isCurrent()) return;
  applyTheme(ctx);
  stopMirror(false);

  const wanted = ALIASES[ctx.params.tab] ?? ctx.params.tab;
  const current = TABS.find((t) => t.key === wanted) ?? TABS[0];
  const dev = { uid: user.uid, name: user.email?.split('@')[0] ?? 'dev' };

  ctx.root.innerHTML = `
    <section class="page admin">
      <aside class="admin-nav">
        <p class="admin-store">Painel dev</p>
        <p class="muted small">Sessão de <strong>${esc(dev.name)}</strong></p>
        <nav aria-label="Painel dev">${TABS.map((t) =>
          `<a href="#/dev-painel/${t.key}" ${t.key === current.key ? 'aria-current="page"' : ''}>${icon(t.icon)}<span>${t.label}</span></a>`).join('')}</nav>
        <p class="muted small dev-hint">Ctrl+K abre a barra de comandos.</p>
        <button class="btn btn-secondary btn-block dev-logout" type="button" id="logout">Terminar sessão</button>
      </aside>
      <div class="admin-main" id="panel"></div>
    </section>`;

  const panel = ctx.root.querySelector('#panel');
  ctx.root.querySelector('#logout').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      stopMirror(false);
      resetDevCache();
      await signOut(auth);
      go('jheyriq');
    } catch (err) {
      toast(friendly(err), 'error');
      btn.disabled = false;
    }
  });

  installPalette(ctx, [
    ...TABS.map((t) => ({ label: t.label, hint: `#/dev-painel/${t.key}`, keywords: t.keywords, run: () => { location.hash = `#/dev-painel/${t.key}`; } })),
    { label: 'Exportar logs do monitor (.json)', hint: 'Download', keywords: 'telemetria baixar eventos', run: exportLogs },
    { label: 'Abrir vitrine pública', hint: '#/', keywords: 'lojas clientes sair painel', run: () => { location.hash = '#/'; } },
  ]);

  current.render(panel, ctx, dev);
}