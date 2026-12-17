// Movimento da interface. Os tempos (ms) e as curvas pertencem ao tema.
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const theme = getComputedStyle(document.documentElement);
const timing = (key) => Math.min(350, parseFloat(theme.getPropertyValue('--duration-' + key)) || 150);
const durations = { control: timing('control'), card: timing('card'), rebound: timing('rebound') };
const easeOut = theme.getPropertyValue('--ease-out').trim() || 'ease-out';
const animations = new Map();

export function motion(element, frames, timing) {
    if (!element?.animate || reduce.matches) return null;
    animations.get(element)?.cancel();
    const animation = element.animate(frames, { duration: durations[timing], easing: easeOut });
    animations.set(element, animation);
    const release = () => {
        if (animations.get(element) === animation) animations.delete(element);
    };
    animation.finished.then(release, release);
    return animation;
}

reduce.addEventListener?.('change', () => {
    if (reduce.matches) {
        for (const animation of animations.values()) animation.cancel();
    }
});

export function swapIcon(icon) {
    motion(icon, [
        { filter: 'blur(2.5px)', opacity: .25, transform: 'scale(.72)' },
        { filter: 'blur(0)', opacity: 1, transform: 'scale(1)' },
    ], 'control');
}

// :active cobre a pressão longa. O retorno também aparece em toques breves e ativações por teclado.
export function pulse(button) {
    if (!button || button.matches(':disabled, [aria-disabled="true"]')) return;
    motion(button, [{ transform: 'scale(.96)' }, { transform: 'scale(1)' }], 'control');
}

function installNavigation(header) {
    let anchor = 0;
    let frame = 0;
    const reveal = () => {
        anchor = Math.max(0, window.scrollY);
        header.classList.remove('retracted');
    };
    const update = () => {
        frame = 0;
        const y = Math.max(0, window.scrollY);
        if (y <= 64 || y < anchor - 8 || header.contains(document.activeElement)) {
            reveal();
        } else if (y > anchor + 22) {
            anchor = y;
            header.classList.add('retracted');
        }
    };
    window.addEventListener('scroll', () => {
        if (!frame) frame = requestAnimationFrame(update);
    }, { passive: true });
    header.addEventListener('focusin', reveal);
    header.addEventListener('pointerenter', reveal);
    window.addEventListener('hashchange', reveal);
    window.addEventListener('resize', reveal);
}

// Escolhe o primeiro eixo realmente rolável. Não captura o gesto nem interfere no zoom.
const scrollers = '.chips, .hscroll, .modal-body, .table-wrap, .chart-card, .admin-nav, .admin-nav nav, .palette-list, .bar nav';

function scrollEdge(target, horizontal, delta) {
    if (target.closest('textarea, select, input, [contenteditable]')) return null;
    let box = target.closest(scrollers);
    while (box) {
        const range = horizontal ? box.scrollWidth - box.clientWidth : box.scrollHeight - box.clientHeight;
        if (range > 1) {
            const position = horizontal ? box.scrollLeft : box.scrollTop;
            return (delta < 0 ? position <= 1 : position >= range - 1) ? box : null;
        }
        box = box.parentElement?.closest(scrollers);
    }
    if (horizontal || target.closest('dialog') || document.querySelector('dialog[open]')) return null;
    const root = document.scrollingElement;
    if (!root || root.scrollHeight <= root.clientHeight + 1) return null;
    if (delta < 0 && root.scrollTop <= 1) return document.getElementById('main');
    if (delta > 0 && root.scrollTop + root.clientHeight >= root.scrollHeight - 1) {
        return document.getElementById('site-footer');
    }
    return null;
}

function installElasticScroll() {
    let touch = null;
    let frame = 0;
    let distance = 0;
    const translate = (x, value) => x ? 'translate3d(' + value + 'px,0,0)' : 'translate3d(0,' + value + 'px,0)';
    const settle = () => {
        cancelAnimationFrame(frame);
        frame = 0;
        if (touch?.box) {
            const { box, horizontal } = touch;
            box.style.removeProperty('transform');
            motion(box, [
                { transform: translate(horizontal, distance) },
                { transform: translate(horizontal, -distance * .08), offset: .78 },
                { transform: 'none' },
            ], 'rebound');
        }
        distance = 0;
        touch = null;
    };

    const passive = { passive: true };
    document.addEventListener('wheel', (event) => {
        if (reduce.matches || event.ctrlKey || touch || event.defaultPrevented) return;
        const horizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY) || event.shiftKey;
        const delta = horizontal ? event.deltaX || event.deltaY : event.deltaY;
        if (!delta) return;
        const box = scrollEdge(event.target, horizontal, delta);
        if (!box || animations.has(box)) return;
        const shift = -Math.sign(delta) * Math.min(12, 4 + Math.abs(delta) * .08);
        motion(box, [
            { transform: 'none' },
            { transform: translate(horizontal, shift), offset: .3 },
            { transform: 'none' },
        ], 'rebound');
    }, passive);

    // O Safari do iOS já aplica elasticidade nativa ao gesto.
    if (CSS.supports('-webkit-touch-callout', 'none')) return;
    document.addEventListener('touchstart', (event) => {
        if (touch) settle();
        if (reduce.matches || event.touches.length !== 1) return;
        const finger = event.touches[0];
        touch = { x: finger.clientX, y: finger.clientY, target: event.target };
    }, passive);
    document.addEventListener('touchmove', (event) => {
        if (!touch) return;
        if (reduce.matches || event.touches.length !== 1) { settle(); return; }
        const finger = event.touches[0];
        const dx = touch.x - finger.clientX;
        const dy = touch.y - finger.clientY;
        touch.x = finger.clientX;
        touch.y = finger.clientY;
        const horizontal = touch.horizontal ?? (Math.abs(dx) > Math.abs(dy));
        const delta = horizontal ? dx : dy;
        if (!delta) return;
        if (!touch.box) {
            touch.box = scrollEdge(touch.target, horizontal, delta);
            if (!touch.box) return;
            touch.horizontal = horizontal;
            animations.get(touch.box)?.cancel();
        }
        const next = distance - delta * .24;
        if (distance && next * distance <= 0) { settle(); return; }
        distance = Math.max(-20, Math.min(20, next));
        if (!frame) frame = requestAnimationFrame(() => {
            frame = 0;
            touch.box.style.transform = translate(horizontal, distance);
        });
    }, passive);
    document.addEventListener('touchend', settle, passive);
    document.addEventListener('touchcancel', settle, passive);
    reduce.addEventListener?.('change', settle);
    window.addEventListener('hashchange', settle);
}

export function installInteractions(header) {
    document.addEventListener('click', (event) => {
        pulse(event.target.closest('button, .btn, .nav-link, .admin-nav a, summary, [role="button"], [role="option"], input[type="submit"], input[type="button"]'));
    }, true);
    document.addEventListener('toggle', (event) => {
        if (event.target.matches('details')) swapIcon(event.target.querySelector('summary .disclosure-icon'));
    }, true);
    installNavigation(header);
    installElasticScroll();
}
