const visionBase = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21';
const poseModel = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
let landmarker;

// The capsule artwork has taller trouser tiles and shorter shoe tiles.
const capsuleRowEdges = [0, 0.325, 0.755, 1];

export function garmentTile(illustration) {
    const capsule = illustration >= 28;
    const expanded = !capsule && illustration >= 12;
    const tile = illustration - (capsule ? 28 : expanded ? 12 : 0);
    const row = Math.floor(tile / 4);
    const rows = expanded ? 4 : 3;
    const top = capsule ? capsuleRowEdges[row] : row / rows;
    const bottom = capsule ? capsuleRowEdges[row + 1] : (row + 1) / rows;
    const source = capsule ? 'illustrations-capsule' : expanded ? 'illustrations-expanded' : 'illustrations';
    return { source, column: tile % 4, top, height: bottom - top, cutout: !capsule };
}

export async function garmentCanvas(product, sheets, transparent = false) {
    const { source, column, top, height: tileHeight, cutout } = garmentTile(product.illustration);
    const useCutout = transparent && cutout;
    const filename = `${source}${useCutout ? '-cutout' : ''}.png`;
    if (!sheets.has(filename)) {
        const sheet = new Image();
        sheet.crossOrigin = 'anonymous';
        sheet.src = new URL(filename, import.meta.url).href;
        sheets.set(filename, sheet.decode().then(() => sheet).catch(error => {
            sheets.delete(filename);
            throw error;
        }));
    }
    let image;
    try {
        image = await sheets.get(filename);
    } catch (error) {
        if (useCutout) return garmentCanvas(product, sheets);
        throw error;
    }
    const width = image.naturalWidth / 4;
    const height = image.naturalHeight * tileHeight;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * 256 / Math.max(width, height));
    canvas.height = Math.round(height * 256 / Math.max(width, height));
    canvas.getContext('2d').drawImage(image, width * column, image.naturalHeight * top, width, height, 0, 0, canvas.width, canvas.height);
    return canvas;
}

