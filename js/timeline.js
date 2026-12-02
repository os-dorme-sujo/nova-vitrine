import { esc, fmtDate, icon } from './util.js';

const STEPS = [
  ['pendente', 'Criado', 'Pedido enviado à loja'],
  ['confirmado', 'Confirmado', 'A loja confirmou o pedido'],
  ['separando', 'Em separação', 'Seus itens estão sendo separados'],
  ['enviado', 'Enviado', 'Pedido a caminho'],
  ['entregue', 'Entregue', 'Pedido entregue'],
];

export function timelineHtml(o) {
  if (o.status === 'cancelado') {
    return `<p class="flag timeline-cancel">Pedido cancelado${o.updatedAt?.toDate ? ` em ${esc(fmtDate(o.updatedAt))}` : ''}.</p>`;
  }
  const cur = STEPS.findIndex(([k]) => k === o.status);
  return `<ol class="timeline" aria-label="Rastreamento do pedido">${STEPS.map(([key, label, desc], i) => {
    const state = i < cur ? 'done' : i === cur ? 'current' : 'todo';
    const when = i === 0 ? fmtDate(o.createdAt) : i === cur ? fmtDate(o.updatedAt) : '';
    const check = i < cur || (i === cur && key === 'entregue');
    return `<li class="tl-${state}"${state === 'current' ? ' aria-current="step"' : ''}>
      <span class="tl-dot">${check ? icon('check') : ''}</span>
      <div class="tl-text"><strong>${label}</strong>${i <= cur ? `<span class="small">${desc}</span>` : ''}${when ? `<span class="muted small">${esc(when)}</span>` : ''}</div>
    </li>`;
  }).join('')}</ol>`;
}