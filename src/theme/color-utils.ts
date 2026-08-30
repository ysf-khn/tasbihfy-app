/**
 * Small color helpers. These operate on the semantic tokens from the active
 * theme — never on literals written inside components.
 */

function parseHex(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const full =
    h.length === 3
      ? h
          .split('')
          .map((c) => c + c)
          .join('')
      : h;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function toHex(rgb: [number, number, number]): string {
  return `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
}

/** `withAlpha('#bc913a', 0.45)` → `'rgba(188,145,58,0.45)'`. */
export function withAlpha(hex: string, alpha: number): string {
  const [r, g, b] = parseHex(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}

/**
 * Opaque blend of `amount` of `fg` into `bg`. Used where the design calls for a
 * tint that must stay opaque — e.g. the star-8 outline is 12% gold mixed into
 * base-100, not gold at 12% alpha, because it sits under clipped content.
 */
export function mix(bg: string, fg: string, amount: number): string {
  const a = parseHex(bg);
  const b = parseHex(fg);
  return toHex([
    a[0] + (b[0] - a[0]) * amount,
    a[1] + (b[1] - a[1]) * amount,
    a[2] + (b[2] - a[2]) * amount,
  ]);
}
