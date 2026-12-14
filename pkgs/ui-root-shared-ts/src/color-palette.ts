import type { ColorScheme, ColorTokenName, ColorTokens } from './colors-types';
import { colorVar } from './colors-types.ts';
import { COLOR_PALETTE, LIGHT_COLOR_PALETTE } from './palette-values.ts';
import { recordOf } from './record-of.ts';

export type { ColorScheme } from './colors-types';
export {
  COLOR_PALETTE,
  COLOR_REFERENCES,
  type ColorReference,
  LIGHT_COLOR_OVERRIDES,
} from './palette-values.ts';
export function isColorTokenName(name: string): name is ColorTokenName {
  return Object.hasOwn(COLOR_PALETTE, name);
}
export const colorTokenNames =
  Object.keys(COLOR_PALETTE).filter(isColorTokenName);
export const COLOR_PALETTES: Readonly<Record<ColorScheme, ColorTokens>> = {
  dark: COLOR_PALETTE,
  light: LIGHT_COLOR_PALETTE,
};

export const CSS_VAR_COLORS: ColorTokens = recordOf(colorTokenNames, (name) =>
  colorVar(name)
);

const PARTICIPANT_SLOTS = 8;

type ParticipantColor = {
  readonly css: string;
  readonly paletteIndex: number;
};

function hashKey(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function colorAt(index: number): ParticipantColor {
  const paletteIndex =
    ((index % PARTICIPANT_SLOTS) + PARTICIPANT_SLOTS) % PARTICIPANT_SLOTS;
  return {
    css: `var(--ui-color-player${paletteIndex + 1})`,
    paletteIndex,
  };
}

export function resolveParticipantColor(key: string): ParticipantColor {
  return colorAt(hashKey(key));
}

function findFreeSlot(preferred: number, used: ReadonlySet<number>): number {
  if (!used.has(preferred) || used.size >= PARTICIPANT_SLOTS) {
    return preferred;
  }
  for (let step = 1; step < PARTICIPANT_SLOTS; step++) {
    const candidate = (preferred + step) % PARTICIPANT_SLOTS;
    if (!used.has(candidate)) {
      return candidate;
    }
  }
  return preferred;
}

export function assignParticipantColors(
  keys: readonly string[]
): ReadonlyMap<string, ParticipantColor> {
  const unique = [...new Set(keys)].sort();
  const used = new Set<number>();
  const out = new Map<string, ParticipantColor>();
  for (const key of unique) {
    const idx = findFreeSlot(hashKey(key) % PARTICIPANT_SLOTS, used);
    used.add(idx);
    out.set(key, colorAt(idx));
  }
  return out;
}

export function participantInk(
  identities: readonly string[]
): (identity: string) => string {
  const palette = assignParticipantColors(identities);
  return (identity) =>
    (palette.get(identity) ?? resolveParticipantColor(identity)).css;
}
