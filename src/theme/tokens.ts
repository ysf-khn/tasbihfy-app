/**
 * Non-color design tokens (spec §5.2–5.4). Sizes are in dp.
 */

export const spacing = {
  none: 0,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
  huge: 48,
} as const;

export const radii = {
  /** Cards and sheets */
  card: 16,
  /** Inputs and fields */
  field: 8,
  /** Chips, counters — anything pill-shaped */
  pill: 999,
} as const;

/** Nothing tappable may be smaller than this (spec §5.4). */
export const MIN_TOUCH_TARGET = 44;

/**
 * Rub el hizb lattice (spec §5.3). The tile is stroked, never filled, and is
 * always drawn in the surface's own foreground color at these opacities.
 */
export const lattice = {
  normal: { tile: 80, opacity: 0.16 },
  dense: { tile: 52, opacity: 0.13 },
  strokeWidth: 1.25,
} as const;

export type LatticeVariant = keyof Omit<typeof lattice, 'strokeWidth'>;

export const ornament = {
  /** Gold rule opacity on either side of the divider diamond */
  ruleOpacity: 0.45,
  /** Side length of the centered diamond (a square rotated 45°) */
  diamondSize: 8,
  /** Gap between diamond and rule */
  diamondGap: 12,
  /** Section heading underline */
  headingRule: { width: 40, height: 2, offset: 10 },
  /** Traditional double frame: outer border + inset hairline */
  frame: { outerOpacity: 0.45, innerOpacity: 0.3, inset: 5 },
} as const;

/**
 * Motion budget goes to the counter tap, milestones, and the audio highlight.
 * Everything here is a Reanimated spring config; honour reduce-motion at the
 * call site via `useReducedMotion()`.
 */
export const motion = {
  /** Counter tap — snappy, near-critically damped */
  tap: { damping: 18, stiffness: 320, mass: 0.6 },
  /** Sheets, drawers, panel transitions */
  panel: { damping: 24, stiffness: 180, mass: 1 },
  /** Milestone / celebration — a little overshoot */
  celebrate: { damping: 10, stiffness: 140, mass: 0.9 },
} as const;
