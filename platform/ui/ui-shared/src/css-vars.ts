import { breakpoint } from './breakpoints';
import { CSS_VAR_COLORS } from './color-palette';
import type { ColorScheme } from './colors-types';
import {
  COLOR_TOKEN_NAMES,
  colorValue,
  kebab,
  materialVariables,
} from './document-palette';
import { fonts } from './fonts';
import { accentBlock, gameSurfaceBlocks } from './game-surface-css';
import { layer } from './layers';
import { duration, easing } from './motion';
import {
  borderRadius,
  fontLeading,
  fontSize,
  fontWeight,
  lineHeight,
  opacity,
  radiusRole,
  spaceRole,
  spaceSize,
  spacing,
} from './scale';
import {
  barSize,
  controlSize,
  iconSize,
  maxWidth,
  ringSize,
  toggleSize,
} from './sizes';
import { textStyleCssLines } from './typography';
import { visualMetrics } from './visual-metrics';

export { GAME_SURFACE_NAMES, type GameSurfaceName } from './game-surface-css';
export { CSS_VAR_COLORS };

function paletteLines(scheme: ColorScheme, indent = '  '): string[] {
  const lines = [`${indent}color-scheme: ${scheme};`];
  for (const name of COLOR_TOKEN_NAMES) {
    lines.push(
      `${indent}--ui-color-${kebab(name)}: ${colorValue(name, scheme)};`
    );
  }
  for (const [name, value] of materialVariables()) {
    lines.push(`${indent}${name}: ${value};`);
  }
  lines.push(`${indent}--ui-shadow-float: var(--ui-elev-overlay);`);
  lines.push(`${indent}--ui-on-fg: var(--ui-color-text);`);
  lines.push(`${indent}--ui-on-fg-muted: var(--ui-color-text-secondary);`);
  lines.push(`${indent}--ui-on-icon: var(--ui-color-icon);`);
  return lines;
}

function rootBlock(): string {
  const lines = paletteLines('dark');
  for (const [key, value] of Object.entries(spacing)) {
    lines.push(`  --ui-space-${key.replace('.', '-')}: ${value}px;`);
  }
  for (const [key, value] of Object.entries(spaceRole)) {
    lines.push(`  --ui-space-${key}: ${value}px;`);
  }
  for (const [key, value] of Object.entries(fonts)) {
    lines.push(`  --ui-font-${key}: ${value};`);
  }
  for (const [key, value] of Object.entries(fontSize)) {
    lines.push(`  --ui-font-size-${key}: ${value}px;`);
  }
  for (const [key, value] of Object.entries(fontLeading)) {
    lines.push(`  --ui-leading-${key}: ${value}px;`);
  }
  for (const [key, value] of Object.entries(lineHeight)) {
    lines.push(`  --ui-line-height-${key}: ${value};`);
  }
  for (const [key, value] of Object.entries(borderRadius)) {
    lines.push(`  --ui-radius-${key}: ${value}px;`);
  }
  for (const [key, value] of Object.entries(duration)) {
    lines.push(`  --ui-duration-${key}: ${value}ms;`);
  }
  for (const [key, value] of Object.entries(easing)) {
    lines.push(`  --ui-easing-${key}: ${value};`);
  }
  lines.push(...semanticScaleLines());
  lines.push(
    ...Object.entries(visualMetrics).map(
      ([name, value]) => `  ${name}: ${value};`
    )
  );
  lines.push(...textStyleCssLines());
  return `:root {\n${lines.join('\n')}\n}`;
}

