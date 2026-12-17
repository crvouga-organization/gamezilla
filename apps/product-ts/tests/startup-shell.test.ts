import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { startsOnColdShell } from '@apps/product-ts/cold-entry';
import { startupShellIssues } from '@pkgs/ui-root-shared-ts/testing';
import { openingDocument } from '@pkgs/vite-workspace-resolver-server-ts/design-system-plugins';
import { transformFreshLandingDocument } from '@pkgs/vite-workspace-resolver-server-ts/fresh-landing';

const opening = openingDocument(join(import.meta.dir, '../../..'), 'site');

test('the opening document paints navigation in the product palette', async () => {
  const html = await Bun.file(join(import.meta.dir, '..', 'index.html')).text();
  expect(startupShellIssues(opening.render(html), 'product')).toEqual([]);
});

type FakeNode = {
  readonly kind: string;
  readonly attrs: Record<string, string>;
  readonly children: FakeNode[];
  removed: boolean;
  clickHandler: ((event: unknown) => void) | null;
  setAttribute(name: string, value: string): void;
  appendChild(child: FakeNode): void;
  remove(): void;
  addEventListener(type: string, fn: (event: unknown) => void): void;
};

function fakeNode(kind: string): FakeNode {
  return {
    kind,
    attrs: {},
    children: [],
    removed: false,
    clickHandler: null,
    setAttribute(name, value) {
      this.attrs[name] = value;
    },
    appendChild(child) {
      this.children.push(child);
    },
    remove() {
      this.removed = true;
    },
    addEventListener(type, fn) {
      if (type === 'click') this.clickHandler = fn;
    },
  };
}

function runLandingBoot(args: {
  readonly script: string;
  readonly pathname: string;
  readonly width: number;
  readonly savedAccountId?: string;
}) {
  const compact = {
    removed: false,
    content: { cloneNode: () => fakeNode('compact-fragment') },
    remove() {
      this.removed = true;
    },
  };
  const wide = {
    removed: false,
    content: { cloneNode: () => fakeNode('wide-fragment') },
    remove() {
      this.removed = true;
    },
  };
  const startupShell = fakeNode('startup-shell');
  const inserted: FakeNode[] = [];
  const root = {
    parentNode: {
      insertBefore(node: FakeNode) {
        inserted.push(node);
      },
    },
  };
  const doc = {
    getElementById(id: string) {
      if (id === 'fresh-landing-compact') return compact;
      if (id === 'fresh-landing-wide') return wide;
      if (id === 'root') return root;
      return null;
    },
    querySelector(selector: string) {
      return selector === '[data-startup-shell]' ? startupShell : null;
    },
    createElement: (tag: string) => fakeNode(tag),
  };
  const storage = new Map<string, string>(
    args.savedAccountId !== undefined
      ? [['lastLocalAccountId', args.savedAccountId]]
      : []
  );
  const win: Record<string, unknown> = { innerWidth: args.width };
  runInNewContext(args.script, {
    document: doc,
    window: win,
    location: { pathname: args.pathname },
    localStorage: { getItem: (key: string) => storage.get(key) ?? null },
    sessionStorage: { getItem: () => null },
  });
  return { compact, wide, startupShell, inserted, win };
}

test('fresh visitor on / mounts the viewport-matched landing shell while returning visitors and other routes keep the startup shell', async () => {
  const source = await Bun.file(
    join(import.meta.dir, '..', 'index.html')
  ).text();
  const result = transformFreshLandingDocument(opening.render(source), {
    compact: '<div class="themeHost" data-mode="compact"></div>',
    wide: '<div class="themeHost" data-mode="wide"></div>',
  });
  const scriptTag = result.tags.find((tag) => tag.tag === 'script');
  const script =
    typeof scriptTag?.children === 'string' ? scriptTag.children : '';
  expect(script.length).toBeGreaterThan(0);

  const compactRun = runLandingBoot({ script, pathname: '/', width: 390 });
  expect(compactRun.inserted).toHaveLength(1);
  expect(compactRun.inserted[0]?.attrs['data-fresh-landing-shell']).toBe(
    'compact'
  );
  expect(compactRun.inserted[0]?.children[0]?.kind).toBe('compact-fragment');
  expect(compactRun.startupShell.removed).toBe(true);
  expect(compactRun.compact.removed).toBe(true);
  expect(compactRun.wide.removed).toBe(true);

  const fakeButton = {
    closest: () => ({
      getAttribute: (name: string) =>
        name === 'data-testid' ? 'space-start' : null,
      textContent: 'New space',
    }),
  };
  compactRun.inserted[0]?.clickHandler?.({ target: fakeButton });
  expect(compactRun.win['__freshLandingClicks']).toEqual([
    { t: 'space-start', r: null, l: 'New space' },
  ]);

  const wideRun = runLandingBoot({ script, pathname: '/', width: 1440 });
  expect(wideRun.inserted[0]?.attrs['data-fresh-landing-shell']).toBe('wide');
  expect(wideRun.inserted[0]?.children[0]?.kind).toBe('wide-fragment');

  const returning = runLandingBoot({
    script,
    pathname: '/',
    width: 390,
    savedAccountId: 'acct-123',
  });
  expect(returning.inserted).toHaveLength(0);
  expect(returning.startupShell.removed).toBe(false);
  expect(returning.compact.removed).toBe(true);
  expect(returning.wide.removed).toBe(true);

  const search = runLandingBoot({ script, pathname: '/search', width: 390 });
  expect(search.inserted).toHaveLength(0);
  expect(search.startupShell.removed).toBe(false);
});

test('a fresh visitor who got the landing shell is not made to wait a second time for the full runtime', async () => {
  const source = await Bun.file(
    join(import.meta.dir, '..', 'index.html')
  ).text();
  const result = transformFreshLandingDocument(opening.render(source), {
    compact: '<div class="themeHost"></div>',
    wide: '<div class="themeHost"></div>',
  });
  const script = result.tags.find((tag) => tag.tag === 'script')?.children;
  const run = runLandingBoot({
    script: typeof script === 'string' ? script : '',
    pathname: '/',
    width: 390,
  });
  const mounted = run.inserted[0];
  expect(mounted?.attrs['data-fresh-landing-shell']).toBe('compact');

  const visit = { pathname: '/', hasLocalDatabase: false };
  const landed = {
    querySelector: (selector: string) =>
      selector === '[data-fresh-landing-shell]' ? mounted : null,
  };
  const unlanded = { querySelector: () => null };
  expect(startsOnColdShell({ ...visit, document: landed })).toBe(false);
  expect(startsOnColdShell({ ...visit, document: unlanded })).toBe(true);
});
