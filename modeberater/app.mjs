import { catalog } from './catalog.mjs';
import { occasions, recommend, slotNames, slots, styles } from './adviser.mjs';

const $ = id => document.getElementById(id);
const form = $('brief');
const products = new Map(catalog.map(product => [product.id, product]));
const number = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
const euros = cents => number.format(cents / 100);
const swapLabels = { top: 'Oberteil tauschen', bottom: 'Hose tauschen', shoes: 'Schuhe tauschen' };

const state = { result: null, request: null, seen: [], busy: false, remote: false };

function readForm() {
    return { occasion: $('occasion').value, style: $('style').value, budget: Math.round($('budget').valueAsNumber * 100) };
}

function changed() {
    const formData = readForm();
    return state.request && Object.keys(formData).some(key => formData[key] !== state.request[key]);
}

function notice(message = '') {
    $('notice').textContent = message;
    $('notice').hidden = !message;
}

function updateButtons() {
    const blockAlternatives = state.busy || changed();
    $('alternative').disabled = Boolean(blockAlternatives);
    form.querySelector('button').disabled = state.busy;
    for (const button of $('outfit').querySelectorAll('button')) button.disabled = Boolean(blockAlternatives);
    $('results').setAttribute('aria-busy', String(state.busy));
}

function render(result, source = '') {
    state.result = result;
    for (const id of ['total', 'reason', 'look-meta', 'alternative']) $(id).hidden = !result;
    $('outfit').replaceChildren();
    if (!result) return;

    $('look-price').textContent = euros(result.total);
    $('look-meta').textContent = `${occasions[state.request.occasion]} · ${styles[state.request.style]} · Budget ${euros(state.request.budget)}${source ? ` · ${source}` : ''}`;
    $('reason').textContent = result.reason;
    for (const id of result.itemIds) {
        const product = products.get(id);
        const fragment = $('product-card').content.cloneNode(true);
        const art = fragment.querySelector('.card-image');
        art.style.setProperty('--tile-x', `${(product.illustration % 4) * 100 / 3}%`);
        art.style.setProperty('--tile-y', `${Math.floor(product.illustration / 4) * 50}%`);
        fragment.querySelector('.category').textContent = slotNames[product.slot];
        fragment.querySelector('.shop').textContent = product.shop;
        fragment.querySelector('h3').textContent = product.name;
        fragment.querySelector('.colour').textContent = `${product.brand} · ${product.color}`;
        fragment.querySelector('.card-price').textContent = euros(product.price);
        const link = fragment.querySelector('.shop-link');
        link.href = product.url;
        link.setAttribute('aria-label', `${product.name} bei ${product.shop} ansehen`);
        const swap = fragment.querySelector('.swap');
        swap.id = `swap-${product.slot}`;
        swap.textContent = swapLabels[product.slot];
        swap.addEventListener('click', () => run('swap', product.slot));
        $('outfit').append(fragment);
    }
}

function usableResponse(result, request) {
    if (!result?.ok || !Array.isArray(result.itemIds) || result.itemIds.length !== slots.length || typeof result.reason !== 'string') return false;
    const items = result.itemIds.map(id => products.get(id));
    if (items.some((item, index) => !item || item.slot !== slots[index] || !item.fit[request.occasion])) return false;
    if (result.key !== result.itemIds.join('|') || items.reduce((sum, item) => sum + item.price, 0) !== result.total || result.total > request.budget) return false;
    if (request.previous?.includes(result.key)) return false;
    return request.action !== 'swap' || slots.every((slot, index) => (
        (result.itemIds[index] !== request.current[index]) === (slot === request.slot)
    ));
}

async function ask(request) {
    if (state.remote) {
        try {
            const response = await fetch('./api/outfit', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                signal: AbortSignal.timeout(6000), body: JSON.stringify(request),
            });
            const answer = response.ok ? await response.json() : null;
            if (usableResponse(answer, request)) return { answer, source: 'n8n' };
        } catch {
            // The same rules also run in the browser, including on static hosting.
        }
    }
    return { answer: recommend(request), source: '' };
}

function feedbackFor(error) {
    if (error.code === 'no-more') return 'Du hast alle passenden Kombinationen für diese Auswahl gesehen.';
    if (error.code === 'no-swap') {
        return error.minimum ? `Mit den beiden anderen Stücken kostet die günstigste Alternative ${euros(error.minimum)}.`
            : 'Für dieses Teil gibt es im Katalog gerade keine passende Alternative.';
    }
    if (error.code === 'no-outfit' && error.minimum) return `Das günstigste vollständige Outfit für diesen Anlass liegt bei ${euros(error.minimum)}.`;
    return 'Prüfe deine Auswahl und gib ein Budget zwischen 1 € und 2.500 € ein.';
}

async function run(action, slot) {
    if (state.busy) return;
    const request = action === 'look' ? readForm() : state.request;
    if (!request) return;
    if (action === 'look') state.seen = [];
    const payload = {
        ...request,
        ...(action === 'swap' ? { action, slot, current: state.result.itemIds } : {}),
        ...(action === 'alternate' ? { previous: state.seen } : {}),
    };

    state.busy = true;
    updateButtons();
    notice();
    try {
        const { answer, source } = await ask(payload);
        if (answer.ok) {
            state.request = request;
            state.seen.push(answer.key);
            render(answer, source);
            if (slot) {
                notice(`${slotNames[slot]} ausgetauscht. Neuer Gesamtpreis ${euros(answer.total)}.`);
            }
        } else {
            if (action === 'look') render(null);
            notice(feedbackFor(answer));
        }
    } finally {
        state.busy = false;
        updateButtons();
        if (slot) $(`swap-${slot}`)?.focus({ preventScroll: true });
    }
}

form.addEventListener('submit', event => {
    event.preventDefault();
    run('look');
});
form.addEventListener('input', () => {
    if (!state.busy) notice(changed() && state.result ? 'Mit „Outfit vorschlagen“ wendest du deine neuen Vorgaben an.' : '');
    updateButtons();
});
$('alternative').addEventListener('click', () => run('alternate'));

if (['127.0.0.1', 'localhost'].includes(location.hostname)) {
    try {
        const response = await fetch('./api/status', { signal: AbortSignal.timeout(1500) });
        if (response.status === 200) state.remote = Boolean((await response.json()).configured);
    } catch {
        // A static preview works without the optional workflow bridge.
    }
}
await run('look');
