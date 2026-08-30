/**
 * `npm run icons`
 *
 * Generates the app icon set from `tasbihfy_logo.jpeg`.
 *
 * iOS masks icons with a rounded rectangle, so it gets the full-bleed artwork —
 * waves, sparkles and all. Android composites two layers and crops them to a
 * mask that may be a circle, and only the central 66% of the canvas is
 * guaranteed to survive. The logo's mark reaches 114% of the half-canvas, so
 * shipping the artwork as an Android layer would clip the T. Instead the mark is
 * lifted off its ground and inset until it fits the safe circle exactly.
 */

import sharp from 'sharp';
import { writeFileSync } from 'node:fs';
import { Buffer } from 'node:buffer';

const SRC = 'tasbihfy_logo.jpeg';
const OUT = 'assets/images';
const SIZE = 1024;

/** Android: 108dp canvas, 66dp guaranteed-visible circle. */
const SAFE_RATIO = 66 / 108;
const SAFE_RADIUS = (SIZE * SAFE_RATIO) / 2;

/** Luminance ramp separating the cream mark from the teal ground. */
const ALPHA_LO = 165;
const ALPHA_HI = 205;

/** Components smaller than this are decorative sparkles, not the mark. */
const MIN_COMPONENT_AREA = Math.round(SIZE * SIZE * 0.0015);

const { data: rgb } = await sharp(SRC)
  .resize(SIZE, SIZE, { fit: 'fill' })
  .removeAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true });

const px = SIZE * SIZE;
const luminance = new Uint8Array(px);
for (let i = 0; i < px; i++) {
  const r = rgb[i * 3];
  const g = rgb[i * 3 + 1];
  const b = rgb[i * 3 + 2];
  luminance[i] = (r * 299 + g * 587 + b * 114) / 1000;
}

/** Soft-edged alpha so the mark keeps its antialiasing. */
const alpha = new Uint8Array(px);
for (let i = 0; i < px; i++) {
  const t = (luminance[i] - ALPHA_LO) / (ALPHA_HI - ALPHA_LO);
  alpha[i] = Math.round(Math.max(0, Math.min(1, t)) * 255);
}

// --- Drop the sparkles: keep only large connected components ----------------

const labels = new Int32Array(px).fill(-1);
const kept = new Uint8Array(px);
const stack = new Int32Array(px);
const componentSizes = [];

for (let seed = 0; seed < px; seed++) {
  if (labels[seed] !== -1 || alpha[seed] < 128) continue;
  let top = 0;
  let area = 0;
  const members = [];
  stack[top++] = seed;
  labels[seed] = seed;
  while (top > 0) {
    const p = stack[--top];
    members.push(p);
    area++;
    const x = p % SIZE;
    const y = (p / SIZE) | 0;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= SIZE || ny >= SIZE) continue;
      const n = ny * SIZE + nx;
      if (labels[n] !== -1 || alpha[n] < 128) continue;
      labels[n] = seed;
      stack[top++] = n;
    }
  }
  componentSizes.push(area);
  if (area >= MIN_COMPONENT_AREA) for (const p of members) kept[p] = 1;
}

componentSizes.sort((a, b) => b - a);
console.log(`components found: ${componentSizes.length}`);
console.log(`  kept (area >= ${MIN_COMPONENT_AREA}): ${componentSizes.filter((a) => a >= MIN_COMPONENT_AREA).join(', ')}`);
console.log(`  dropped as decoration: ${componentSizes.filter((a) => a < MIN_COMPONENT_AREA).length} sparkles`);

// Keep the soft edge, but only where a large component was kept. Dilating the
// kept set by one pixel stops the antialiased rim being cut off.
const markAlpha = new Uint8Array(px);
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    const i = y * SIZE + x;
    if (alpha[i] === 0) continue;
    let near = false;
    for (let dy = -2; dy <= 2 && !near; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= SIZE || ny >= SIZE) continue;
        if (kept[ny * SIZE + nx]) {
          near = true;
          break;
        }
      }
    }
    if (near) markAlpha[i] = alpha[i];
  }
}

// --- Measure the mark, and the ground colour behind it ----------------------

