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
