import { catalog } from './catalog.mjs?v=2';
import { occasions, recommend, slotNames, slots, styles } from './adviser.mjs?v=2';
import { mountTryOn } from './try-on.mjs?v=3';
import { garmentTile } from './wardrobe-preview.mjs?v=2';

const $ = id => document.getElementById(id);
const form = $('brief');
const products = new Map(catalog.map(product => [product.id, product]));
const tryOn = mountTryOn(products);
const number = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' });
const euros = cents => number.format(cents / 100);
const swapLabels = { top: 'Swap top', bottom: 'Swap trousers', shoes: 'Swap shoes' };
const budgetPresets = [...form.querySelectorAll('[data-budget]')];
const budgetStatus = $('budget-status');

const state = { result: null, request: null, seen: [], busy: false, remote: false };

function renderComparison() {
    const gallery = $('compare-outfits');
    if (!gallery) return;

    const examples = [
        {
            title: 'Everyday casual', frame: 'left', itemIds: ['dry-tee', 'cargo', 'sneaker'],
            description: 'The model wears a dark green T-shirt, olive cargo trousers and white sneakers.',
        },
        {
            title: 'Refined evening', frame: 'right', itemIds: ['cream-shirt', 'greige-pleated', 'citytray'],
            description: 'The same model wears a cream shirt, greige tailored trousers and brown leather Derby shoes.',
        },
    ];

    for (const example of examples) {
        const items = example.itemIds.map(id => products.get(id));
        const card = $('comparison-card').content.cloneNode(true);
        card.querySelector('article').dataset.frame = example.frame;
        card.querySelector('img').alt = example.description;
        card.querySelector('h3').textContent = example.title;
        card.querySelector('.comparison-price strong').textContent = euros(items.reduce((total, item) => total + item.price, 0));
        const list = card.querySelector('ul');

        for (const item of items) {
            const row = document.createElement('li');
            const link = document.createElement('a');
            link.href = item.url;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.textContent = item.name;
            link.setAttribute('aria-label', `View ${item.name.toLowerCase()} at ${item.shop}`);
            const price = document.createElement('span');
            price.textContent = euros(item.price);
            row.append(link, price);
            list.append(row);
        }

        gallery.append(card);
    }
}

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
    form.querySelector('[type="submit"]').disabled = state.busy;
    for (const button of budgetPresets) {
        button.disabled = state.busy;
        button.setAttribute('aria-pressed', String(Number(button.dataset.budget) === $('budget').valueAsNumber));
    }
    for (const button of $('outfit').querySelectorAll('button')) button.disabled = Boolean(blockAlternatives);
    $('results').setAttribute('aria-busy', String(state.busy));
}

function render(result, source = '') {
    state.result = result;
    tryOn.setOutfit(result?.itemIds ?? []);
    for (const id of ['total', 'reason', 'look-meta', 'alternative']) $(id).hidden = !result;
    $('outfit').replaceChildren();
    if (!result) return;

    $('look-price').textContent = euros(result.total);
    const remaining = state.request.budget - result.total;
    if (budgetStatus) budgetStatus.textContent = remaining ? `${euros(remaining)} under budget` : 'At your budget';
    $('look-meta').textContent = `${occasions[state.request.occasion]} · ${styles[state.request.style]} · Budget ${euros(state.request.budget)}${source ? ` · ${source}` : ''}`;
    $('reason').textContent = result.reason;
    for (const id of result.itemIds) {
        const product = products.get(id);
        const fragment = $('product-card').content.cloneNode(true);
        const art = fragment.querySelector('.card-image');
        const { source, column, top, height } = garmentTile(product.illustration);
        art.style.setProperty('--tile-sheet', `url('${source}.png')`);
        art.style.setProperty('--tile-height', `${100 / height}%`);
        art.style.setProperty('--tile-x', `${column * 100 / 3}%`);
        art.style.setProperty('--tile-y', `${top * 100 / (1 - height)}%`);
        fragment.querySelector('.category').textContent = slotNames[product.slot];
        fragment.querySelector('.shop').textContent = product.shop;
        fragment.querySelector('h3').textContent = product.name;
        fragment.querySelector('.colour').textContent = `${product.brand} · ${product.color}`;
        fragment.querySelector('.card-price').textContent = euros(product.price);
        const link = fragment.querySelector('.shop-link');
        link.href = product.url;
        link.setAttribute('aria-label', `View ${product.name.toLowerCase()} at ${product.shop}`);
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

function feedbackFor(error, action) {
    if (error.code === 'no-more') return action === 'swap'
        ? 'You have seen all the available replacements for this item.'
        : 'You have seen every outfit that matches these preferences.';
    if (error.code === 'no-swap') {
        return error.minimum ? `With the other two items kept, the cheapest alternative brings the total to ${euros(error.minimum)}.`
            : 'There is no suitable replacement for this item in the catalog.';
    }
    if (error.code === 'no-outfit' && error.minimum) return `The lowest-priced outfit for this occasion costs ${euros(error.minimum)}.`;
    return 'Check your preferences and enter a budget between €1 and €2,500.';
}

async function run(action, slot) {
    if (state.busy) return;
    const request = action === 'look' ? readForm() : state.request;
    if (!request) return;
    const history = changed() ? [] : state.seen;
    const payload = {
        ...request,
        previous: history,
        ...(action === 'swap' ? { action, slot, current: state.result.itemIds } : {}),
    };

    state.busy = true;
    updateButtons();
    notice();
    try {
        const { answer, source } = await ask(payload);
        if (answer.ok) {
            state.request = request;
            state.seen = [...history, answer.key];
            render(answer, source);
            if (slot) {
                notice(`${slotNames[slot]} swapped. New total ${euros(answer.total)}.`);
            }
        } else {
            if (action === 'look' && answer.code !== 'no-more') render(null);
            notice(feedbackFor(answer, action));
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
    if (!state.busy) notice(changed() && state.result ? 'Select “Suggest an outfit” to apply your new preferences.' : '');
    updateButtons();
});
for (const button of budgetPresets) {
    button.addEventListener('click', () => {
        $('budget').value = button.dataset.budget;
        form.requestSubmit();
    });
}
$('alternative').addEventListener('click', () => run('alternate'));
const catalogSize = $('catalog-size');
if (catalogSize) catalogSize.textContent = `${catalog.length} items across ${new Set(catalog.map(product => product.shop)).size} shops.`;
renderComparison();

if (['127.0.0.1', 'localhost'].includes(location.hostname)) {
    try {
        const response = await fetch('./api/status', { signal: AbortSignal.timeout(1500) });
        if (response.status === 200) state.remote = Boolean((await response.json()).configured);
    } catch {
        // A static preview works without the optional workflow bridge.
    }
}
await run('look');
