import { telemetry } from '../telemetry.js';
import { toast } from '../util.js';

// Baixa os eventos que o monitor guarda em memória (máx. 200). As URLs já vêm sem query string nem hash.
export function exportLogs() {
  const entries = telemetry.entries();
  if (!entries.length) { toast('Nenhum evento para exportar.', 'error'); return; }
  const payload = {
    exportedAt: new Date().toISOString(),
    app: 'NOVA Vitrine',
    environment: ['localhost', '127.0.0.1'].includes(location.hostname) ? 'local' : 'production',
    userAgent: navigator.userAgent,
    online: navigator.onLine,
    count: entries.length,
    entries: entries.map((e) => ({
      id: e.id, at: new Date(e.at).toISOString(), kind: e.kind, message: e.message, detail: e.detail,
    })),
  };
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `nova-vitrine-telemetria-${stamp}.json`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(`${entries.length} eventos exportados.`);
}