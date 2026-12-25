import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  findWorkspaceRoot,
  readWorkspaces,
  workspaceFiles,
  workspaceTier,
} from '@platform/fs-server/workspaces';
import { UI_CUES } from '@platform/ui-client/theme-context';

const REPOSITORY_ROOT = findWorkspaceRoot(import.meta.dir);
const WORKSPACES = readWorkspaces(REPOSITORY_ROOT).filter(
  (workspace) => workspaceTier(workspace) !== 'apps'
);

const SOUND_CONFIGURATION = new Set([
  'platform/ui/design-system-client/src/ui-sound-theme.ts',
  'platform/ui/design-system-client/src/ui-cue-policy.ts',
]);
const VOCABULARY = /export const UI_CUES = \[[\s\S]*?\] as const;/;

const NAMES = /['"]([a-z]+(?:-[a-z]+)*)['"]/g;

function sources(): string[] {
  return workspaceFiles(WORKSPACES, 'src/**/*.{ts,tsx}').filter(
    (file) =>
      !file.endsWith('.d.ts') && !/\.(stories|example|test)\.tsx?$/.test(file)
  );
}

function namedBySources(): ReadonlySet<string> {
  const cues: ReadonlySet<string> = new Set(UI_CUES);
  const named = new Set<string>();
  for (const file of sources()) {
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
