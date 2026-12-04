import {
  initializeApp, getAuth, initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
} from './sdk.js';
import { firebaseConfig, appCheckSiteKey } from './firebase-config.js';

export const app = initializeApp(firebaseConfig);

// Firebase App Check (opcional, desligado enquanto appCheckSiteKey estiver vazia).
// Passos: 1) console do Firebase > App Check > registrar o app web com reCAPTCHA v3 e copiar a chave do site;
// 2) colar a chave em appCheckSiteKey (js/firebase-config.js); 3) testar, e só então ativar a aplicação (enforcement)
// para Firestore e Authentication. Em localhost, registre o token de depuração que aparece no console.
if (appCheckSiteKey) {
  if (['localhost', '127.0.0.1'].includes(location.hostname)) self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
  const { initializeAppCheck, ReCaptchaV3Provider } = await import('https://www.gstatic.com/firebasejs/11.0.2/firebase-app-check.js');
  initializeAppCheck(app, { provider: new ReCaptchaV3Provider(appCheckSiteKey), isTokenAutoRefreshEnabled: true });
}
export const auth = getAuth(app);
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});