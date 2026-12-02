import { catalog } from './catalog.mjs';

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

        return results.sort((a, b) => b.score - a.score || a.total - b.total || a.key.localeCompare(b.key));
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

        const past = new Set(Array.isArray(previous) ? previous.slice(-64).filter(key => typeof key === 'string') : []);
        const choice = available.find(outfit => !past.has(outfit.key));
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
