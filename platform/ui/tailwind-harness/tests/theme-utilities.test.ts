import { describe, expect, test } from 'bun:test';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';
import {
  findWorkspaceRoot,
  readWorkspaces,
  workspaceCategory,
  workspaceOwner,
  workspaceTier,
} from '@pkgs/fs-server-ts/workspaces';
import { slashPath } from '@pkgs/os-shared-ts/slash-path';

const REPO_ROOT = findWorkspaceRoot(import.meta.dir);
const ENTRY = fileURLToPath(
  import.meta.resolve('@pkgs/tailwind-shared-ts/tailwind.css')
);
const CLI = join(
  dirname(fileURLToPath(import.meta.resolve('@tailwindcss/cli/package.json'))),
  'dist/index.mjs'
);

describe('token color utilities', () => {
  test('compiling the Tailwind entry emits bg-surface-overlay', async () => {
    const scratch = await mkdtemp(join(tmpdir(), 'tw-theme-'));
    const out = join(scratch, 'out.css');
    try {
      const proc = Bun.spawn(
        ['bun', CLI, '-i', ENTRY, '-o', out, '--cwd', REPO_ROOT],
        { cwd: REPO_ROOT, stdout: 'pipe', stderr: 'pipe' }
      );
      const code = await proc.exited;
      const stderr = await new Response(proc.stderr).text();
      expect(code).toBe(0);
      expect(stderr).not.toMatch(/Error:/i);
      const css = await readFile(out, 'utf8');
      expect(css).toMatch(
        /\.bg-surface-overlay\s*\{\s*background-color:\s*var\(--ui-color-surface-overlay\);?\s*\}/
      );
      expect(css).toContain('.border-border');
      expect(css).toContain('.bg-scrim');
    } finally {
      removeTree(scratch, { whenLocked: 'leave' });
    }
  }, 30_000);
});

test('application code cannot contribute utilities to the renderer', async () => {
  const css = await readFile(ENTRY, 'utf8');
  expect(css).toContain('source(none)');
  const sources = css
    .split('\n')
    .filter((line) => line.startsWith('@source "'));
  expect(sources.length).toBeGreaterThan(0);
  const ownerOf = workspaceOwner(readWorkspaces(REPO_ROOT), REPO_ROOT);
  const sharedProductClients = new Set([
    '@pkgs/battleship-board-client-ts',
    '@pkgs/chess-board-root-client-ts',
    '@pkgs/collab-ui-client-ts',
    '@pkgs/feedback-client-ts',
    '@pkgs/game-board-ui-client-ts',
    '@pkgs/game-companion-client-ts',
    '@pkgs/game-sensory-client-ts',
    '@pkgs/game-ui-client-ts',
    '@pkgs/harness-console-client-ts',
    '@pkgs/hearts-board-client-ts',
    '@pkgs/quoridor-board-client-ts',
    '@pkgs/sokoban-board-client-ts',
    '@pkgs/space-ui-client-ts',
    '@pkgs/turn-game-client-ts',
    '@pkgs/ui-records-client-ts',
    '@pkgs/ui-shell-client-ts',
  ]);
  for (const line of sources) {
    const pattern = /^@source "([^"]+)";$/.exec(line)?.[1];
    if (pattern === undefined)
      throw new Error(`Invalid Tailwind source: ${line}`);
    const absolute = resolve(dirname(ENTRY), pattern);
    const owner = ownerOf(absolute);
    expect(owner, line).toBeDefined();
    if (owner === undefined) continue;
    expect(workspaceCategory(owner), line).toBe('client');
    expect(owner.manifest['language'], line).toBe('typescript');
    expect(
      workspaceTier(owner) === 'platform' ||
        sharedProductClients.has(owner.name),
      line
    ).toBe(true);
    expect(slashPath(relative(owner.directory, absolute)), line).toMatch(
      /^(?:src[\\/]|tests[\\/]example-host\.tsx$)/
    );
  }
});
