/**
 * Canonical Tasbihfy palette — the ONLY place raw hex is allowed to live.
 * Values are sRGB, converted from the original OKLCH definitions (spec §5.1).
 * Components must reference semantic tokens, never these literals.
 */

export type ColorTokens = {
  /** App background (warm ivory / evergreen night) */
  base100: string;
  /** Cards, raised surfaces */
  base200: string;
  /** Borders, skeletons */
  base300: string;
  /** Body text */
  baseContent: string;
  /** Emerald — buttons, active states, brand */
  primary: string;
  primaryContent: string;
  /** Gold — ornaments, dividers, accents */
  secondary: string;
  secondaryContent: string;
  /** Deep blue — links, tertiary actions */
  accent: string;
  accentContent: string;
  /** Dark panels (hero bands) */
  neutral: string;
  neutralContent: string;
  info: string;
  success: string;
  warning: string;
  error: string;
};

const light: ColorTokens = {
  base100: '#f9f5ec',
  base200: '#f3ecdf',
  base300: '#e4dac5',
  baseContent: '#142920',
  primary: '#095b41',
  primaryContent: '#f9f5ec',
  secondary: '#bc913a',
  secondaryContent: '#2b1c00',
  accent: '#285581',
  // Not given in the spec table; ivory is the only readable pairing on the deep blue.
  accentContent: '#f9f5ec',
  neutral: '#193429',
  neutralContent: '#f9f5ec',
  info: '#386e99',
  success: '#2a7449',
  warning: '#dca744',
  error: '#a83630',
};

const dark: ColorTokens = {
  base100: '#12201b',
  base200: '#0d1915',
  base300: '#1c2d27',
  baseContent: '#e9e4d9',
  primary: '#62b995',
  primaryContent: '#071a13',
  secondary: '#d9b15b',
  secondaryContent: '#2a1d00',
  accent: '#84afdc',
  accentContent: '#0b1723',
  neutral: '#1e332b',
  // Not given in the spec table; matches base-content on the dark neutral panel.
  neutralContent: '#e9e4d9',
  info: '#73abda',
  success: '#6fb789',
  warning: '#e9b452',
  error: '#e27368',
};

export const palettes = { light, dark } as const;

export type ColorMode = keyof typeof palettes;

/** Android theme color / iOS accent — fixed across both modes. */
export const BRAND_COLOR = '#0d5c47';
