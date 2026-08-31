/**
 * The star-8 (rub el hizb) outline, as plain numbers.
 *
 * This file exists so the geometry has exactly one definition. `paths.ts` turns
 * it into a Skia path for the app; `scripts/generate-tab-icons.mjs` turns it
 * into an SVG path for the tab-bar raster, because a native tab bar cannot host
 * a Skia canvas (spec §5.3, `NAVIGATION.md` consequence 3). Nothing here may
 * import Skia — the icon script runs under plain Node.
 */

/**
 * The 16 vertices, as percentages of the bounding box: outer points at the
 * axes and diagonals, inner points at 0.766 of the outer radius, alternating
 * every 22.5°.
 */
export const STAR8_POINTS: readonly (readonly [number, number])[] = [
  [100, 50],
  [85.4, 64.6],
  [85.4, 85.4],
  [64.6, 85.4],
  [50, 100],
  [35.4, 85.4],
  [14.6, 85.4],
  [14.6, 64.6],
  [0, 50],
  [14.6, 35.4],
  [14.6, 14.6],
  [35.4, 14.6],
  [50, 0],
  [64.6, 14.6],
  [85.4, 14.6],
  [85.4, 35.4],
];

/**
 * The same shape as an SVG `d` string, scaled into a `size` box and inset by
 * `inset` on every edge.
 */
export function star8SvgPath(size: number, inset = 0): string {
  const span = size - inset * 2;
  const at = ([px, py]: readonly [number, number]) =>
    `${(inset + (px / 100) * span).toFixed(3)} ${(inset + (py / 100) * span).toFixed(3)}`;
  const [first, ...rest] = STAR8_POINTS;
  return `M${at(first)}${rest.map((p) => `L${at(p)}`).join('')}Z`;
}
