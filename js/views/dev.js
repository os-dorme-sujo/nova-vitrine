import { command, observe, readFlags, stores } from '../data.js';
import { FLAG_DEFS } from '../flags.js';
import { bindForm, esc, friendly, toast } from '../util.js';

// A autorização é reavaliada no banco em cada operação, inclusive nas leituras.
export async function devPanelView(ctx) {
    const { root } = ctx;
    const denied = () => {
        if (ctx.isCurrent()) root.innerHTML = '<section class="page empty"><h1>Acesso indisponível</h1><a href="#/">Voltar às lojas</a></section>';
    };
    const summary = await command('dev_summary').catch(() => null);
    if (!summary || !ctx.isCurrent()) return denied();
    const [flags, list] = await Promise.all([readFlags(), stores(true)]);
    if (!ctx.isCurrent()) return;
    root.innerHTML = `
        <section class="page">
            <h1>Painel dev</h1>
            <p class="muted">${summary.stores} lojas · ${summary.orders} pedidos · ${summary.redeemed} pedidos com cupom</p>
            <h2>Configurações</h2>
            <div class="panel">${FLAG_DEFS.map(({ key, label, hint }) => `
                <label class="check"><input type="checkbox" data-flag="${key}" ${flags[key] ? 'checked' : ''}>${esc(label)}</label>
                <p class="muted small">${esc(hint)}</p>`).join('')}
            </div>
            <h2>Lojas</h2>
            <button type="button" class="btn btn-secondary" data-auto>Recalcular prioridades por avaliações e entregas</button>
            <div class="grid">${list.map(shop => `
                <form class="panel" data-store="${esc(shop.id)}">
                    <h3>${esc(shop.name)}</h3>
                    <label class="check"><input name="active" type="checkbox" ${shop.active ? 'checked' : ''}>Loja ativa</label>
                    <label class="field">Prioridade de exibição (0 a 100)
                        <input name="score" type="number" min="0" max="100" required value="${shop.rankScore}">
                    </label>
                    <button class="btn btn-secondary" type="submit">Salvar loja</button>
                </form>`).join('') || '<p class="muted">Nenhuma loja cadastrada.</p>'}
            </div>
            <h2>Notas da equipe</h2>
            <form class="panel" id="notes">
                <label class="field">Notas internas<textarea name="notes" maxlength="4000" rows="5">${esc(summary.notes)}</textarea></label>
                <button type="submit" class="btn btn-secondary">Salvar notas</button>
            </form>
        </section>`;
    ctx.onCleanup(observe(() => command('dev_summary'), () => {}, denied));
    root.querySelector('[data-auto]').onclick = async () => {
        if (!confirm('Substituir todas as prioridades manuais pelo cálculo automático?')) return;
        try {
            await command('dev_auto');
            if (ctx.isCurrent()) location.reload();
        } catch (error) { toast(friendly(error), 'error'); }
    };
    root.querySelectorAll('[data-flag]').forEach(input => input.addEventListener('change', async () => {
        input.disabled = true;
        try {
            await command('dev_flags', { [input.dataset.flag]: input.checked });
        } catch (error) {
            input.checked = !input.checked;
            toast(friendly(error), 'error');
        } finally { input.disabled = false; }
    }));
    root.querySelectorAll('form[data-store]').forEach(form => {
        const shop = list.find(s => s.id === form.dataset.store);
        bindForm(form, async fd => {
            await command('dev_store', {
                storeId: shop.id, version: shop.version, active: fd.has('active'), score: Number(fd.get('score')),
            });
            shop.version++;
            toast('Loja atualizada.');
        });
    });
    bindForm(root.querySelector('#notes'), async fd => {
        await command('dev_notes', { notes: String(fd.get('notes')).trim() });
        toast('Notas salvas.');
    });
}
