// Simulador de latência e falhas do Firestore.
// Atua só nas chamadas que o app faz por js/sdk.js, nesta aba. Não mexe na rede real, no servidor
// nem no cache offline do SDK. A configuração fica em sessionStorage e some ao fechar a aba.
const KEY = 'nv:chaos';

export const ERROR_CODES = [
  'unavailable', 'deadline-exceeded', 'resource-exhausted', 'aborted', 'internal', 'permission-denied',
];

const DEFAULTS = {
  enabled: false, latencyMs: 0, jitterMs: 0, errorRate: 0, errorCode: 'unavailable', reads: true, writes: true,
};

const clamp = (v, min, max) => Math.min(max, Math.max(min, Number(v) || 0));

function sanitize(v) {
  const s = { ...DEFAULTS, ...(v && typeof v === 'object' ? v : {}) };
  return {
    enabled: !!s.enabled,
    latencyMs: clamp(s.latencyMs, 0, 30000),
    jitterMs: clamp(s.jitterMs, 0, 30000),
    errorRate: clamp(s.errorRate, 0, 100),
    errorCode: ERROR_CODES.includes(s.errorCode) ? s.errorCode : DEFAULTS.errorCode,
    reads: !!s.reads,
    writes: !!s.writes,
  };
}

function load() {
  try { return sanitize(JSON.parse(sessionStorage.getItem(KEY))); } catch { return { ...DEFAULTS }; }
}

let cfg = load();
const stats = { delayed: 0, failed: 0 };
const listeners = new Set();

function notify() {
  listeners.forEach((fn) => {
    try { fn(); } catch (e) { console.warn('Falha em listener do simulador', e); }
  });
}

function renderBanner() {
  if (!document.body) return;
  let el = document.getElementById('chaos-banner');
  if (!cfg.enabled) { el?.remove(); return; }
  if (!el) {
    el = document.createElement('div');
    el.id = 'chaos-banner';
    el.className = 'update-banner';
    el.setAttribute('role', 'status');
    el.style.top = 'calc(.75rem + env(safe-area-inset-top))';
    el.style.bottom = 'auto';
    el.addEventListener('click', (e) => { if (e.target.closest('[data-off]')) chaos.set({ enabled: false }); });
    document.body.append(el);
  }
  const jitter = cfg.jitterMs ? ` ±${cfg.jitterMs}` : '';
  el.innerHTML = `<span>Simulação de rede ativa: ${cfg.latencyMs}${jitter} ms, ${cfg.errorRate}% ${cfg.errorCode}</span>`
    + '<button type="button" class="btn btn-secondary btn-small" style="border-radius:8px" data-off>Desativar</button>';
}

export const chaos = {
  get: () => ({ ...cfg }),
  stats: () => ({ ...stats }),
  active: () => cfg.enabled,
  subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  set(partial) {
    cfg = sanitize({ ...cfg, ...partial });
    try { sessionStorage.setItem(KEY, JSON.stringify(cfg)); } catch { /* armazenamento indisponível: vale só para esta carga */ }
    renderBanner();
    notify();
  },
  reset() { chaos.set({ ...DEFAULTS }); },
  resetStats() { stats.delayed = 0; stats.failed = 0; notify(); },

  // kind: 'read' | 'write'. Aplica o atraso e, conforme a taxa, lança um erro com o código escolhido.
  async gate(kind) {
    if (!cfg.enabled) return;
    if (kind === 'read' ? !cfg.reads : !cfg.writes) return;
    const wait = cfg.latencyMs + (cfg.jitterMs ? Math.random() * cfg.jitterMs : 0);
    if (wait > 0) {
      stats.delayed += 1;
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
    if (cfg.errorRate > 0 && Math.random() * 100 < cfg.errorRate) {
      stats.failed += 1;
      notify();
      throw Object.assign(new Error(`Falha simulada pelo painel dev (${cfg.errorCode}).`), {
        code: cfg.errorCode, name: 'FirebaseError', simulated: true,
      });
    }
    notify();
  },
};

renderBanner();