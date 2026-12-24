import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { findWorkspaceRoot } from '@pkgs/fs-server-ts/workspaces';
import { matchesLaunchPalette } from '@pkgs/ui-root-shared-ts/testing';
import {
  designSystemViteSetup,
  openingDocument,
} from '@pkgs/vite-workspace-resolver-server-ts/design-system-plugins';

describe('designSystemViteSetup', () => {
  test('provides the boot canvas color and inline document fragment plugin', () => {
    const setup = designSystemViteSetup({
      repoRoot: '/project',
      subject: 'harness',
    });
    expect(matchesLaunchPalette(setup.define)).toBe(true);
    expect(setup.plugins).toHaveLength(1);
  });

  test('preloads the display font for the application', () => {
    const setup = designSystemViteSetup({
      repoRoot: '/project',
      subject: 'application',
    });
    expect(setup.plugins).toHaveLength(3);
    expect(setup.plugins).toContainEqual(
      expect.objectContaining({ name: 'preload-font' })
    );
    expect(setup.plugins).toContainEqual(
      expect.objectContaining({ name: 'standalone-recovery' })
    );
  });
});

test('installed keeps the display font without the browser recovery endpoint', () => {
  const { policy, render } = openingDocument(
    findWorkspaceRoot(import.meta.dirname),
    'installed'
  );
  expect(policy.recovery).toBeNull();
  expect(policy.preload).not.toBeNull();
  const html = render('<script type="module" src="./src/root.ts"></script>');
  expect(html).toContain('viewport-fit=cover');
  expect(html).not.toContain('apple-touch-startup-image');
  expect(html).toContain('data-startup-shell');
  expect(html).not.toContain('%ENTRY_SCRIPT%');
});

test('site keeps the display font and emits the browser recovery endpoint', () => {
  const { policy, render } = openingDocument(
    findWorkspaceRoot(import.meta.dirname),
    'site'
  );
  expect(policy.recovery).toEqual({
    path: 'pkgs/ui-shell-client-ts/src/unregister.html',
    file: 'unregister.html',
  });
  expect(policy.preload).not.toBeNull();
  const html = render('<script type="module" src="./src/root.ts"></script>');
  expect(html).toContain('viewport-fit=cover');
  expect(html).not.toContain('apple-touch-startup-image');
  expect(html).toContain('data-startup-shell');
  expect(html).not.toContain('%ENTRY_SCRIPT%');
});

test.each(['application', 'installed', 'site'] as const)(
  '%s prewarms the design system on startup',
  (subject) => {
    const setup = designSystemViteSetup({ repoRoot: '/project', subject });
    expect(setup.warmup).toEqual([
      ...(subject === 'site'
        ? ['../../pkgs/ui-root-client-ts/src/private-workspace.css']
        : []),
      '../../pkgs/tailwind-shared-ts/src/tailwind.css',
      '../../pkgs/ui-root-client-ts/src/hosts.css',
    ]);
  }
);

test.each(['application', 'installed', 'site'] as const)(
  '%s adds component styles without restyling the whole page on first open',
  (subject) => {
    const repoRoot = join(import.meta.dirname, '../../..');
    const html = openingDocument(repoRoot, subject).render(
      '<script type="module" src="./src/root.ts"></script>'
    );
    const nonceTags = html.match(/<meta[^>]*property="csp-nonce"[^>]*>/g);
    expect(nonceTags).toHaveLength(1);
    expect(nonceTags?.[0]).not.toContain('nonce=');
    expect(nonceTags?.[0]).not.toContain('content=');
  }
);
