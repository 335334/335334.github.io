import { catalog } from './catalog.mjs?v=2';

export const slots = ['top', 'bottom', 'shoes'];
export const slotNames = { top: 'Top', bottom: 'Trousers', shoes: 'Shoes' };
export const occasions = { everyday: 'Everyday', office: 'Office', dinner: 'Dinner' };
export const styles = { minimal: 'Minimal', casual: 'Casual', refined: 'Refined' };

// Used by the browser and embedded verbatim in the n8n Code node.
export function createAdviser(products) {
    const slots = ['top', 'bottom', 'shoes'];
    const occasions = ['everyday', 'office', 'dinner'];
    const styleLabels = { minimal: 'minimal', casual: 'casual', refined: 'refined' };
    const byId = new Map(products.map(product => [product.id, product]));

    function outfits(occasion, style, budget, fixed = []) {
        const choices = slots.map(slot => fixed.find(item => item.slot === slot)
            ? fixed.filter(item => item.slot === slot)
            : products.filter(item => item.slot === slot && item.fit[occasion] > 0));
        const results = [];

        for (const top of choices[0]) {
            for (const bottom of choices[1]) {
                for (const shoes of choices[2]) {
                    const items = [top, bottom, shoes];
                    const total = items.reduce((sum, item) => sum + item.price, 0);
                    if (total > budget) continue;
                    const score = items.reduce((sum, item) => sum + item.fit[occasion] * 5 + (item.styles.includes(style) ? 4 : 0), 0);
                    results.push({ items, total, score, key: items.map(item => item.id).join('|') });
                }
            }
        }

        return results;
    }

    function choose(available, budget, previous, swapping) {
        const history = Array.isArray(previous) ? previous.filter(key => typeof key === 'string') : [];
        const seen = new Set(history);
        const unseen = available.filter(outfit => !seen.has(outfit.key));
        if (!unseen.length) return null;

        const last = new Set((history.at(-1) ?? '').split('|'));
        const varied = swapping ? [] : unseen.filter(outfit => outfit.items.filter(item => last.has(item.id)).length <= 1);
        const recentUses = new Map();
        for (const key of history.slice(-6)) {
            for (const id of key.split('|')) recentUses.set(id, (recentUses.get(id) ?? 0) + 1);
        }

        const target = budget * 0.8;
        function rank(outfit) {
            const budgetFit = Math.max(0, 1 - Math.abs(outfit.total - target) / target);
            const repeats = outfit.items.reduce((count, item) => count + (recentUses.get(item.id) ?? 0), 0);
            return outfit.score + budgetFit * 24 - repeats * 1.5;
        }

        const choices = varied.length ? varied : unseen;
        return choices
            .map(outfit => ({ outfit, rank: rank(outfit) }))
            .sort((a, b) => b.rank - a.rank || a.outfit.total - b.outfit.total || a.outfit.key.localeCompare(b.outfit.key))[0].outfit;
    }

    function recommend(raw = {}) {
        const { occasion, style, budget, action = 'look', slot, current, previous } = raw ?? {};
        if (!occasions.includes(occasion) || !Object.hasOwn(styleLabels, style) || !Number.isSafeInteger(budget) || budget < 100 || budget > 250000) {
            return { ok: false, code: 'invalid-request' };
        }

        let fixed = [];
        let excluded = null;
        if (action === 'swap') {
            if (!slots.includes(slot) || !Array.isArray(current) || current.length !== 3) return { ok: false, code: 'invalid-request' };
            const prior = current.map(id => byId.get(id));
            if (prior.some(item => !item || item.fit[occasion] < 1) || new Set(prior.map(item => item.slot)).size !== 3) {
                return { ok: false, code: 'invalid-request' };
            }
            fixed = prior.filter(item => item.slot !== slot);
            excluded = prior.find(item => item.slot === slot).id;
        } else if (action !== 'look') {
            return { ok: false, code: 'invalid-request' };
        }

        let available = outfits(occasion, style, budget, fixed);
        if (excluded) available = available.filter(outfit => !outfit.items.some(item => item.id === excluded));
        if (!available.length) {
            const lowest = outfits(occasion, style, Infinity, fixed)
                .filter(outfit => !excluded || !outfit.items.some(item => item.id === excluded))
                .reduce((price, outfit) => Math.min(price, outfit.total), Infinity);
            return { ok: false, code: excluded ? 'no-swap' : 'no-outfit', minimum: Number.isFinite(lowest) ? lowest : null };
        }

        const choice = choose(available, budget, previous, action === 'swap');
        if (!choice) return { ok: false, code: 'no-more' };

        const [top, bottom, shoes] = choice.items;
        const context = {
            everyday: 'This look is easy to wear and pair with everyday basics.',
            office: 'This look is polished and understated for the office.',
            dinner: 'This look keeps the palette understated for dinner.',
        }[occasion];
        const changed = excluded ? choice.items.find(item => item.slot === slot) : null;
        const topColor = top.color.toLowerCase();
        const bottomColor = bottom.color.toLowerCase();
        const pairing = top.color === bottom.color
            ? `The top and trousers create a coordinated base in ${topColor}.`
            : `The ${topColor} top contrasts with the ${bottomColor} trousers.`;
        const reason = changed
            ? `The new choice in ${changed.color.toLowerCase()} suits the ${styleLabels[style]} look. The other two pieces stay the same.`
            : `${context} ${pairing} The shoes complete the look in ${shoes.color.toLowerCase()}.`;

        return { ok: true, itemIds: choice.items.map(item => item.id), total: choice.total, key: choice.key, reason };
    }

    return recommend;
}

export const recommend = createAdviser(catalog);
