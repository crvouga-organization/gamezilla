import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';

const NAMES_ON_HUNDREDS_OF_ELEMENTS = new Set(
  `* div span svg button .box .text [data-component] [data-slot] [role]
   [aria-hidden] [aria-pressed]`.split(/\s+/)
);

const STYLESHEETS = [
  'product/play/game-board-ui-client/src/word-tile-workbench/word-tile-workbench.module.css',
  'product/play/game-ui-client/src/game-screen/game-screen.module.css',
  'product/play/game-ui-client/src/game-session-layout/command-bar.module.css',
  'product/play/game-ui-client/src/game-session-layout/game-result-dialog.module.css',
  'product/play/game-ui-client/src/game-session-layout/game-session-layout.module.css',
  'product/play/game-ui-client/src/game-session-layout/side-rail.module.css',
  'product/play/game-ui-client/src/puzzle-screen/puzzle-screen.module.css',
];

const ONLY_READ_SIDEWAYS =
  /@media[^{]*(?:max-height|height <|orientation: landscape)/;

function split(text: string, separator: RegExp): string[] {
  const parts = [''];
  let depth = 0;
  for (const char of text) {
    if (char === '(' || char === '[') depth++;
    if (char === ')' || char === ']') depth--;
    if (depth === 0 && separator.test(char)) parts.push('');
    else parts.push((parts.pop() ?? '') + char);
  }
  return parts.map((part) => part.trim()).filter(Boolean);
}

const UNFILED = ['*'];
const TOKENS =
  /:(?<nest>is|where|not|has)\((?<list>(?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\)|::?[\w-]+(?:\([^)]*\))?|(?<named>#[\w-]+|\.[\w-]+|\[[\w-]+)|(?<tag>^[a-z][\w-]*)/g;

function weight(names: string[]): number {
  if (names.includes('*')) return 0;
  if (names.length > 1) return 0.5;
  const ranks: Record<string, number> = { '#': 4, '.': 3, '[': 2 };
  return ranks[names[0]?.[0] ?? ''] ?? 1;
}

function heaviest(candidates: string[][]): string[] {
  return candidates.reduce(
    (best, names) => (weight(names) > weight(best) ? names : best),
    UNFILED
  );
}

function ownName({ named, tag }: Record<string, string | undefined>) {
  return [named?.replace(/^\[.*/, '$&]') ?? tag ?? '*'];
}

function plainNamesOf(compound: string): string[] {
  return heaviest(
    [...compound.matchAll(TOKENS)].map(({ groups = {} }) => ownName(groups))
  );
}

function namesOf(compound: string): string[] {
  return heaviest(
    [...compound.matchAll(TOKENS)].map(({ groups = {} }) => {
      const { nest, list = '' } = groups;
      if (nest !== 'is' && nest !== 'where') return ownName(groups);
      return split(list, /,/).flatMap((option) =>
        plainNamesOf(split(option, /[\s>+~]/).pop() ?? '')
      );
    })
  );
}

function inside(above: string[], selector: string): string[] {
  const compounds = split(selector, /[\s>+~]/);
  const at = compounds.findIndex((part) => part.startsWith('&'));
  if (at < 0) return [...above, ...compounds];
  return [
    ...compounds.slice(0, at),
    ...above.slice(0, -1),
    (above.at(-1) ?? '') + (compounds[at] ?? '').slice(1),
    ...compounds.slice(at + 1),
  ];
}

type Block = { selectors: string[][]; skip: boolean; rule: boolean };

function opened(prelude: string, parent: Block): Block {
  if (prelude.startsWith('@'))
    return {
      selectors: parent.selectors,
      skip: parent.skip || ONLY_READ_SIDEWAYS.test(prelude),
      rule: false,
    };
  const selectors = split(prelude, /,/).flatMap((selector) =>
    parent.selectors.map((above) => inside(above, selector))
  );
  return { selectors, skip: parent.skip, rule: true };
}

function resolvedSelectors(css: string): string[][] {
  const source = css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/:global\(([^()]*)\)/g, '$1');
  const blocks: Block[] = [];
  const open: Block[] = [{ selectors: [[]], skip: false, rule: false }];
  for (const [, prelude = '', end] of source.matchAll(/([^;{}]*)([;{}])/g)) {
    if (end === '}') open.pop();
    if (end !== '{') continue;
    const parent = present(open.at(-1), 'a rule opens inside another');
    const block = opened(prelude.trim(), parent);
    blocks.push(block);
    open.push(block);
  }
  return blocks
    .filter((block) => block.rule && !block.skip)
    .flatMap((block) => block.selectors);
}

function sharedSubjectsBelowHas(css: string): string[] {
  return resolvedSelectors(css)
    .filter((compounds) =>
      compounds.slice(0, -1).some((part) => part.includes(':has('))
    )
    .filter((compounds) =>
      namesOf(compounds.at(-1) ?? '').some((name) =>
        NAMES_ON_HUNDREDS_OF_ELEMENTS.has(name)
      )
    )
    .map((compounds) => compounds.join(' '));
}

test('a subject is filed under its first most specific name', () => {
  expect(namesOf('[data-component="A"][data-a]')).toEqual(['[data-component]']);
  expect(namesOf('[data-a][data-component="A"]')).toEqual(['[data-a]']);
  expect(namesOf(':where([data-a])[data-component="A"]')).toEqual(['[data-a]']);
  expect(namesOf('div:where(.a)')).toEqual(['.a']);
  expect(namesOf(':where(section, [data-a]):is(div)')).toEqual(['div']);
  expect(namesOf(':not(.a):has(> .b):first-child')).toEqual(['*']);
});

test('nested rules inherit the :has() of the rule around them', () => {
  expect(
    sharedSubjectsBelowHas(`
      .a:has(> .b) {
        color: red;
        & > div { color: red }
        @container (width < 10rem) { & .c, & > :not(.d) { color: red } }
        &:not(.e) > .box.c { color: red }
        @media (max-height: 440px) { & > * { color: red } }
      }
      .a > :has(.b) { color: red }
    `)
  ).toEqual([
    '.a:has(> .b) div',
    '.a:has(> .b) :not(.d)',
    '.a:has(> .b):not(.e) .box.c',
  ]);
});

// regression: game-move-restyles-every-shared-element
test.each(STYLESHEETS)(
  '%s names its own subjects below an ancestor :has()',
  (path) => {
    const css = readFileSync(
      join(import.meta.dirname, '../../../..', path),
      'utf8'
    );
    expect(sharedSubjectsBelowHas(css)).toEqual([]);
  }
);

test('some component draws every mark these stylesheets look for', () => {
  const root = join(import.meta.dirname, '../../../..');
  const marks = new Set(
    STYLESHEETS.flatMap((path) =>
      [
        ...readFileSync(join(root, path), 'utf8').matchAll(
          /:where\(\[data-([\w-]+)\]\)/g
        ),
      ].map((match) => match[1] ?? '')
    )
  );
  expect(marks.size).toBeGreaterThan(5);
  const sources = [
    'platform/ui/*/src/**/*.tsx',
    'product/{play,spaces}/*/src/**/*.tsx',
    'product/games/*/*/src/**/*.tsx',
  ].flatMap((pattern) => [...new Bun.Glob(pattern).scanSync(root)]);
  const drawn = sources
    .map((path) => readFileSync(join(root, path), 'utf8'))
    .join('\n');
  const camel = (mark: string) =>
    mark.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase());
  expect(
    [...marks].filter(
      (mark) =>
        !drawn.includes(`data-${mark}`) &&
        !new RegExp(`['"]?\\b(?:${mark}|${camel(mark)})['"]?:`).test(drawn)
    )
  ).toEqual([]);
});