let minX = SIZE;
let minY = SIZE;
let maxX = 0;
let maxY = 0;
let groundR = 0;
let groundG = 0;
let groundB = 0;
let groundN = 0;
let markR = 0;
let markG = 0;
let markB = 0;
let markN = 0;

for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    const i = y * SIZE + x;
    if (markAlpha[i] > 128) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      markR += rgb[i * 3];
      markG += rgb[i * 3 + 1];
      markB += rgb[i * 3 + 2];
      markN++;
    } else if (alpha[i] === 0) {
      groundR += rgb[i * 3];
      groundG += rgb[i * 3 + 1];
      groundB += rgb[i * 3 + 2];
      groundN++;
    }
  }
}

const hex = (r, g, b) =>
  '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
const ground = hex(groundR / groundN, groundG / groundN, groundB / groundN);
const cream = hex(markR / markN, markG / markN, markB / markN);

const markW = maxX - minX + 1;
const markH = maxY - minY + 1;
const cx = (minX + maxX) / 2;
const cy = (minY + maxY) / 2;

// The largest safe scale is set by the mark's real silhouette, not its bounding
// box — the box corners are empty, so measuring actual opaque pixels lets the
// mark sit noticeably larger than a box-inscribed fit would allow.
let maxRadius = 0;
for (let y = minY; y <= maxY; y++) {
  for (let x = minX; x <= maxX; x++) {
    if (markAlpha[y * SIZE + x] <= 128) continue;
    const d = Math.hypot(x - cx, y - cy);
    if (d > maxRadius) maxRadius = d;
  }
}

const scale = SAFE_RADIUS / maxRadius;
const targetW = Math.round(markW * scale);
const targetH = Math.round(markH * scale);

console.log(`\nmark bbox        ${markW}x${markH} at (${minX}, ${minY})`);
console.log(`silhouette radius ${maxRadius.toFixed(0)}px -> safe radius ${SAFE_RADIUS.toFixed(0)}px`);
console.log(`scale             ${scale.toFixed(3)}  ->  ${targetW}x${targetH} (${((targetW / SIZE) * 100).toFixed(0)}% of canvas)`);
console.log(`ground colour     ${ground}`);
console.log(`mark colour       ${cream}`);

// --- Build the layers -------------------------------------------------------

/** The mark on transparency, in `colour`, cropped to its bounding box. */
async function markLayer(colour) {
  const rgba = Buffer.alloc(markW * markH * 4);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16));
  for (let y = 0; y < markH; y++) {
    for (let x = 0; x < markW; x++) {
      const src = (y + minY) * SIZE + (x + minX);
      const dst = (y * markW + x) * 4;
      rgba[dst] = r;
      rgba[dst + 1] = g;
      rgba[dst + 2] = b;
      rgba[dst + 3] = markAlpha[src];
    }
  }
  return sharp(rgba, { raw: { width: markW, height: markH, channels: 4 } })
    .resize(targetW, targetH)
    .png()
    .toBuffer();
}

/** Centre a layer on a transparent square canvas. */
async function centred(layer) {
  return sharp({
    create: { width: SIZE, height: SIZE, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite([
      {
        input: layer,
        top: Math.round((SIZE - targetH) / 2),
        left: Math.round((SIZE - targetW) / 2),
      },
    ])
    .png()
    .toBuffer();
}

// iOS and the legacy Android icon: the full artwork, no alpha (iOS rejects it).
await sharp(SRC).resize(SIZE, SIZE, { fit: 'cover' }).flatten({ background: ground }).png().toFile(`${OUT}/icon.png`);

// Android adaptive foreground: the mark, inset to the safe circle.
writeFileSync(`${OUT}/android-icon-foreground.png`, await centred(await markLayer(cream)));

// Android themed icons: the same silhouette in white, tinted by the system.
writeFileSync(`${OUT}/android-icon-monochrome.png`, await centred(await markLayer('#ffffff')));

console.log(`\nwrote ${OUT}/icon.png, android-icon-foreground.png, android-icon-monochrome.png`);
console.log(`set android.adaptiveIcon.backgroundColor to ${ground}`);
