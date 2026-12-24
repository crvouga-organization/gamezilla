import { describe, expect, test } from 'bun:test';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { removeTree } from '@platform/fs-server/remove-tree';

const PKG_ROOT = resolve(import.meta.dir, '..');
const REPO_ROOT = resolve(PKG_ROOT, '../../../../pkgs');
const ENTRY = fileURLToPath(
  import.meta.resolve('@platform/tailwind-shared/tailwind.css')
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
  for (const line of sources)
    expect(line).toMatch(
      /^@source "\.\.\/\.\.\/[a-z-]+-client-ts\/(src\/|tests\/example-host\.tsx)/
    );
});
