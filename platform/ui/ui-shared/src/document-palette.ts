import { LAUNCH_ICON_PERCENT } from './app-icon.ts';
import {
  COLOR_PALETTE,
  COLOR_PALETTES,
  COLOR_REFERENCES,
  colorTokenNames,
  LIGHT_COLOR_OVERRIDES,
} from './color-palette.ts';
import type { ColorScheme, ColorTokenName } from './colors-types';
import {
  colorVar,
  DOCUMENT_THEME_ATTRIBUTE,
  kebab,
  THEME_PREFERENCE_STORAGE_KEY,
  THEME_PREFERENCE_VALUE_ATTR,
} from './colors-types.ts';
import { documentMetrics } from './document-metrics.ts';
import {
  BOARD_MATERIAL_FINISHES,
  renderElevations,
  SURFACE_ROLES,
} from './shadows.ts';

export {
  colorVar,
  DOCUMENT_THEME_ATTRIBUTE,
  kebab,
  THEME_PREFERENCE_STORAGE_KEY,
  THEME_PREFERENCE_VALUE_ATTR,
};

export const COLOR_TOKEN_NAMES: ColorTokenName[] = colorTokenNames;

function percent(fraction: number): string {
  return `${Math.round(fraction * 1000) / 10}%`;
}

export function colorValue(
  name: ColorTokenName,
  scheme: ColorScheme = 'dark'
): string {
  if (scheme === 'light') {
    const override = LIGHT_COLOR_OVERRIDES[name];
    if (override !== undefined) return override;
  }
  const reference = COLOR_REFERENCES[name];
  if (reference === undefined) return COLOR_PALETTE[name];
  const primitive = colorVar(reference.primitive);
  if (reference.alpha === undefined) return primitive;
  return `color-mix(in srgb, ${primitive} ${percent(reference.alpha)}, transparent)`;
}

const LIGHTING = {
  '--ui-lighting-crown': '0',
  '--ui-lighting-shade': '0',
} as const;

const FEEDBACK_MOTION = {
  '--ui-motion-lift': 'translateY(-1px)',
  '--ui-motion-press': 'translateY(1px) scale(0.985)',
  '--ui-motion-raise': 'translateY(-1px)',
  '--ui-motion-nudge': 'scale(0.97)',
} as const;

export function materialVariables() {
  const v = colorVar;
  const finishes = new Set([
    ...Object.values(SURFACE_ROLES).flatMap((role) => role.finishes),
    ...BOARD_MATERIAL_FINISHES,
  ]);

  return [
    ...Array.from(finishes, (name) => [`--ui-finish-${name}`, 'none'] as const),
    ...Object.entries(renderElevations()).map(
      ([name, value]) => [`--ui-elev-${kebab(name)}`, value] as const
    ),
    ['--ui-drop-piece', 'none'] as const,
    ['--ui-drop-lifted', `drop-shadow(0 2px 3px ${v('shadowSoft')})`] as const,
    ['--ui-drop-halo', `drop-shadow(0 0 1px ${v('boardCardInk')})`] as const,
    ...Object.entries(FEEDBACK_MOTION),
    ...Object.entries(LIGHTING),
  ];
}

function growMaterials(
  css: string,
  all: readonly (readonly [string, string])[]
): Set<string> {
  const chosen = new Set<string>();
  let text = css;
  let grown = true;
  for (let pass = 0; grown && pass <= all.length; pass++) {
    grown = false;
    for (const [name, value] of all) {
      if (chosen.has(name) || !text.includes(`var(${name})`)) continue;
      chosen.add(name);
      text += value;
      grown = true;
    }
  }
  return chosen;
}

function documentSchemeDeclarations(
  needed: ReadonlySet<ColorTokenName>,
  materials: readonly string[],
  scheme: ColorScheme
): string {
  const colors = [...needed].map(
    (name) => `--ui-color-${kebab(name)}:${colorValue(name, scheme)}`
  );
  return `color-scheme:${scheme};${[...colors, ...materials].join(';')}`;
}

function launchCanvas(scheme: ColorScheme): string {
  return `--ui-launch-canvas:${COLOR_PALETTES[scheme].background}`;
}

export function withDocumentPalette(css: string): string {
  const all = [
    ...materialVariables(),
    ['--ui-launch-size', `${LAUNCH_ICON_PERCENT}vmin`] as const,
  ];
  const chosen = growMaterials(css, all);
  const materials = all
    .filter(([name]) => chosen.has(name))
    .map(([name, value]) => `${name}:${value}`);
  const themed = css.includes('var(--ui-launch-canvas)');
  const needed = new Set(
    COLOR_TOKEN_NAMES.filter((name) =>
      [css, ...materials].join('').includes(colorVar(name))
    )
  );
  for (const name of [...needed]) {
    const primitive = COLOR_REFERENCES[name]?.primitive;
    if (primitive !== undefined) needed.add(primitive);
  }
  const declarations = (scheme: ColorScheme) =>
    documentSchemeDeclarations(
      needed,
      themed ? [...materials, launchCanvas(scheme)] : materials,
      scheme
    );
  const dark = declarations('dark');
  const light = declarations('light');
  return [
    `:root{${dark}}`,
    `:root[data-theme="light"]{${light}}`,
    `@media (prefers-color-scheme:light){:root:not([data-theme]){${light}}}`,
    documentMetrics(css),
    css,
  ].join('\n');
}

const SCRIPT_LITERAL_ESCAPE: Readonly<Record<string, string>> = {
  '<': '\\u003c',
  '>': '\\u003e',
  '\b': '\\b',
  '\f': '\\f',
  '\n': '\\n',
  '\r': '\\r',
  '\t': '\\t',
  '\0': '\\0',
  '\u2028': '\\u2028',
  '\u2029': '\\u2029',
};

/** Writes a value into a script, where it can never end the script itself. */
export function scriptLiteral(value: string | object): string {
  return JSON.stringify(value).replace(
    /[<>\b\f\n\r\t\0\u2028\u2029]/g,
    (character) => SCRIPT_LITERAL_ESCAPE[character] ?? character
  );
}

export function documentThemeBootScript(): string {
  const key = scriptLiteral(THEME_PREFERENCE_STORAGE_KEY);
  const attr = scriptLiteral(THEME_PREFERENCE_VALUE_ATTR);
  const darkBg = scriptLiteral(COLOR_PALETTES.dark.background);
  const lightBg = scriptLiteral(COLOR_PALETTES.light.background);
  return `(function(){var s;try{var r=JSON.parse(localStorage.getItem(${key})||"null");s=r&&r[${attr}];}catch(_){}if(s!=="light"&&s!=="dark"){s=matchMedia("(prefers-color-scheme: light)").matches?"light":"dark";}document.documentElement.setAttribute("data-theme",s);var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content",s==="light"?${lightBg}:${darkBg});})();`;
}
