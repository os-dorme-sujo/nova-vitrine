// Monitor local de eventos. Fica só na memória desta aba (últimos 200) e não envia nada a nenhum servidor.
const MAX = 200;
const entries = [];
const listeners = new Set();
const nativeError = console.error.bind(console);
let seq = 0;
let installed = false;

export const telemetry = {
  entries: () => entries.slice(),
  subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  clear() { entries.length = 0; emit(); },
};

function emit() {
  listeners.forEach((fn) => {
    try { fn(); } catch (e) { nativeError('Falha em listener do monitor', e); }
  });
}

function push(kind, message, detail = '') {
  entries.push({
    id: ++seq, at: Date.now(), kind,
    message: String(message ?? '').slice(0, 300), detail: String(detail ?? '').slice(0, 600),
  });
  if (entries.length > MAX) entries.shift();
  emit();
}

// Remove query string e hash: as URLs do Firebase carregam chaves e tokens.
const cleanUrl = (v) => {
  try {
    const u = new URL(String(v ?? ''), location.href);
    return u.origin + u.pathname;
  } catch {
    return '';
  }
};

function describe(arg) {
  if (arg && typeof arg === 'object' && 'message' in arg) return `${arg.code ?? arg.name ?? 'Erro'}: ${arg.message}`;
  if (arg && typeof arg === 'object') {
    try { return JSON.stringify(arg); } catch { return String(arg); }
  }
  return String(arg);
}

const FIRESTORE_CODES = new Set([
  'unavailable', 'deadline-exceeded', 'resource-exhausted', 'failed-precondition', 'unauthenticated', 'aborted', 'internal',
]);

function capture(args) {
  // O handler global do app.js já passa por aqui como promise rejeitada.
  if (typeof args[0] === 'string' && args[0].startsWith('Erro não tratado:')) return;
  const label = typeof args[0] === 'string' ? args[0] : '';
  const coded = args.find((a) => a && typeof a === 'object' && typeof a.code === 'string');
  if (coded?.code === 'permission-denied') push('permissao', describe(coded), label);
  else if (coded && FIRESTORE_CODES.has(coded.code)) push('firestore', describe(coded), label);
  else push('log', args.map(describe).join(' '));
}

export function installTelemetry() {
  if (installed) return;
  installed = true;

  console.error = (...args) => {
    nativeError(...args);
    try { capture(args); } catch { /* o log original nunca pode quebrar */ }
  };

  window.addEventListener('error', (e) => push('erro', e.message, `${cleanUrl(e.filename)}:${e.lineno}:${e.colno}`));
  window.addEventListener('unhandledrejection', (e) => {
    push(e.reason?.code === 'permission-denied' ? 'permissao' : 'promise', describe(e.reason));
  });
  document.addEventListener('securitypolicyviolation', (e) => {
    push('csp', e.violatedDirective, /^https?:/.test(e.blockedURI) ? cleanUrl(e.blockedURI) : e.blockedURI);
  });
  window.addEventListener('offline', () => push('rede', 'Conexão perdida'));
  window.addEventListener('online', () => push('rede', 'Conexão restabelecida'));

  const nativeFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = cleanUrl(typeof input === 'string' ? input : input?.url);
    try {
      const res = await nativeFetch(input, init);
      if (res.status >= 400) push('rede', `HTTP ${res.status}`, url);
      return res;
    } catch (e) {
      if (e?.name !== 'AbortError') push('rede', e?.message ?? 'Falha de rede', url);
      throw e;
    }
  };
}