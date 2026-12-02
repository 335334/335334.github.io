import { createWardrobePreview, garmentCanvas } from './wardrobe-preview.mjs?v=1';

const acceptedTypes = ['image/jpeg', 'image/png', 'image/webp'];
const maxFileSize = 12 * 1024 * 1024;

function jpeg(canvas, quality = 0.84) {
    const data = canvas.toDataURL('image/jpeg', quality).split(',')[1];
    if (!data) throw new Error('invalid-input');
    return data;
}

async function preparePhoto(file) {
    const bitmap = await createImageBitmap(file);
    try {
        const ratio = Math.min(1, 1440 / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
        canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
        const canvasContext = canvas.getContext('2d', { alpha: false });
        canvasContext.fillStyle = '#fff';
        canvasContext.fillRect(0, 0, canvas.width, canvas.height);
        canvasContext.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const data = jpeg(canvas);
        return data.length <= 1_480_000 ? data : jpeg(canvas, 0.66);
    } finally {
        bitmap.close();
    }
}

const feedback = {
    'invalid-input': 'Use a readable JPG, PNG or WebP photo up to 12 MB.',
    'too-large': 'The photo is too large to process. Choose a smaller image.',
    'rate-limit': 'The image service limit was reached. Please try again later.',
    'unavailable': 'The image service is currently unavailable.',
    'no-image': 'Gemini did not return a preview. Try another photo with one clearly visible person.',
    'timeout': 'The image service took too long. You can try again.',
    'generation-failed': 'The preview could not be generated. Try again in a moment.',
};

export function mountTryOn(products) {
    const section = document.getElementById('try-on');
    if (!section) return { setOutfit() {} };

    const local = ['127.0.0.1', 'localhost'].includes(location.hostname);
    const endpoint = section.dataset.endpoint || (local ? new URL('./api/try-on', location.href).href : '');

    const form = section.querySelector('form');
    const input = form.elements.photo;
    const generate = form.querySelector('[data-provider="browser"]');
    const generative = form.querySelector('[data-provider="gemini"]');
    const clear = form.querySelector('[type="reset"]');
    const status = section.querySelector('[role="status"]');
    const currentLook = section.querySelector('.try-on-outfit');
    const original = section.querySelector('.try-on-original');
    const result = section.querySelector('.try-on-result');
    const download = result.querySelector('a');
    const adjustments = section.querySelector('.try-on-adjustments');
    const [horizontal, vertical, size] = adjustments.querySelectorAll('input');
    const sheets = new Map();

    let active = null;
    let photo = null;
    let photoUrl = '';
    let resultUrl = '';
    let itemIds = [];
    let browserPreview = null;
    let renderCount = 0;

    function updateControls() {
        input.disabled = Boolean(active);
        generate.disabled = Boolean(active) || !photo || itemIds.length !== 3;
        generative.disabled = generate.disabled;
        clear.disabled = !photo;
        form.setAttribute('aria-busy', String(Boolean(active)));
    }

    function clearResult() {
        if (resultUrl) URL.revokeObjectURL(resultUrl);
        resultUrl = '';
        browserPreview = null;
        renderCount++;
        adjustments.hidden = true;
        horizontal.value = '0';
        vertical.value = '0';
        size.value = '100';
        result.hidden = true;
        result.querySelector('img').removeAttribute('src');
        download.removeAttribute('href');
    }

    function showResult(image, selected, title) {
        if (resultUrl) URL.revokeObjectURL(resultUrl);
        resultUrl = URL.createObjectURL(image);
        const preview = result.querySelector('img');
        preview.src = resultUrl;
        preview.alt = `${title} of your selected outfit`;
        result.querySelector('strong').textContent = title;
        result.querySelector('.try-on-preview-items').textContent = selected.map(id => products.get(id).name).join(' · ');
        download.href = resultUrl;
        download.download = `outfit-preview.${image.type === 'image/jpeg' ? 'jpg' : image.type.split('/')[1]}`;
        result.hidden = false;
    }

    adjustments.addEventListener('input', async () => {
        if (!browserPreview) return;
        const current = browserPreview;
        const version = ++renderCount;
        const image = await current.view.render({ shiftX: horizontal.valueAsNumber / 100, shiftY: vertical.valueAsNumber / 100, scale: size.valueAsNumber / 100 });
        if (version === renderCount && browserPreview === current && image) showResult(image, current.itemIds, '2D style preview');
    });

    function clearPhoto() {
        active?.abort();
        active = null;
        if (photoUrl) URL.revokeObjectURL(photoUrl);
        photoUrl = '';
        photo = null;
        original.hidden = true;
        original.querySelector('img').removeAttribute('src');
        clearResult();
    }

    input.addEventListener('change', () => {
        const file = input.files[0];
        clearPhoto();
        if (file && acceptedTypes.includes(file.type) && file.size > 0 && file.size <= maxFileSize) {
            photo = file;
            photoUrl = URL.createObjectURL(photo);
            original.querySelector('img').src = photoUrl;
            original.hidden = false;
            status.textContent = 'Photo selected. Generate a preview when ready.';
        } else {
            input.value = '';
            status.textContent = file ? feedback['invalid-input'] : '';
        }
        updateControls();
    });

    form.addEventListener('reset', () => {
        clearPhoto();
        status.textContent = 'Photo cleared.';
        updateControls();
    });

    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (active || !photo || itemIds.length !== 3) return;

        const useGemini = event.submitter === generative && !generative.hidden;
        const job = new AbortController();
        const selected = [...itemIds];
        const selectedPhoto = photo;
        active = job;
        clearResult();
        updateControls();
        status.textContent = useGemini ? 'Generating your style preview with Gemini…' : 'Preparing your 2D preview in this browser…';
        try {
            if (!useGemini) {
                const view = await createWardrobePreview(selectedPhoto, selected.map(id => products.get(id)), sheets);
                const image = await view.render();
                if (!image) throw new Error('generation-failed');
                if (job.signal.aborted) return;
                browserPreview = { view, itemIds: selected };
                showResult(image, selected, '2D style preview');
                adjustments.hidden = false;
                status.textContent = view.poseFound ? 'Your 2D preview is ready.' : 'Your 2D preview is ready. Use Adjust placement to align it with your photo.';
                return;
            }
            let prepared;
            try {
                prepared = await preparePhoto(selectedPhoto);
            } catch {
                throw new Error('invalid-input');
            }
            if (prepared.length > 1_480_000) throw new Error('too-large');
            if (job.signal.aborted) return;
            const references = await Promise.all(selected.map(async id => jpeg(await garmentCanvas(products.get(id), sheets))));
            const response = await fetch(endpoint, {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                signal: AbortSignal.any([job.signal, AbortSignal.timeout(110_000)]),
                body: JSON.stringify({ photo: prepared, itemIds: selected, references }),
            });
            if (!response.ok) throw new Error((await response.json()).code);
            const image = await response.blob();
            if (!acceptedTypes.includes(image.type) || !image.size) throw new Error('no-image');
            if (job.signal.aborted) return;

            showResult(image, selected, 'AI style preview');
            status.textContent = 'Your style preview is ready.';
        } catch (error) {
            if (!job.signal.aborted) status.textContent = feedback[error.name === 'TimeoutError' ? 'timeout' : error.message] ?? feedback['generation-failed'];
        } finally {
            if (active === job) {
                active = null;
                updateControls();
            }
        }
    });

    if (endpoint) fetch(endpoint, { cache: 'no-store', signal: AbortSignal.timeout(4000) })
        .then(async response => {
            if (response.ok && (await response.json()).enabled) {
                generative.hidden = false;
                section.querySelector('.try-on-gemini-note').hidden = false;
            }
        })
        .catch(() => {});

    return {
        setOutfit(ids) {
            itemIds = ids;
            currentLook.textContent = ids.length ? ids.map(id => products.get(id).name).join(' · ') : 'Choose an outfit above to continue.';
            updateControls();
        },
    };
}