function schemeBlocks(): string[] {
  const dark = paletteLines('dark');
  const light = paletteLines('light');
  const common = new Set(dark.filter((line) => light.includes(line)));
  const overrides = (lines: string[]) =>
    lines.filter((line) => !common.has(line)).join('\n');
  const system = overrides(light).replaceAll('\n', '\n  ');
  // :root already declares every shared constant (it uses the dark lines), so
  // a nested theme inherits those unchanged. Redeclare only var() references,
  // which must resolve against the nested theme's own colors, and names an
  // accent or game surface remaps, which a nested theme resets to :root.
  const remapped = declaredNames([accentBlock(), ...gameSurfaceBlocks()]);
  const rebound = [...common].filter(
    (line) => line.includes('var(') || remapped.has(declaredName(line))
  );
  return [
    `[data-theme="light"], [data-theme="dark"] {\n${rebound.join('\n')}\n}`,
    `[data-theme="light"] {\n${overrides(light)}\n}`,
    `[data-theme="dark"] {\n${overrides(dark)}\n}`,
    `@media (prefers-color-scheme: light) {\n  :root:not([data-theme]) {\n    ${system}\n  }\n}`,
  ];
}

function declaredName(line: string): string {
  return line.trim().split(':')[0] ?? '';
}

function declaredNames(blocks: readonly string[]): Set<string> {
  return new Set(
    blocks.flatMap((block) =>
      block
        .split('\n')
        .filter((line) => line.trim().startsWith('--'))
        .map(declaredName)
    )
  );
}

function percent(fraction: number): string {
  return `${Math.round(fraction * 1000) / 10}%`;
}

function semanticScaleLines(): string[] {
  const px = (prefix: string, scale: Readonly<Record<string, number>>) =>
    Object.entries(scale).map(
      ([key, value]) => `  --ui-${prefix}-${key}: ${value}px;`
    );
  const rawRadii = new Set(Object.keys(borderRadius));
  const namedRadii = Object.fromEntries(
    Object.entries(radiusRole).filter(([key]) => !rawRadii.has(key))
  );
  return [
    ...px('space', spaceSize),
    ...px('radius', namedRadii),
    ...Object.entries(fontWeight).map(
      ([key, value]) => `  --ui-font-weight-${key}: ${value};`
    ),
    ...px('icon-size', iconSize),
    ...px('control-size', controlSize),
    ...px('max-width', maxWidth),
    ...px('toggle', toggleSize),
    ...px('bar', barSize),
    ...px('ring', ringSize),
    ...px('breakpoint', breakpoint),
    ...Object.entries(layer).map(
      ([key, value]) => `  --ui-layer-${key}: ${value};`
    ),
    ...Object.entries(opacity).map(
      ([key, value]) => `  --ui-opacity-${key}: ${percent(value)};`
    ),
  ];
}

const THEME_RESETS: readonly string[] = [
  '--color-*: initial;',
  '--text-*: initial;',
  '--font-*: initial;',
  '--font-weight-*: initial;',
  '--leading-*: initial;',
  '--tracking-*: initial;',
  '--radius-*: initial;',
  '--shadow-*: initial;',
  '--inset-shadow-*: initial;',
  '--drop-shadow-*: initial;',
  '--text-shadow-*: initial;',
  '--blur-*: initial;',
  '--ease-*: initial;',
  '--animate-*: initial;',
  '--container-*: initial;',
  '--breakpoint-*: initial;',
  '--perspective-*: initial;',
  '--aspect-*: initial;',
];

const THEME_SYSTEM_COLORS: readonly string[] = [
  '--color-transparent: transparent;',
  '--color-current: currentColor;',
  '--color-inherit: inherit;',
  '--color-system-canvas: Canvas;',
  '--color-system-text: CanvasText;',
];

function themeFontLines(): readonly string[] {
  const weights = Object.keys(fontWeight).map((key) => {
    const cssKey = key === 'regular' ? 'normal' : key;
    return `  --font-weight-${cssKey}: var(--ui-font-weight-${key});`;
  });
  const textSteps = Object.keys(fontSize).flatMap((key) => [
    `  --text-${key}: var(--ui-font-size-${key});`,
    `  --text-${key}--line-height: var(--ui-leading-${key});`,
  ]);
  const lineHeights = Object.keys(lineHeight).map(
    (key) => `  --leading-${key}: var(--ui-line-height-${key});`
  );
  return [
    '  --font-sans: var(--ui-font-sans);',
    '  --font-display: var(--ui-font-display);',
    '  --font-mono: var(--ui-font-mono);',
    '  --default-font-family: var(--ui-font-sans);',
    '  --default-mono-font-family: var(--ui-font-mono);',
    '',
    ...textSteps,
    ...weights,
    ...lineHeights,
  ];
}

