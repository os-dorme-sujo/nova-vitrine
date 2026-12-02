export const itemUrl = (kind, storeId, id) =>
  `${location.origin}${location.pathname}#/${kind === 'combo' ? 'combo' : 'produto'}/${encodeURIComponent(storeId)}/${encodeURIComponent(id)}`;

export const whatsappUrl = (text) => `https://wa.me/?text=${encodeURIComponent(text)}`;

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Sem permissão da Clipboard API (HTTP, iframe, navegador antigo): usa o método legado.
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.append(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  return ok;
}