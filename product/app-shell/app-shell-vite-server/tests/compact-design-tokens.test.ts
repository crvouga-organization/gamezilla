import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { changedColors } from '@platform/ui-shared/testing';
import {
  compactDesignTokensJson,
  inlineArtworkColors,
  stripDesignTokenMetadata,
} from '@product/app-shell-vite-server/compact-design-tokens';

const TOKENS_PATH = resolve(
  import.meta.dir,
  '../../../../platform/ui/ui-shared/src/design-tokens.json'
);

type Color = readonly [path: string, value: object];

const MAX_NODES = 100_000;

function colorValues(root: unknown): readonly Color[] {
  const colors: Color[] = [];
  const stack: [path: string, node: unknown][] = [['', root]];
  for (let step = 0; step < MAX_NODES && stack.length > 0; step++) {
    const [path, node] = stack.pop() ?? ['', null];
    if (typeof node !== 'object' || node === null) continue;
    if ('hex' in node) colors.push([path, node]);
    else {
      for (const [key, child] of Object.entries(node)) {
        stack.push([`${path}.${key}`, child]);
      }
    }
  }
  return colors.toSorted(([a], [b]) => a.localeCompare(b));
}

describe('compactDesignTokens', () => {
  test('strips $description, $type, and the fields an sRGB hex already implies', () => {
    const sample = {
      $description: 'root description',
      color: {
        $type: 'color',
        bg: {
          $description: 'canvas background',
          $value: {
            colorSpace: 'srgb',
            components: [0.078, 0.071, 0.122],
            alpha: 1,
            hex: '#14121f',
          },
        },
        scrim: {
          $value: {
            colorSpace: 'srgb',
            components: [0.078, 0.071, 0.122],
            alpha: 0.45,
            hex: '#14121f',
          },
        },
        alphaOnly: {
          $value: {
            colorSpace: 'srgb',
            components: [1, 1, 1],
            alpha: 0.5,
          },
        },
      },
    };
    expect(stripDesignTokenMetadata(sample)).toEqual({
      color: {
        bg: { $value: { hex: '#14121f' } },
        scrim: { $value: { alpha: 0.45, hex: '#14121f' } },
        alphaOnly: {
          $value: { colorSpace: 'srgb', components: [1, 1, 1], alpha: 0.5 },
        },
      },
    });
  });

  test('meaningfully compacts design-tokens.json while producing valid JSON', () => {
    const raw = readFileSync(TOKENS_PATH, 'utf8');
    const compacted = compactDesignTokensJson(raw);
    expect(compacted.length).toBeLessThan(
      JSON.stringify(JSON.parse(raw)).length
    );
    const parsed: unknown = JSON.parse(compacted);
    expect(
      typeof parsed === 'object' &&
        parsed !== null &&
        'color' in parsed &&
        'space' in parsed &&
        !('$description' in parsed)
    ).toBe(true);
  });
});

describe('compacted color tokens', () => {
  test('every color reads the same after compaction', () => {
    const source: unknown = JSON.parse(readFileSync(TOKENS_PATH, 'utf8'));
    const colors = colorValues(source);
    const compacted = colorValues(stripDesignTokenMetadata(source));
    expect(colors.length).toBeGreaterThan(0);
    expect(changedColors(colors, compacted)).toEqual([]);
    expect(
      compacted.filter(
        ([, value]) =>
          'colorSpace' in value || ('alpha' in value && value.alpha === 1)
      )
    ).toEqual([]);
  });
});

test('only direct palette colors on native elements become literal SVG paint', () => {
  const output = inlineArtworkColors(`
    import { ART as palette } from '@platform/ui-shared/artwork';
    const scene = <path fill={palette.ink} stroke={palette.ivory} />;
    const dynamic = <path fill={palette[key]} stroke={palette.unknown} />;
    const component = <Shape fill={palette.ink} />;
    const shadowed = (palette) => <circle stroke={palette.ink} />;
  `);
  expect(output).toMatch(/<path fill="#[a-f0-9]+" stroke="#[a-f0-9]+"/i);
  expect(output).toContain('fill={palette[key]} stroke={palette.unknown}');
  expect(output).toContain('<Shape fill={palette.ink}');
  expect(output).toContain('<circle stroke={palette.ink}');
});
