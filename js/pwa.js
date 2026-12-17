import { openModal } from './util.js';

const notify = () => window.dispatchEvent(new Event('pwa:changed'));

// O estado da rede é uma indicação do navegador, sem alterar a sessão ou o Firestore.
export function initConnectionStatus() {
  const status = document.getElementById('connection-status');
  if (!status) return;
  const offlineMessage = status.textContent;
  let hideTimer;
  const update = () => {
    clearTimeout(hideTimer);
    const online = navigator.onLine;
    status.classList.toggle('online', online);
    status.textContent = online ? 'Conexão restabelecida.' : offlineMessage;
    status.hidden = false;
    if (online) hideTimer = setTimeout(() => { status.hidden = true; }, 3000);
  };
  window.addEventListener('online', update);
  window.addEventListener('offline', update);
  if (!navigator.onLine) update();
}

/* ---------- Instalação ---------- */

let deferredPrompt = null;
let installed = false;

export const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

const isIos = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

// 'native': o navegador liberou o prompt. 'ios': Safari não tem prompt, mostramos o passo a passo.
// null: já instalado, rodando como app ou sem suporte, então o botão fica oculto.
export function installMode() {
  if (installed || isStandalone()) return null;
  if (deferredPrompt) return 'native';
  return isIos() ? 'ios' : null;
}

export async function promptInstall() {
  const mode = installMode();
  if (mode === 'ios') {
    openModal('Instalar a NOVA Vitrine', `
      <ol>
        <li>Toque no botão <strong>Compartilhar</strong> do Safari.</li>
        <li>Escolha <strong>Adicionar à Tela de Início</strong>.</li>
        <li>Toque em <strong>Adicionar</strong>.</li>
      </ol>
      <p class="muted small">O app passa a abrir em tela cheia, como qualquer outro aplicativo.</p>`);
    return;
  }
  if (mode !== 'native') return;
  const event = deferredPrompt;
  deferredPrompt = null; // o evento só pode ser usado uma vez
  try {
    await event.prompt();
    const { outcome } = await event.userChoice;
    if (outcome === 'accepted') installed = true;
  } catch (e) {
    console.error('Falha no prompt de instalação', e);
  }
  notify();
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  notify();
});
window.addEventListener('appinstalled', () => {
  installed = true;
  deferredPrompt = null;
  notify();
});
window.matchMedia('(display-mode: standalone)').addEventListener?.('change', notify);

/* ---------- Service worker e atualização ---------- */

let updateRequested = false;
let reloading = false;

function showUpdateBanner(worker) {
  const el = document.getElementById('update-banner');
  if (!el) return;
  el.innerHTML = '<span>Nova versão disponível</span><button type="button" class="btn btn-primary btn-small" data-update>Atualizar agora</button>';
  el.hidden = false;
  document.body.classList.add('has-update');
  el.querySelector('[data-update]').addEventListener('click', (e) => {
    e.currentTarget.disabled = true;
    e.currentTarget.textContent = 'Atualizando...';
    updateRequested = true;
    worker.postMessage({ type: 'SKIP_WAITING' });
  }, { once: true });
}

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const hadController = !!navigator.serviceWorker.controller;

  // O novo worker assumiu o controle: recarrega para o app e o cache ficarem na mesma versão.
  // Na primeira instalação (sem controlador anterior) não há o que recarregar.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading || !(hadController || updateRequested)) return;
    reloading = true;
    window.location.reload();
  });

  const register = async () => {
    try {
      const reg = await navigator.serviceWorker.register('sw.js');
      if (reg.waiting && navigator.serviceWorker.controller) showUpdateBanner(reg.waiting);
      reg.onupdatefound = () => {
        const incoming = reg.installing;
        if (!incoming) return;
        incoming.addEventListener('statechange', () => {
          if (incoming.state === 'installed' && navigator.serviceWorker.controller) showUpdateBanner(reg.waiting ?? incoming);
        });
      };
      const check = () => reg.update().catch(() => {});
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
      setInterval(check, 60 * 60 * 1000);
    } catch (e) {
      console.error('Falha ao registrar o service worker', e);
    }
  };
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}