function cutout(canvas) {
    const { width, height } = canvas;
    const context = canvas.getContext('2d');
    const pixels = context.getImageData(0, 0, width, height);
    const data = pixels.data;
    const corners = [width + 1, 2 * width - 2, (height - 2) * width + 1, (height - 1) * width - 2];
    const alreadyTransparent = corners.filter(index => data[index * 4 + 3] < 80).length >= 3;
    const queue = new Uint32Array(width * height);
    let tail = 0;
    function erase(index) {
        const offset = index * 4;
        if (!data[offset + 3]) return;
        const matchesBackground = corners.some(corner => {
            const start = corner * 4;
            return data[start + 3] && (data[offset] - data[start]) ** 2 + (data[offset + 1] - data[start + 1]) ** 2 + (data[offset + 2] - data[start + 2]) ** 2 < 20 ** 2;
        });
        if (matchesBackground) {
            data[offset + 3] = 0;
            queue[tail++] = index;
        }
    }

    if (!alreadyTransparent) {
        for (let x = 0; x < width; x++) {
            erase(x);
            erase((height - 1) * width + x);
        }
        for (let y = 0; y < height; y++) {
            erase(y * width);
            erase(y * width + width - 1);
        }
        for (let head = 0; head < tail; head++) {
            const index = queue[head];
            if (index % width > 0) erase(index - 1);
            if (index % width < width - 1) erase(index + 1);
            if (index >= width) erase(index - width);
            if (index < (height - 1) * width) erase(index + width);
        }
    }

    if (alreadyTransparent) {
        const groups = new Uint16Array(width * height);
        const sizes = [0];
        let largest = 0;
        for (let start = 0; start < groups.length; start++) {
            if (groups[start] || data[start * 4 + 3] < 130) continue;
            const group = sizes.length;
            let length = 0;
            function visit(index) {
                if (!groups[index] && data[index * 4 + 3] >= 130) {
                    groups[index] = group;
                    queue[length++] = index;
                }
            }
            visit(start);
            for (let head = 0; head < length; head++) {
                const index = queue[head];
                if (index % width > 0) visit(index - 1);
                if (index % width < width - 1) visit(index + 1);
                if (index >= width) visit(index - width);
                if (index < (height - 1) * width) visit(index + width);
            }
            sizes.push(length);
            largest = Math.max(largest, length);
        }
        for (let index = 0; index < groups.length; index++) {
            if (sizes[groups[index]] < largest * .12) data[index * 4 + 3] = 0;
        }
    }

    let x0 = width, y0 = height, x1 = -1, y1 = -1;
    for (let index = 0; index < width * height; index++) {
        const alpha = index * 4 + 3;
        if (data[alpha] < 100) {
            data[alpha] = 0;
            continue;
        }
        const x = index % width;
        const y = Math.floor(index / width);
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
    }
    context.putImageData(pixels, 0, 0);
    return { canvas, x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}

async function findPose(canvas) {
    try {
        landmarker ??= (async () => {
            const { FilesetResolver, PoseLandmarker } = await import(`${visionBase}/vision_bundle.mjs`);
            const vision = await FilesetResolver.forVisionTasks(`${visionBase}/wasm`);
            return PoseLandmarker.createFromOptions(vision, {
                baseOptions: { modelAssetPath: poseModel, delegate: 'CPU' }, runningMode: 'IMAGE', numPoses: 1,
            });
        })();
        const points = (await landmarker).detect(canvas).landmarks[0];
        return points && [11, 12, 23, 24].every(index => points[index].visibility > 0.45) ? points : null;
    } catch {
        landmarker = null;
        return null;
    }
}

function positions(pose, width, height) {
    const point = (index, x, y) => {
        const p = pose?.[index];
        return p?.visibility > 0.35 ? { x: p.x * width, y: p.y * height } : { x: x * width, y: y * height };
    };
    const midpoint = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    const [left, right] = [point(11, .38, .25), point(12, .62, .25)].sort((a, b) => a.x - b.x);
    const shoulders = midpoint(left, right);
    const [leftHip, rightHip] = [point(23, .42, .53), point(24, .58, .53)];
    const hips = midpoint(leftHip, rightHip);
    const torso = Math.max(height * .12, hips.y - shoulders.y);
    const shoulderWidth = Math.max(torso * .55, Math.hypot(right.x - left.x, right.y - left.y));
    const visibleFoot = [27, 28, 31, 32].filter(index => pose?.[index].visibility > .35);
    const feet = visibleFoot.length >= 2 ? visibleFoot.map(index => point(index, .5, .92)) : [];
    const ankleY = feet.length ? Math.max(...feet.map(p => p.y)) : hips.y + torso * 1.58;
    const hipWidth = Math.max(torso * .42, Math.abs(rightHip.x - leftHip.x));
    const shoesX = feet.length ? (Math.min(...feet.map(p => p.x)) + Math.max(...feet.map(p => p.x))) / 2 : hips.x;

    return [
        { x: shoulders.x, y: shoulders.y - torso * .16, width: shoulderWidth * 1.52, height: torso * 1.2 },
        { x: hips.x, y: hips.y - torso * .18, width: Math.max(hipWidth * 1.42, shoulderWidth * .88), height: Math.max(torso * .85, ankleY - hips.y + torso * .10) },
        { x: shoesX, y: ankleY - torso * .16, width: Math.max(hipWidth, shoulderWidth * .64), height: torso * .29 },
    ];
}

export async function createWardrobePreview(photo, items, sheets) {
    const image = await createImageBitmap(photo);
    const base = document.createElement('canvas');
    try {
        const ratio = Math.min(1, 1440 / Math.max(image.width, image.height));
        base.width = Math.max(1, Math.round(image.width * ratio));
        base.height = Math.max(1, Math.round(image.height * ratio));
        base.getContext('2d').drawImage(image, 0, 0, base.width, base.height);
    } finally {
        image.close();
    }

    const [pose, clothes] = await Promise.all([
        findPose(base),
        Promise.all(items.map(async item => cutout(await garmentCanvas(item, sheets, true)))),
    ]);
    const anchors = positions(pose, base.width, base.height);
    return {
        poseFound: Boolean(pose),
        render({ shiftX = 0, shiftY = 0, scale = 1 } = {}) {
            const canvas = document.createElement('canvas');
            canvas.width = base.width;
            canvas.height = base.height;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(base, 0, 0);
            for (const index of [1, 0, 2]) {
                const garment = clothes[index];
                if (garment.width < 1 || garment.height < 1) continue;
                const anchor = anchors[index];
                const width = anchor.width * scale;
                const height = anchor.height * scale;
                const x = anchors[0].x + (anchor.x - anchors[0].x) * scale + shiftX * canvas.width - width / 2;
                const y = anchors[0].y + (anchor.y - anchors[0].y) * scale + shiftY * canvas.height;
                ctx.drawImage(garment.canvas, garment.x, garment.y, garment.width, garment.height, x, y, width, height);
            }
            return new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.93));
        },
    };
}
