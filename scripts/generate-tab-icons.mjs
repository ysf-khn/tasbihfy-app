/**
 * `npm run icons` (second half)
 *
 * Rasterises the tab-bar icons that no system symbol set provides.
 *
 * Every other surface in the app draws the geometric identity with Skia (spec
 * §5.3), but a native tab bar is OS-owned chrome: it takes SF Symbols, Material
 * symbols, or images, and cannot host a canvas. So Prayer and Dhikr — the two
 * tabs with no system glyph — are exported here from the same numbers the app
 * draws from (`src/components/geometry/star8.ts`), at the densities Metro
 * resolves. This is the documented exception, not a licence to ship raster art
 * anywhere else. See NAVIGATION.md.
 *
 * The icons are black on transparency because both platforms tint by alpha:
 * iOS through `renderingMode: 'template'`, Android through the bottom bar's
 * `itemIconTintList`. Never bake a brand colour in — the tab bar owns the
 * colour, and a baked one would be wrong in dark mode and when selected.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { Buffer } from 'node:buffer';
import sharp from 'sharp';

import { star8SvgPath } from '../src/components/geometry/star8.ts';

const OUT = 'assets/images/tabs';

/** Authoring canvas, in points. Both platforms scale from here. */
const BOX = 28;

/**
 * Metro picks the asset nearest the device scale. @1x–@3x covers iOS and
 * Android up to xxhdpi; @4x is xxxhdpi, which is most flagship Androids.
 */
const SCALES = [1, 2, 3, 4];

/** Matched to the stroke weight SF Symbols uses at tab-bar size. */
const STROKE = 1.6;

/**
 * A mosque: prayer hall under an onion dome, flanked by two minarets. Three
 * subpaths, so it fills and strokes from one definition — the selected state is
 * the same silhouette filled, exactly as `house` / `house.fill` works.
 *
 * Two measurements are load-bearing at this size, and both are about the
 * outline variant rather than the filled one. The minaret shafts are 3.2 wide
 * so that a centred 1.6 stroke still leaves a visible interior, and the gaps
 * either side of the hall are 3.0, so the strokes of adjacent parts do not
 * touch. Narrow either and the outline collapses into a solid blob.
 */
const MOSQUE =
  // left minaret: shaft, domed cap
  'M1.6 23.8L1.6 11.6A1.5 1.5 0 0 1 4.6 11.6L4.6 23.8Z' +
  // right minaret
  'M23.4 23.8L23.4 11.6A1.5 1.5 0 0 1 26.4 11.6L26.4 23.8Z' +
  // prayer hall, stepping in at the shoulders to the onion dome that sits on it
  'M7.6 23.8L7.6 15.5L9.8 15.5' +
  'C7.9 12.0 11.2 8.4 14 6.8' +
  'C16.8 8.4 20.1 12.0 18.2 15.5' +
  'L20.4 15.5L20.4 23.8Z';

/** The rub el hizb, inset so the stroke of the outline variant stays in the box. */
const STAR8 = star8SvgPath(BOX, 2.4);

const ICONS = {
  prayer: MOSQUE,
  dhikr: STAR8,
};

function svg(d, filled, px) {
  const shape = filled
    ? `<path d="${d}" fill="#000"/>`
    : `<path d="${d}" fill="none" stroke="#000" stroke-width="${STROKE}" ` +
      `stroke-linejoin="round" stroke-linecap="round"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 ${BOX} ${BOX}">${shape}</svg>`;
}

mkdirSync(OUT, { recursive: true });

for (const [name, d] of Object.entries(ICONS)) {
  for (const filled of [false, true]) {
    for (const scale of SCALES) {
      const px = BOX * scale;
      const png = await sharp(Buffer.from(svg(d, filled, px))).png({ compressionLevel: 9 }).toBuffer();
      const file = `${OUT}/${name}${filled ? '-filled' : ''}${scale === 1 ? '' : `@${scale}x`}.png`;
      writeFileSync(file, png);
      console.log(`${file}  ${px}x${px}  ${png.length} B`);
    }
  }
}
