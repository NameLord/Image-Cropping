const sharp = require('sharp');
const fs = require('fs-extra');

const INPUT = 'image.png';
const OUTPUT_DIR = 'output_icons';

// Sensitivity: minimum fraction of the row/column that must be background
// to consider it a "gap" (adjust if lines are faint or anti‑aliased)
const GAP_THRESHOLD = 0.98;  // 98% background pixels = gap

async function detectGrid(imagePath) {
    // 1. Get raw pixel data
    const { data, info } = await sharp(imagePath)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
    const { width, height, channels } = info; // channels = 4 (RGBA)

    // 2. Create a 2D boolean array: true = background pixel
    // (transparent: alpha < 10)
    const isBg = (r, g, b, a) => a < 10;   // change for solid bg

    // Convert flat buffer to row-major array for convenience
    const pixels = []; // pixels[y][x] = true if background
    for (let y = 0; y < height; y++) {
        const row = [];
        for (let x = 0; x < width; x++) {
            const idx = (y * width + x) * channels;
            const r = data[idx];
            const g = data[idx + 1];
            const b = data[idx + 2];
            const a = data[idx + 3];
            row.push(isBg(r, g, b, a));
        }
        pixels.push(row);
    }

    // 3. Horizontal projection (per row): count of NON‑background pixels
    const rowNonBg = new Array(height).fill(0);
    for (let y = 0; y < height; y++) {
        let count = 0;
        for (let x = 0; x < width; x++) {
            if (!pixels[y][x]) count++;
        }
        rowNonBg[y] = count;
    }

    // 4. Vertical projection (per column)
    const colNonBg = new Array(width).fill(0);
    for (let x = 0; x < width; x++) {
        let count = 0;
        for (let y = 0; y < height; y++) {
            if (!pixels[y][x]) count++;
        }
        colNonBg[x] = count;
    }

    // 5. Detect row gaps: where the non‑bg count drops below threshold
    const rowThreshold = width * (1 - GAP_THRESHOLD); // max allowed non‑bg pixels in a gap row
    const rowGaps = [];
    for (let y = 0; y < height; y++) {
        if (rowNonBg[y] <= rowThreshold) {
            rowGaps.push(y);
        }
    }

    // 6. Detect column gaps similarly
    const colThreshold = height * (1 - GAP_THRESHOLD);
    const colGaps = [];
    for (let x = 0; x < width; x++) {
        if (colNonBg[x] <= colThreshold) {
            colGaps.push(x);
        }
    }

    // 7. Group consecutive gap rows into continuous gap intervals
    function intervals(indices) {
        if (indices.length === 0) return [];
        const result = [];
        let start = indices[0];
        let prev = indices[0];
        for (let i = 1; i < indices.length; i++) {
            if (indices[i] === prev + 1) {
                prev = indices[i];
            } else {
                result.push({ start, end: prev + 1 }); // end is exclusive
                start = indices[i];
                prev = indices[i];
            }
        }
        result.push({ start, end: prev + 1 });
        return result;
    }

    const rowGapIntervals = intervals(rowGaps);
    const colGapIntervals = intervals(colGaps);

    // 8. Tile rows: sections between vertical gaps
    // Add top and bottom edges as virtual "gaps" to extract everything
    const tileYRanges = [];
    let lastY = 0;
    for (const gap of rowGapIntervals) {
        if (gap.start > lastY) {
            tileYRanges.push({ top: lastY, bottom: gap.start });
        }
        lastY = Math.max(lastY, gap.end);
    }
    if (lastY < height) {
        tileYRanges.push({ top: lastY, bottom: height });
    }

    // 9. Tile columns: sections between horizontal gaps
    const tileXRanges = [];
    let lastX = 0;
    for (const gap of colGapIntervals) {
        if (gap.start > lastX) {
            tileXRanges.push({ left: lastX, right: gap.start });
        }
        lastX = Math.max(lastX, gap.end);
    }
    if (lastX < width) {
        tileXRanges.push({ left: lastX, right: width });
    }

    return { tileYRanges, tileXRanges, info };
}

(async () => {
    await fs.ensureDir(OUTPUT_DIR);

    const { tileYRanges, tileXRanges, info } = await detectGrid(INPUT);
    console.log(`Detected ${tileYRanges.length} rows × ${tileXRanges.length} columns.`);

    let index = 0;
    for (const row of tileYRanges) {
        for (const col of tileXRanges) {
            const left = col.left;
            const top = row.top;
            const width = col.right - col.left;
            const height = row.bottom - row.top;

            await sharp(INPUT)
            .extract({ left, top, width, height })
            .toFile(`${OUTPUT_DIR}/icon_${index}.png`);
            index++;
        }
    }
    console.log(`Extracted ${index} icons.`);
})();
