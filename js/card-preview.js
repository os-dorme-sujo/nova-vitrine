import { errorHtml, icon } from './util.js';
import { motion } from './interactions.js';

const titles = { loja: 'Vitrine', produto: 'Produto', combo: 'Combo' };
const cards = '.store.card, .product.card, .combo.card, .recent-card';

// Mede só os dois extremos. O layout do catálogo permanece intacto durante o movimento.
function transformCard(dialog, card, opening) {
    if (!card.isConnected || matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
    const from = card.getBoundingClientRect();
    const to = dialog.getBoundingClientRect();
    if (!from.width || !from.height || !to.width || !to.height) return null;
    const x = from.width / to.width;
    const y = from.height / to.height;
    const small = {
        transform: `translate3d(${from.left - to.left}px, ${from.top - to.top}px, 0) scale(${x}, ${y})`,
    };
    const full = { transform: 'none' };
    if (opening) {
        // A cópia é apenas visual, inerte e descartada assim que o conteúdo aparece.
        const face = card.cloneNode(true);
        face.inert = true;
        face.setAttribute('aria-hidden', 'true');
        face.classList.add('preview-face');
        Object.assign(face.style, {
            width: from.width + 'px', height: from.height + 'px',
            transform: `scale(${1 / x}, ${1 / y})`,
        });
        dialog.append(face);
        const fade = motion(face, [{ opacity: 1 }, { opacity: 0 }], 'card');
        if (fade) fade.finished.then(() => face.remove(), () => face.remove());
        else face.remove();
    }
    return motion(dialog, opening ? [small, full] : [full, small], opening ? 'card' : 'control');
}

export function installCardPreviews(catalog, session) {
    const stack = [];
    const toasts = document.getElementById('toasts');
    const closeAll = () => {
        while (stack.length) stack.at(-1).dispose(false);
    };
    window.addEventListener('hashchange', closeAll);

    function expand(card, link, type, params) {
        const dialog = document.createElement('dialog');
        dialog.className = 'modal card-preview';
        dialog.setAttribute('aria-label', titles[type]);
        dialog.innerHTML = `
            <div class="modal-head">
                <h2>${titles[type]}</h2>
                ${session.store ? '' : `<a href="#/carrinho" class="btn btn-ghost">${icon('cart')} Carrinho</a>`}
                <button type="button" class="icon-btn" aria-label="Fechar" data-close autofocus>&times;</button>
            </div>
            <div class="modal-body" tabindex="-1"><p class="loading" role="status">Carregando...</p></div>`;
        const root = dialog.querySelector('.modal-body');
        const previous = toasts.parentElement;
        const cleanups = [];
        let closing = false;
        let entrance;
        const ctx = {
            root, params, preview: true,
            fromStore: stack.at(-1)?.storeId === params.storeId || location.hash === '#/loja/' + params.storeId,
            isCurrent: () => dialog.open && !closing,
            onCleanup(fn) {
                if (this.isCurrent()) cleanups.push(fn);
                else fn();
            },
        };

        function dispose(restore = true) {
            if (!dialog.isConnected) return;
            closing = true;
            stack.pop();
            previous.append(toasts);
            dialog.close();
            dialog.remove();
            for (const cleanup of cleanups) {
                try { cleanup(); } catch (error) { console.error(error); }
            }
            if (restore) {
                const fallback = stack.at(-1)?.root ?? document.getElementById('main');
                (link.isConnected ? link : fallback).focus({ preventScroll: true });
            }
        }
        function collapse() {
            if (closing) return;
            closing = true;
            // Um Esc durante a abertura deve retornar do quadro atual, sem saltar para o fim.
            const reversing = entrance?.playState === 'running' || entrance?.pending;
            if (reversing) entrance.reverse();
            const exit = reversing ? entrance : transformCard(dialog, card, false);
            if (exit) exit.finished.then(() => dispose(), () => dispose());
            else dispose();
        }
        dialog.addEventListener('cancel', (event) => { event.preventDefault(); collapse(); });
        dialog.addEventListener('close', () => dispose(), { once: true });
        dialog.addEventListener('click', (event) => {
            if (event.target === dialog || event.target.closest('[data-close]')) collapse();
        });
        document.body.append(dialog);
        dialog.append(toasts);
        stack.push({ root, dispose, storeId: params.storeId, closing: () => closing });
        dialog.showModal();
        entrance = transformCard(dialog, card, true);

        const view = type === 'loja'
            ? catalog.storefrontView(ctx)
            : catalog.itemView(ctx, type === 'combo' ? 'combo' : 'product');
        view.catch((error) => {
            console.error(error);
            if (ctx.isCurrent()) root.innerHTML = errorHtml;
        });
    }

    document.addEventListener('click', (event) => {
        if (!session.user || event.defaultPrevented || event.button !== 0 ||
            event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
        const card = event.target.closest(cards);
        if (!card || card.inert || event.target.closest('button, input, select, textarea, [role=button]')) return;
        const current = stack.at(-1);
        if (current && (current.closing() || !current.root.contains(card))) return;
        const link = event.target.closest('a[href]') ?? card.querySelector('.card-media');
        if (!link || link.target || link.hasAttribute('download')) return;
        const match = /^#\/(loja|produto|combo)\/([^/]+)(?:\/([^/]+))?$/.exec(link.hash);
        if (!match || (match[1] !== 'loja' && !match[3])) return;
        const params = { storeId: decodeURIComponent(match[2]), id: match[3] && decodeURIComponent(match[3]) };
        event.preventDefault();
        expand(card, link, match[1], params);
    });
    return closeAll;
}
