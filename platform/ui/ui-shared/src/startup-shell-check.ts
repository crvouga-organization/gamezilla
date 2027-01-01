import { ACTIVITY_CYCLE } from './activity-indicator';
import { activityIndicatorMarkup } from './activity-indicator';
import { APP_ICON_SVG, LAUNCH_ICON_PERCENT } from './app-icon';
import { COLOR_PALETTE, COLOR_PALETTES } from './color-palette';
import { readColor } from './design-tokens';
import { COLOR_TOKEN_NAMES, colorValue } from './document-palette';
import { spacing } from './scale';

function activityCadenceMatches(html: string): boolean {
  return (
    html.includes(`--ui-activity-cycle:${ACTIVITY_CYCLE}`) &&
    html.includes('var(--ui-activity-cycle) infinite')
  );
}

function indicatorMatches(html: string, scope: string): boolean {
  return (
    scope.includes(activityIndicatorMarkup(spacing[10])) &&
    activityCadenceMatches(html)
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

function isHexDigit(code: number): boolean {
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 70) ||
    (code >= 97 && code <= 102)
  );
}

function isWordChar(code: number): boolean {
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 95
  );
}

function hexEnd(html: string, start: number): number {
  const limit = Math.min(html.length, start + 8);
  for (let end = start; end < limit; end += 1) {
    if (!isHexDigit(html.charCodeAt(end))) return end;
  }
  return limit;
}

function readHexColor(html: string, index: number): string | null {
  if (html.charCodeAt(index) !== 35) return null;
  const end = hexEnd(html, index + 1);
  if (end - index < 4) return null;
  if (end < html.length && isWordChar(html.charCodeAt(end))) return null;
  return html.slice(index, end);
}

function functionPrefixLength(html: string, index: number): number {
  if (html.startsWith('rgba(', index) || html.startsWith('hsla(', index))
    return 5;
  if (html.startsWith('rgb(', index) || html.startsWith('hsl(', index))
    return 4;
  if (html.startsWith('oklch(', index)) return 6;
  return 0;
}

type ColorScan = {
  html: string;
  at: number;
  parenFloor: number;
};

function nestedGroupEnd(html: string, open: number): number {
  const close = html.indexOf(')', open + 1);
  if (close === -1) return -1;
  const nested = html.indexOf('(', open + 1);
  if (nested !== -1 && nested < close) return -1;
  return close + 1;
}

function finishColorMix(
  html: string,
  start: number,
  cursor: number
): string | null {
  let resume = cursor;
  for (let at = cursor; at < html.length; at += 1) {
    if (at < resume) continue;
    const code = html.charCodeAt(at);
    if (code === 41) return html.slice(start, at + 1);
    if (code !== 40) continue;
    resume = nestedGroupEnd(html, at);
    if (resume === -1) return null;
  }
  return null;
}

function readColorMixAt(scan: ColorScan): string | null {
  if (scan.at >= scan.parenFloor) return null;
  if (!scan.html.startsWith('color-mix(', scan.at)) return null;
  const value = finishColorMix(
    scan.html,
    scan.at,
    scan.at + 'color-mix('.length
  );
  if (value === null && !scan.html.includes(')', scan.at))
    scan.parenFloor = scan.at;
  return value;
}

function readFunctionAt(scan: ColorScan): string | null {
  if (scan.at >= scan.parenFloor) return null;
  const prefix = functionPrefixLength(scan.html, scan.at);
  if (prefix === 0) return null;
  const close = scan.html.indexOf(')', scan.at + prefix);
  if (close === -1) {
    scan.parenFloor = scan.at;
    return null;
  }
  return scan.html.slice(scan.at, close + 1);
}

function readNextColor(scan: ColorScan): string | null {
  return (
    readHexColor(scan.html, scan.at) ??
    readColorMixAt(scan) ??
    readFunctionAt(scan)
  );
}

function collectColors(html: string): string[] {
  const found: string[] = [];
  const scan: ColorScan = { html, at: 0, parenFloor: html.length };
  let resume = 0;
  for (let at = 0; at < html.length; at += 1) {
    if (at < resume) continue;
    scan.at = at;
    const color = readNextColor(scan);
    if (color === null) continue;
    found.push(color);
    resume = at + color.length;
  }
  return found;
}

function colorIssues(html: string): string[] {
  const allowed = new Set([
    ...collectColors(APP_ICON_SVG),
    ...Object.values(COLOR_PALETTES.dark),
    ...Object.values(COLOR_PALETTES.light),
    ...COLOR_TOKEN_NAMES.map((name) => colorValue(name, 'dark')),
    ...COLOR_TOKEN_NAMES.map((name) => colorValue(name, 'light')),
  ]);
  return collectColors(html)
    .filter((color) => !allowed.has(color))
    .map((color) => `${color} is not a design-token color`);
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

function launchCanvasIssues(html: string): string[] {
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
  if (!activityCadenceMatches(html))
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
