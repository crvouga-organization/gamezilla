import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  findWorkspaceRoot,
  readWorkspaces,
  workspaceFiles,
  workspaceTier,
} from '@platform/fs-server/workspaces';

const ROOT = findWorkspaceRoot(import.meta.dirname);
const WORKSPACES = readWorkspaces(ROOT).filter(
  (workspace) => workspaceTier(workspace) !== 'apps'
);

const FLOATING_OR_PRESSED =
  /shadow-float|bg-surface-overlay|bg-surface-elevated|--ui-color-surface-elevated|--ui-elev-(float|button|inset)|--ui-finish-slot/;

function files(pattern: string): string[] {
  return workspaceFiles(WORKSPACES, pattern).filter(
    (file) =>
      !/\.(stories|example|test|checks)\.|\/tests\/|\/storybook\//.test(file)
  );
}

function hairlineCardClasses(): string[] {
  const found: string[] = [];
  for (const file of files('src/**/*.tsx')) {
    const source = readFileSync(join(ROOT, file), 'utf8');
    for (const match of source.matchAll(/["'`]([^"'`\n]*)["'`]/g)) {
      const classes = match[1] ?? '';
      if (
        /\brounded-card\b/.test(classes) &&
        /\bborder-border\b/.test(classes) &&
        !FLOATING_OR_PRESSED.test(classes)
      ) {
        found.push(`${file}: ${classes.trim()}`);
      }
    }
  }
  return found;
}

function hairlineCardRules(): string[] {
  const found: string[] = [];
  for (const file of files('src/**/*.css')) {
    const source = readFileSync(join(ROOT, file), 'utf8');
    for (const match of source.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const body = match[2] ?? '';
      if (
        /border-radius:\s*var\(--ui-radius-card\)/.test(body) &&
        /(^|;|\s)border(-inline)?:[^;]*var\(--ui-color-border\)/.test(body) &&
        !FLOATING_OR_PRESSED.test(body)
      ) {
        found.push(`${file}: ${(match[1] ?? '').trim()}`);
      }
    }
  }
  return found;
}

test('an on-page card or panel never draws the hairline: one card paint, the raised card shadow', () => {
  expect(hairlineCardClasses()).toEqual([]);
  expect(hairlineCardRules()).toEqual([]);
});
