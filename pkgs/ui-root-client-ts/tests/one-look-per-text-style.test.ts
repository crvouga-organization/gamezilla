import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  renderThemeCss,
  renderTokensCss,
} from '@pkgs/ui-root-shared-ts/css-vars';

const LOOK = [
  'font-family',
  'font-size',
  'line-height',
  'font-weight',
  'letter-spacing',
  'color',
  'font-variant-numeric',
  'text-decoration',
] as const;

type Declarations = ReadonlyMap<string, string>;

function tokenValues(): Declarations {
  const css = renderTokensCss() + renderThemeCss();
  const values = new Map<string, string>();
  for (const match of css.matchAll(/(--ui-[\w-]+):\s*([^;]+);/g)) {
    const [, name, value] = match;
    if (name !== undefined && value !== undefined && !values.has(name)) {
      values.set(name, value.trim());
    }
  }
  return values;
}

function resolve(value: string, tokens: Declarations): string {
  let resolved = value;
  for (let pass = 0; pass < 8 && resolved.includes('var(--ui-'); pass += 1) {
    resolved = resolved.replace(
      /var\((--ui-[\w-]+)\)/g,
      (whole, name: string) => tokens.get(name) ?? whole
    );
  }
  return resolved;
}

function topLevelRules(css: string): { selectors: string[]; body: string }[] {
  const outside = css.replace(
    /@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g,
    ''
  );
  return [...outside.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => ({
    selectors: (match[1] ?? '').split(',').map((selector) => selector.trim()),
    body: match[2] ?? '',
  }));
}

function declarations(body: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const line of body.split(';')) {
    const colon = line.indexOf(':');
    if (colon > 0) {
      found.set(line.slice(0, colon).trim(), line.slice(colon + 1).trim());
    }
  }
  return found;
}

function textStyleLooks(): Map<string, string> {
  const css = readFileSync(
    new URL('../src/hosts.css', import.meta.url),
    'utf8'
  );
  const tokens = tokenValues();
  const rules = topLevelRules(css);
  const own = new Map<string, Map<string, string>>();
  for (const rule of rules) {
    for (const selector of rule.selectors) {
      const name = /^\.(text(?:[A-Z]\w*)?)$/.exec(selector)?.[1];
      if (name === undefined) continue;
      const merged = own.get(name) ?? new Map<string, string>();
      for (const [property, value] of declarations(rule.body)) {
        merged.set(property, value);
      }
      own.set(name, merged);
    }
  }
  const base = own.get('text') ?? new Map<string, string>();
  const looks = new Map<string, string>();
  for (const [name, style] of own) {
    if (name === 'text') continue;
    const look = LOOK.map(
      (property) =>
        `${property}:${resolve(style.get(property) ?? base.get(property) ?? 'normal', tokens)}`
    ).join(';');
    looks.set(name, look);
  }
  return looks;
}

test('every text style in the design system looks different from every other', () => {
  const looks = textStyleLooks();
  expect(looks.size).toBeGreaterThan(8);
  const byLook = new Map<string, string[]>();
  for (const [name, look] of looks) {
    byLook.set(look, [...(byLook.get(look) ?? []), name]);
  }
  const twins = [...byLook.values()].filter((names) => names.length > 1);
  expect(twins).toEqual([]);
});

test('the merged names are gone, so a screen cannot pick a twin', () => {
  const looks = textStyleLooks();
  for (const name of [
    'textSubtitle',
    'textFootnote',
    'textNavigationTitle',
    'textBodyBold',
  ]) {
    expect(looks.has(name)).toBe(false);
  }
});
