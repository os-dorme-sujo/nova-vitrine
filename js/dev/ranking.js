// Popularidade e ranqueamento (sem DOM). O score (0 a 100) vive só em dev_popularity/{storeId}, legível apenas por devs.
// A vitrine pública recebe somente stores/{id}.rankScore: um inteiro que preserva a ordem exata, sem revelar score, vendas ou modo.
import { db } from '../firebase.js';
import {
  collection, collectionGroup, doc, getDocs, getCountFromServer, query, where, limit, writeBatch, serverTimestamp, deleteField,
} from '../sdk.js';

export const REVIEW_LIMIT = 5000;
const PRIOR = 50;
const BATCH_SIZE = 400;
const COUNT_CHUNK = 20;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

/*
 * Score automático (0 a 100), padrão 50 para lojas sem avaliações e sem vendas.
 *   qualidade = 60% loja + 40% produtos, cada média (0 a 5) virando 0..100 e puxada para 50 conforme o volume:
 *               loja = (n * média * 20 + 5 * 50) / (n + 5), produtos = (m * média * 20 + 10 * 50) / (m + 10)
 *   atividade = 50 + 50 * (1 - e^(-vendas / 50))   (0 vendas = 50; centenas de vendas tendem a 100)
 *   score     = 80% qualidade + 20% atividade
 */
export function autoScore({ storeAvg, storeCount, prodAvg, prodCount, sales }) {
  const shrink = (avg, n, k) => (n * avg * 20 + k * PRIOR) / (n + k);
  const quality = 0.6 * shrink(storeAvg, storeCount, 5) + 0.4 * shrink(prodAvg, prodCount, 10);
  const activity = 50 + 50 * (1 - Math.exp(-sales / 50));
  return Math.round(clamp(0.8 * quality + 0.2 * activity, 0, 100));
}

// Modo manual trava o valor gravado; o automático sempre usa o cálculo atual.
export const effective = (r) => (r.mode === 'manual' ? (r.stored ?? r.auto) : r.auto);

// Hierarquia: 1) popularidade, 2) vendas concluídas, 3) total de avaliações, 4) nome (só para ser determinístico).
// Comparar por tupla equivale a (pop * 1e8 + vendas * 1e4 + avaliações), sem estourar o limite de inteiros.
export const compareRows = (a, b) =>
  effective(b) - effective(a)
  || b.sales - a.sales
  || b.reviewsTotal - a.reviewsTotal
  || a.name.localeCompare(b.name, 'pt-BR');

// rankScore: a melhor loja recebe N, a pior recebe 1. Só a ordem é publicada, então não dá para recuperar o score a partir dele.
export function computeRankScores(rows) {
  const sorted = rows.slice().sort(compareRows);
  return new Map(sorted.map((r, i) => [r.id, sorted.length - i]));
}

function aggregate(snap) {
  const map = new Map();
  snap.docs.forEach((d) => {
    const rating = d.data().rating;
    const sid = d.ref.parent.parent?.id;
    if (!sid || !Number.isFinite(rating)) return;
    const a = map.get(sid) ?? { sum: 0, n: 0 };
    a.sum += rating;
    a.n += 1;
    map.set(sid, a);
  });
  return map;
}

// Vendas concluídas = pedidos com status "entregue", contados no servidor (sem baixar os pedidos).
async function countSales(ids) {
  const sales = new Map();
  let failed = 0;
  for (let i = 0; i < ids.length; i += COUNT_CHUNK) {
    await Promise.all(ids.slice(i, i + COUNT_CHUNK).map(async (id) => {
      try {
        const snap = await getCountFromServer(query(collection(db, 'orders'), where('storeId', '==', id), where('status', '==', 'entregue')));
        sales.set(id, snap.data().count);
      } catch (e) {
        console.error('Falha ao contar vendas', id, e);
        failed += 1;
        sales.set(id, 0);
      }
    }));
  }
  return { sales, failed };
}

export async function loadRankingData() {
  const [stores, pops, storeRev, prodRev] = await Promise.all([
    getDocs(collection(db, 'stores')),
    getDocs(collection(db, 'dev_popularity')),
    getDocs(query(collectionGroup(db, 'storeReviews'), limit(REVIEW_LIMIT))),
    getDocs(query(collectionGroup(db, 'reviews'), limit(REVIEW_LIMIT))),
  ]);
  const { sales, failed } = await countSales(stores.docs.map((d) => d.id));
  const storeAgg = aggregate(storeRev);
  const prodAgg = aggregate(prodRev);
  const popById = new Map(pops.docs.map((d) => [d.id, d.data()]));

  const rows = stores.docs.map((d) => {
    const s = d.data();
    const st = storeAgg.get(d.id) ?? { sum: 0, n: 0 };
    const pr = prodAgg.get(d.id) ?? { sum: 0, n: 0 };
    const pop = popById.get(d.id);
    const storeAvg = st.n ? st.sum / st.n : 0;
    const prodAvg = pr.n ? pr.sum / pr.n : 0;
    const salesCount = sales.get(d.id) ?? 0;
    return {
      id: d.id, name: s.name ?? d.id, city: s.city ?? '', style: s.style ?? '', active: s.active !== false, mock: d.id.startsWith('mock_'),
      storeAvg, storeCount: st.n, prodAvg, prodCount: pr.n, reviewsTotal: st.n + pr.n, sales: salesCount,
      auto: autoScore({ storeAvg, storeCount: st.n, prodAvg, prodCount: pr.n, sales: salesCount }),
      mode: pop?.mode === 'manual' ? 'manual' : 'auto',
      stored: Number.isInteger(pop?.popularity) ? pop.popularity : null,
      storedScore: Number.isInteger(s.rankScore) ? s.rankScore : null,
      legacyRank: s.rankOrder !== undefined, // campo antigo da versão anterior: é removido na próxima sincronização
    };
  });
  return {
    rows,
    reviewsRead: storeRev.size + prodRev.size,
    partial: storeRev.size >= REVIEW_LIMIT || prodRev.size >= REVIEW_LIMIT,
    salesFailed: failed,
  };
}

// Grava os scores automáticos desatualizados e os rankScore que mudaram. Lojas em modo manual nunca são recalculadas.
export async function syncRanking(rows, devName) {
  const scores = computeRankScores(rows);
  const ops = [];
  const done = [];
  for (const r of rows) {
    if (r.mode === 'auto' && r.stored !== r.auto) {
      ops.push((b) => b.set(doc(db, 'dev_popularity', r.id), {
        popularity: r.auto, mode: 'auto', updatedAt: serverTimestamp(), updatedBy: devName,
      }));
      done.push(() => { r.stored = r.auto; });
    }
    const score = scores.get(r.id);
    if (r.storedScore !== score || r.legacyRank) {
      ops.push((b) => b.update(doc(db, 'stores', r.id), r.legacyRank ? { rankScore: score, rankOrder: deleteField() } : { rankScore: score }));
      done.push(() => { r.storedScore = score; r.legacyRank = false; });
    }
  }
  for (let i = 0; i < ops.length; i += BATCH_SIZE) {
    const batch = writeBatch(db);
    ops.slice(i, i + BATCH_SIZE).forEach((op) => op(batch));
    await batch.commit();
  }
  done.forEach((fn) => fn());
  return { writes: ops.length };
}