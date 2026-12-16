import {
  ACTIVITY_PETALS,
  ACTIVITY_REVOLUTION_MS,
  activityIndicatorMarkup,
} from './activity-indicator';
import { APP_ICON_SVG, LAUNCH_ICON_PERCENT } from './app-icon';
import { COLOR_PALETTE, COLOR_PALETTES } from './color-palette';
import { readColor } from './design-tokens';
import { COLOR_TOKEN_NAMES, colorValue } from './document-palette';

const COLOR =
  /#[0-9a-fA-F]{3,8}\b|color-mix\((?:[^()]|\([^()]*\))*\)|(?:rgba?|hsla?|oklch)\([^)]*\)/g;

const INDICATOR_SIZE = 40;

function activityStep(): string {
  return `${ACTIVITY_REVOLUTION_MS}ms steps(${ACTIVITY_PETALS}, end)`;
}

function indicatorMatches(html: string, scope: string): boolean {
  return (
    scope.includes(activityIndicatorMarkup(INDICATOR_SIZE)) &&
    html.includes(activityStep())
  );
}

function productShellIssues(html: string): string[] {
  const start = html.search(/<div\b[^>]*\bdata-startup-shell\b[^>]*>/i);
  const end = html.indexOf('<div id="root">');
  if (start === -1 || end < start) {
    return ['the opening document has no startup shell'];
  }
  const body = html.slice(start, end);
  const issues: string[] = [];
  const name = /aria-label="Opening ([^"]+)"/.exec(body);
  if (name === null || (name[1] ?? '').trim() === '') {
    issues.push('the opening document does not announce the product name');
  }
  issues.push(...launchCanvasIssues(html));
  if (!html.includes(`--ui-launch-size:${LAUNCH_ICON_PERCENT}vmin`))
    issues.push('the opening icon size differs from the launch artwork');
  if (!indicatorMatches(html, body)) {
    issues.push('the opening indicator differs from the design system');
  }
  return issues;
}

function harnessShellIssues(html: string): string[] {
  if (indicatorMatches(html, html)) return [];
  return ['the harness opening indicator differs from the design system'];
}

function colorIssues(html: string): string[] {
  const allowed = new Set([
    ...(APP_ICON_SVG.match(COLOR) ?? []),
    ...Object.values(COLOR_PALETTES.dark),
    ...Object.values(COLOR_PALETTES.light),
    ...COLOR_TOKEN_NAMES.map((name) => colorValue(name, 'dark')),
    ...COLOR_TOKEN_NAMES.map((name) => colorValue(name, 'light')),
  ]);
  return [...html.matchAll(COLOR)]
    .filter((match) => !allowed.has(match[0]))
    .map((match) => `${match[0]} is not a design-token color`);
}

export function startupShellIssues(
  html: string,
  surface: 'product' | 'harness'
): readonly string[] {
  const shellIssues =
    surface === 'product' ? productShellIssues(html) : harnessShellIssues(html);
  return [...shellIssues, ...colorIssues(html)];
}

function hasCssDeclaration(
  html: string,
  selector: string,
  declaration: string
): boolean {
  for (const segment of html.split(`${selector}{`).slice(1)) {
    const end = segment.indexOf('}');
    if (end !== -1 && segment.slice(0, end).includes(declaration)) return true;
  }
  return false;
}

export function launchCanvasIssues(html: string): string[] {
  const issues: string[] = [];
  for (const scheme of ['dark', 'light'] as const) {
    const selector = scheme === 'dark' ? ':root' : ':root[data-theme="light"]';
    const canvas = `--ui-launch-canvas:${COLOR_PALETTES[scheme].background}`;
    if (!hasCssDeclaration(html, selector, canvas)) {
      issues.push(
        'the ' + scheme + ' opening backdrop differs from the theme canvas'
      );
    }
  }
  return issues;
}

export function androidLaunchColorIssues(
  lightXml: string,
  darkXml: string
): readonly string[] {
  const issues: string[] = [];
  if (
    !lightXml.includes(COLOR_PALETTES.light.background) ||
    lightXml.includes(COLOR_PALETTES.dark.background)
  ) {
    issues.push(
      'the light Android splash color differs from the light theme canvas'
    );
  }
  if (
    !darkXml.includes(COLOR_PALETTES.dark.background) ||
    darkXml.includes(COLOR_PALETTES.light.background)
  ) {
    issues.push(
      'the dark Android splash color differs from the dark theme canvas'
    );
  }
  return issues;
}

export function openingThemeIssues(html: string): string[] {
  const issues: string[] = [...launchCanvasIssues(html)];
  if (!html.includes('--ui-color-background:var(--ui-color-bg)'))
    issues.push('opening document has no background binding');
  for (const scheme of ['dark', 'light'] as const) {
    if (!html.includes('--ui-color-bg:' + COLOR_PALETTES[scheme].background))
      issues.push('opening document misses the ' + scheme + ' background');
  }
  if (!html.includes(':root[data-theme="light"]'))
    issues.push('missing light theme');
  if (!html.includes(activityStep() + ' infinite'))
    issues.push('opening activity has a different cadence');
  return issues;
}

export function matchesLaunchPalette(bindings: unknown): boolean {
  if (
    typeof bindings !== 'object' ||
    !bindings ||
    Object.keys(bindings).length !== 1
  )
    return false;
  const key = 'import.meta.env.APP_CANVAS_COLOR';
  return (
    key in bindings &&
    bindings[key] === JSON.stringify(COLOR_PALETTE.background)
  );
}

type Sample = readonly [path: string, value: object];
export function changedColors(
  before: readonly Sample[],
  after: readonly Sample[]
): readonly string[] {
  const issues: string[] = [];
  if (before.length !== after.length) issues.push('changed number of colors');
  for (const [index, [path, value]] of before.entries()) {
    const result = after[index];
    if (
      !result ||
      result[0] !== path ||
      readColor(value) !== readColor(result[1])
    )
      issues.push(path);
  }
  return issues;
}