function themeScaleLines(): readonly string[] {
  const radii = [
    ...Object.keys(borderRadius).filter((key) => key !== 'none'),
    ...Object.keys(radiusRole).filter((key) => !(key in borderRadius)),
  ].map((key) => `  --radius-${key}: var(--ui-radius-${key});`);
  const spaces = Object.keys(spaceSize).map(
    (key) => `  --spacing-ui-${key}: var(--ui-space-${key});`
  );
  const controls = Object.keys(controlSize).map(
    (key) => `  --spacing-ui-control-${key}: var(--ui-control-size-${key});`
  );
  const icons = Object.keys(iconSize).map(
    (key) => `  --spacing-ui-icon-${key}: var(--ui-icon-size-${key});`
  );
  const widths = Object.keys(maxWidth).map(
    (key) => `  --container-ui-${key}: var(--ui-max-width-${key});`
  );
  const opacities = Object.keys(opacity).map(
    (key) => `  --opacity-${key}: var(--ui-opacity-${key});`
  );
  const layers = Object.keys(layer).map(
    (key) => `  --z-index-${kebab(key)}: var(--ui-layer-${key});`
  );
  const breaks = Object.entries(breakpoint).map(
    ([key, value]) => `  --breakpoint-${key}: ${value}px;`
  );
  return [
    ...radii,
    '',
    '  --shadow-float: var(--ui-shadow-float);',
    '',
    '  --ease-out: var(--ui-easing-standard);',
    '  --default-transition-duration: var(--ui-duration-fast);',
    '  --default-transition-timing-function: var(--ui-easing-standard);',
    '',
    ...breaks,
    '',
    ...spaces,
    ...controls,
    ...icons,
    ...widths,
    ...opacities,
    ...layers,
  ];
}

function themeColorLines(): string[] {
  return COLOR_TOKEN_NAMES.map((name) => {
    const cssName = kebab(name);
    const single = `  --color-${cssName}: var(--ui-color-${cssName});`;
    return single.length > 80
      ? `  --color-${cssName}: var(\n    --ui-color-${cssName}\n  );`
      : single;
  });
}

export function renderThemeCss(): string {
  const body = [
    ...THEME_RESETS.map((line) => `  ${line}`),
    '',
    ...themeFontLines(),
    '',
    ...themeScaleLines(),
    '',
    ...THEME_SYSTEM_COLORS.map((line) => `  ${line}`),
  ].join('\n');
  return `@theme {\n${body}\n}\n\n@theme inline {\n${themeColorLines().join('\n')}\n}\n`;
}

function cssBlocks(blocks: readonly string[]): string {
  return `${blocks.filter(Boolean).join('\n\n')}\n`;
}

function openingTokenBlocks(): string[] {
  return [rootBlock(), ...schemeBlocks(), accentBlock()];
}

/** Every generated token: the app-wide sheet and the game surface remaps. */
export function renderTokensCss(): string {
  return cssBlocks([...openingTokenBlocks(), ...gameSurfaceBlocks()]);
}

/** The tokens every screen needs, written to tokens.css. */
export function renderOpeningTokensCss(): string {
  return cssBlocks(openingTokenBlocks());
}

/**
 * Game surface remaps, written to game-surface-tokens.css. Only game boards
 * set data-game-surface, so the boards load this sheet, not the opening.
 */
export function renderGameSurfaceTokensCss(): string {
  return cssBlocks(gameSurfaceBlocks());
}
