import { esc } from '../util.js';

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// commands: [{ label, hint, keywords, run }]. Ctrl+K (ou Cmd+K) abre e fecha a barra enquanto o painel dev está aberto.
export function installPalette(ctx, commands) {
  let dlg = null;

  const open = () => {
    if (dlg) return;
    const opener = document.activeElement;
    dlg = document.createElement('dialog');
    dlg.className = 'modal palette';
    dlg.setAttribute('aria-label', 'Barra de comandos');
    dlg.innerHTML = `
      <input class="palette-input" type="text" role="combobox" aria-expanded="true" aria-controls="palette-list" aria-autocomplete="list"
        placeholder="Buscar aba ou comando" autocomplete="off" autocapitalize="none" spellcheck="false">
      <ul id="palette-list" class="palette-list" role="listbox" aria-label="Comandos"></ul>
      <p class="palette-help muted small">Setas para navegar, Enter para abrir, Esc para fechar.</p>`;
    document.body.append(dlg);

    const input = dlg.querySelector('input');
    const list = dlg.querySelector('ul');
    let shown = [];
    let active = 0;

    const draw = () => {
      const tokens = norm(input.value).split(/\s+/).filter(Boolean);
      shown = commands.filter((c) => {
        const hay = norm(`${c.label} ${c.keywords ?? ''}`);
        return tokens.every((t) => hay.includes(t));
      }).sort((a, b) => Number(norm(b.label).startsWith(tokens[0] ?? '\0')) - Number(norm(a.label).startsWith(tokens[0] ?? '\0')));
      active = Math.min(active, Math.max(0, shown.length - 1));
      list.innerHTML = shown.length
        ? shown.map((c, i) => `<li id="pal-${i}" class="palette-item" role="option" data-i="${i}" aria-selected="${i === active}"><span>${esc(c.label)}</span><small>${esc(c.hint ?? '')}</small></li>`).join('')
        : '<li class="palette-empty muted" role="presentation">Nenhum comando encontrado.</li>';
      if (shown.length) input.setAttribute('aria-activedescendant', `pal-${active}`); else input.removeAttribute('aria-activedescendant');
      list.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
    };

    const run = (i) => {
      const cmd = shown[i];
      if (!cmd) return;
      dlg.close();
      cmd.run();
    };

    input.addEventListener('input', () => { active = 0; draw(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); active = shown.length ? (active + 1) % shown.length : 0; draw(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); active = shown.length ? (active - 1 + shown.length) % shown.length : 0; draw(); }
      else if (e.key === 'Enter') { e.preventDefault(); run(active); }
    });
    list.addEventListener('click', (e) => {
      const li = e.target.closest('[data-i]');
      if (li) run(Number(li.dataset.i));
    });
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener('close', () => {
      dlg.remove();
      dlg = null;
      if (opener instanceof HTMLElement && document.contains(opener)) opener.focus();
    });

    draw();
    dlg.showModal();
    input.focus();
  };

  const onKey = (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (dlg) dlg.close(); else open();
    }
  };
  document.addEventListener('keydown', onKey);
  ctx.onCleanup(() => {
    document.removeEventListener('keydown', onKey);
    dlg?.close();
  });
}