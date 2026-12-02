import { db, auth } from '../firebase.js';
import {
  initializeApp, getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, deleteUser,
  doc, getDoc, setDoc, serverTimestamp,
} from '../sdk.js';
import { firebaseConfig } from '../firebase-config.js';
import { session, refreshSession } from '../state.js';
import { UserError } from '../util.js';

/*
 * Cada dev é um utilizador real do Firebase Auth (o "utilizador" vira um e-mail interno).
 * Ser dev equivale a existir dev_users/{uid}. Quem decide o acesso são as regras do Firestore.
 */

const EMAIL_DOMAIN = 'devs.nova-vitrine.test';
export const USER_RE = /^[a-z0-9._-]{3,30}$/;
export const BAD_LOGIN = 'Utilizador ou palavra-passe incorretos.';
export const devEmail = (username) => `${username}@${EMAIL_DOMAIN}`;

let cache = { uid: null, ok: false };
export const resetDevCache = () => { cache = { uid: null, ok: false }; };

export async function isDev(user = auth.currentUser) {
  if (!user) return false;
  if (cache.uid === user.uid) return cache.ok;
  const snap = await getDoc(doc(db, 'dev_users', user.uid));
  cache = { uid: user.uid, ok: snap.exists() };
  return cache.ok;
}

// Devolve true quando o login é de um dev. Se não for, a sessão é encerrada e devolve false.
// session.busy impede o listener de sessão de re-renderizar no meio da verificação.
export async function signInDev(username, password) {
  if (!USER_RE.test(username) || !password) throw new UserError(BAD_LOGIN);
  session.busy = true;
  let ok = false;
  try {
    const { user } = await signInWithEmailAndPassword(auth, devEmail(username), password);
    resetDevCache();
    ok = await isDev(user).catch(() => false);
    if (!ok) await signOut(auth);
  } finally {
    session.busy = false;
  }
  await refreshSession();
  return ok;
}

// Criar um utilizador no Auth faz login nele. Uma segunda instância do app evita derrubar a sessão do dev atual.
let provisioner = null;
const provisionerAuth = () => (provisioner ??= getAuth(initializeApp(firebaseConfig, 'dev-provisioner')));

export async function registerDev(username, password) {
  if (!USER_RE.test(username)) throw new UserError('Utilizador: 3 a 30 caracteres entre a-z, 0-9, ponto, hífen e sublinhado.');
  if (password.length < 8) throw new UserError('A palavra-passe precisa de ao menos 8 caracteres.');
  const secondary = provisionerAuth();
  let cred;
  try {
    cred = await createUserWithEmailAndPassword(secondary, devEmail(username), password);
  } catch (e) {
    if (e?.code === 'auth/email-already-in-use') throw new UserError('Este utilizador já existe.');
    throw e;
  }
  try {
    await setDoc(doc(db, 'dev_users', cred.user.uid), {
      username, createdBy: auth.currentUser.uid, createdAt: serverTimestamp(),
    });
  } catch (e) {
    await deleteUser(cred.user).catch(() => {});
    throw e;
  } finally {
    await signOut(secondary).catch(() => {});
  }
}