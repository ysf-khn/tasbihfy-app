import { Skia, type SkPath } from '@shopify/react-native-skia';

/**
 * The geometric identity (spec §5.3). Every shape here is drawn with Skia
 * rather than shipped as a raster asset, so it stays crisp at any density and
 * can be tinted per surface at runtime.
 */

/** The tile paths below are authored in an 80×80 viewBox. */
export const TILE_VIEWBOX = 80;

/**
 * One 16-vertex 8-pointed star (rub el hizb), inner radius = 0.765 × outer,
 * spanning the full tile so stars touch tip-to-tip when tiled edge-to-edge.
 * The negative space between them forms the four-armed cross.
 */
const STAR_D =
  'M80 40L68.3 51.7 68.3 68.3 51.7 68.3 40 80 28.3 68.3 11.7 68.3 11.7 51.7 0 40 11.7 28.3 11.7 11.7 28.3 11.7 40 0 51.7 11.7 68.3 11.7 68.3 28.3Z';

/** Quarter-diamonds at the tile corners; four tiles meet to close each diamond. */
const CORNERS_D = 'M0 8.3 8.3 0M71.7 0 80 8.3M80 71.7 71.7 80M8.3 80 0 71.7';

/** Star + corner diamonds as a single 80×80 tile. */
export function makeLatticeTile(): SkPath {
  const path = Skia.Path.MakeFromSVGString(STAR_D + CORNERS_D);
  if (!path) throw new Error('rub el hizb tile path failed to parse');
  return path;
}

/**
 * A single path covering `width` × `height` with the tile repeated edge-to-edge.
 * Tiles that overhang the far edge are left for the canvas to clip.
 */
export function makeLatticePath(width: number, height: number, tileSize: number): SkPath {
  const scale = tileSize / TILE_VIEWBOX;
  const tile = makeLatticeTile().transform(Skia.Matrix().scale(scale, scale));

  const lattice = Skia.Path.Make();
  const cols = Math.ceil(width / tileSize);
  const rows = Math.ceil(height / tileSize);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      lattice.addPath(tile, Skia.Matrix().translate(col * tileSize, row * tileSize));
    }
  }
  return lattice;
}

/**
 * The star-8 badge shape, as percentage coordinates of its bounding box. Used
 * as a clip/fill for surah numbers, feature icons, and the app icon.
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
 * Star-8 sized to `size` dp, optionally inset. The outline variant of the badge
 * is an inset copy of this same shape sitting *under* the content, because a
 * clip shape eats a normal border.
 */
export function makeStar8Path(size: number, inset = 0): SkPath {
  const path = Skia.Path.Make();
  const span = size - inset * 2;
  STAR8_POINTS.forEach(([px, py], i) => {
    const x = inset + (px / 100) * span;
    const y = inset + (py / 100) * span;
    if (i === 0) path.moveTo(x, y);
    else path.lineTo(x, y);
  });
  path.close();
  return path;
}

/** A square rotated 45° — the centered element of the ornament divider. */
export function makeDiamondPath(size: number): SkPath {
  const half = size / 2;
  const path = Skia.Path.Make();
  path.moveTo(half, 0);
  path.lineTo(size, half);
  path.lineTo(half, size);
  path.lineTo(0, half);
  path.close();
  return path;
}
