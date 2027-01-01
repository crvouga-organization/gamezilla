import type { ColorTokenName, ColorTokens } from './colors-types';
import designTokens from './design-tokens.json' with { type: 'json' };
import {
  aliasPath,
  isTokenTree,
  readColor,
  readGroup,
  resolveTokenValue,
  tokenNames,
} from './design-tokens.ts';
import { recordOf } from './record-of.ts';

const ALPHA_EXTENSION = 'ui.alpha';

export type ColorReference = {
  readonly primitive: ColorTokenName;
  readonly alpha?: number;
};

const colorGroup: Readonly<Record<string, unknown>> = designTokens.color;
const lightGroup: Readonly<Record<string, unknown>> = designTokens.colorLight;

function tokenAt(
  group: Readonly<Record<string, unknown>>,
  name: string
): Readonly<Record<string, unknown>> {
  const token: unknown = group[name];
  if (!isTokenTree(token)) throw new Error(`color ${name} is not a token`);
  return token;
}

function alphaOf(token: Readonly<Record<string, unknown>>): number | undefined {
  const extensions = token['$extensions'];
  if (!isTokenTree(extensions)) return undefined;
  const alpha = extensions[ALPHA_EXTENSION];
  return typeof alpha === 'number' ? alpha : undefined;
}

function withAlpha(hex: string, alpha: number): string {
  const base = hex.slice(0, 7);
  const own = hex.length === 9 ? Number.parseInt(hex.slice(7), 16) / 255 : 1;
  const byte = Math.round(own * alpha * 255)
    .toString(16)
    .padStart(2, '0');
  return byte === 'ff' ? base : `${base}${byte}`;
}

const NAMES = tokenNames(designTokens.color);
const LIGHT_NAMES = tokenNames(designTokens.colorLight);

export const COLOR_REFERENCES: Readonly<
  Partial<Record<ColorTokenName, ColorReference>>
> = Object.fromEntries(
  NAMES.flatMap((name) => {
    const token = tokenAt(colorGroup, name);
    const target = aliasPath(token['$value'])?.split('.').at(-1);
    if (target === undefined) return [];
    const alpha = alphaOf(token);
    const reference =
      alpha === undefined
        ? { primitive: target }
        : { primitive: target, alpha };
    return [[name, reference] as const];
  })
);

export const COLOR_PALETTE: ColorTokens = recordOf(NAMES, (name) => {
  const token = tokenAt(colorGroup, name);
  const hex = readColor(resolveTokenValue(designTokens, token['$value']));
  const alpha = alphaOf(token);
  return alpha === undefined ? hex : withAlpha(hex, alpha);
});

const ALIAS_DEPTH_MAX = 16;

export const LIGHT_COLOR_OVERRIDES: Readonly<
  Partial<Record<ColorTokenName, string>>
> = Object.fromEntries(
  LIGHT_NAMES.map((name) => {
    const token = tokenAt(lightGroup, name);
    const hex = readColor(resolveTokenValue(designTokens, token['$value']));
    const alpha = alphaOf(token);
    return [name, alpha === undefined ? hex : withAlpha(hex, alpha)] as const;
  })
);

function resolveLightColor(name: ColorTokenName): string {
  let current: ColorTokenName = name;
  let alpha = 1;
  for (let depth = 0; depth < ALIAS_DEPTH_MAX; depth++) {
    const override = LIGHT_COLOR_OVERRIDES[current];
    if (override !== undefined) {
      return alpha === 1 ? override : withAlpha(override, alpha);
    }
    const reference = COLOR_REFERENCES[current];
    if (reference === undefined) {
      const base = COLOR_PALETTE[current];
      return alpha === 1 ? base : withAlpha(base, alpha);
    }
    if (reference.alpha !== undefined) alpha *= reference.alpha;
    current = reference.primitive;
  }
  throw new Error(`light color alias ${name} is circular`);
}

export const LIGHT_COLOR_PALETTE: ColorTokens = recordOf(
  NAMES,
  resolveLightColor
);

export const DOCUMENT_BACKGROUND_COLORS = {
  dark: COLOR_PALETTE.background,
  light: LIGHT_COLOR_PALETTE.background,
} as const;

export const ART = readGroup(designTokens, designTokens.art, readColor);
