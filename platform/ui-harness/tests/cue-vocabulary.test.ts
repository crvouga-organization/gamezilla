import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { slashPath } from '@platform/os-shared/slash-path';
import { UI_CUES } from '@platform/ui-client/theme-context';

const REPOSITORY_ROOT = join(import.meta.dir, '..', '..', '..');
const TIERS = ['platform', 'product'] as const;

const SOUND_CONFIGURATION = new Set([
  'platform/design-system-client/src/ui-sound-theme.ts',
  'platform/design-system-client/src/ui-cue-policy.ts',
]);
const VOCABULARY = /export const UI_CUES = \[[\s\S]*?\] as const;/;

const NAMES = /['"]([a-z]+(?:-[a-z]+)*)['"]/g;

function sourcesOf(tier: string): string[] {
  const packages = readdirSync(join(REPOSITORY_ROOT, tier));
  return packages.flatMap((pkg) => {
    const src = join(REPOSITORY_ROOT, tier, pkg, 'src');
    try {
      return readdirSync(src, { recursive: true, encoding: 'utf8' })
        .map((file) => `${tier}/${pkg}/src/${slashPath(file)}`)
        .filter((file) => /\.tsx?$/.test(file) && !file.endsWith('.d.ts'))
        .filter((file) => !/\.(stories|example|test)\.tsx?$/.test(file));
    } catch {
      return [];
    }
  });
}

function namedBySources(): ReadonlySet<string> {
  const cues: ReadonlySet<string> = new Set(UI_CUES);
  const named = new Set<string>();
  for (const file of TIERS.flatMap(sourcesOf)) {
    if (SOUND_CONFIGURATION.has(file)) continue;
    const text = readFileSync(join(REPOSITORY_ROOT, file), 'utf8').replace(
      VOCABULARY,
      ''
    );
    if (!/cue/i.test(text)) continue;
    for (const match of text.matchAll(NAMES)) {
      const name = match[1];
      if (name !== undefined && cues.has(name)) named.add(name);
    }
  }
  return named;
}

describe('the cue vocabulary has no dead names', () => {
  test('every cue is named, in a file that deals in cues, by a component or a screen that emits it', () => {
    const named = namedBySources();
    expect(UI_CUES.filter((cue) => !named.has(cue))).toEqual([]);
  });
});
