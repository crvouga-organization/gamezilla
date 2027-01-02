import { describe, expect, test } from 'bun:test';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { removeTree } from '@platform/fs-server/remove-tree';
import {
  findWorkspaceRoot,
  readWorkspaces,
  workspaceCategory,
  workspaceOwner,
  workspaceTier,
} from '@platform/fs-server/workspaces';
import { slashPath } from '@platform/os-shared/slash-path';

const REPO_ROOT = findWorkspaceRoot(import.meta.dir);
const ENTRY = fileURLToPath(
  import.meta.resolve('@platform/tailwind-shared/tailwind.css')
);
const CLI = join(
  dirname(fileURLToPath(import.meta.resolve('@tailwindcss/cli/package.json'))),
  'dist/index.mjs'
);

async function compiledStyles(): Promise<string> {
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
    return await readFile(out, 'utf8');
  } finally {
    removeTree(scratch, { whenLocked: 'leave' });
  }
}

describe('token color utilities', () => {
  test('compiling the Tailwind entry emits bg-surface-overlay', async () => {
    const css = await compiledStyles();
    expect(css).toMatch(
      /\.bg-surface-overlay\s*\{\s*background-color:\s*var\(--ui-color-surface-overlay\);?\s*\}/
    );
    expect(css).toContain('.border-border');
    expect(css).toContain('.bg-scrim');
  }, 30_000);
});

// regression: start-up-styles-from-ordinary-words
test('ordinary words in the code add no utility nobody asked for', async () => {
  const css = await compiledStyles();
  expect(css).not.toMatch(
    /\.(?:backdrop-filter|container|filter|ordinal|transition)\s*\{/
  );
  expect(css).not.toContain('--tw-backdrop-blur');
}, 30_000);

test('application code cannot contribute utilities to the renderer', async () => {
  const css = await readFile(ENTRY, 'utf8');
  expect(css).toContain('source(none)');
  const sources = css
    .split('\n')
    .filter((line) => line.startsWith('@source "'));
  expect(sources.length).toBeGreaterThan(0);
  const ownerOf = workspaceOwner(readWorkspaces(REPO_ROOT), REPO_ROOT);
  const sharedProductClients = new Set([
    '@product/battleship-board-client',
    '@product/chess-board-client',
    '@product/collab-ui-client',
    '@product/feedback-client',
    '@product/game-board-ui-client',
    '@product/game-companion-client',
    '@product/game-sensory-client',
    '@product/game-ui-client',
    '@product/test-console-client',
    '@product/hearts-board-client',
    '@product/quoridor-board-client',
    '@product/sokoban-board-client',
    '@product/space-setup-client',
    '@product/space-ui-client',
    '@product/turn-game-client',
    '@product/ui-records-client',
    '@product/ui-shell-client',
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
