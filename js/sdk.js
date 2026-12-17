import { chaos } from './chaos.js';
import * as fs from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js';

const V = '11.0.2';
export { initializeApp } from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js';
export {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  signOut, updateProfile, deleteUser,
  GoogleAuthProvider, OAuthProvider, signInWithPopup, sendPasswordResetEmail,
} from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js';
export {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, collectionGroup, doc, query, where, orderBy, limit, serverTimestamp, deleteField, Timestamp,
} from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js';
export const SDK_VERSION = V;

/* ---------- Chamadas ao Firestore com o simulador de rede (js/chaos.js) ----------
 * Com a simulação desligada, cada função repassa direto para o SDK, sem custo extra. */

const guarded = (kind, fn) => (...args) => (chaos.active() ? chaos.gate(kind).then(() => fn(...args)) : fn(...args));

export const getDoc = guarded('read', fs.getDoc);
export const getDocs = guarded('read', fs.getDocs);
export const getCountFromServer = guarded('read', fs.getCountFromServer);
export const setDoc = guarded('write', fs.setDoc);
export const addDoc = guarded('write', fs.addDoc);
export const updateDoc = guarded('write', fs.updateDoc);
export const deleteDoc = guarded('write', fs.deleteDoc);

export function writeBatch(db) {
  const batch = fs.writeBatch(db);
  const commit = batch.commit.bind(batch);
  batch.commit = async () => {
    await chaos.gate('write');
    return commit();
  };
  return batch;
}

export function onSnapshot(source, ...rest) {
  if (!chaos.active()) return fs.onSnapshot(source, ...rest);
  const i = rest.findIndex((a) => typeof a === 'function');
  if (i < 0) return fs.onSnapshot(source, ...rest);
  const onError = rest[i + 1];
  let off = null;
  let dead = false;
  chaos.gate('read')
    .then(() => { if (!dead) off = fs.onSnapshot(source, ...rest); })
    .catch((e) => { if (!dead && typeof onError === 'function') onError(e); });
  return () => { dead = true; off?.(); };
}
