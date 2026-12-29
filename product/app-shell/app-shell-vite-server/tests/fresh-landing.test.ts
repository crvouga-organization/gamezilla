import { expect, test } from 'bun:test';
import { runInNewContext } from 'node:vm';
import {
  parseViteCssModuleExports,
  rewriteSwapFontDisplay,
  transformFreshLandingDocument,
} from '../src/fresh-landing';

const SAMPLE_HTML = `<!doctype html>
<html lang="en" data-app-shell>
<head>
  <meta charset="UTF-8" />
  <style>.startup-shell{position:fixed}</style>
  <script type="module" crossorigin src="/assets/index-abc.js"></script>
  <link rel="modulepreload" crossorigin href="/assets/opening-vendor-xyz.js">
  <link rel="preload" as="style" crossorigin href="/assets/opening-pkgs-123.css">
  <meta name="opening-stages" content="/assets/opening-vendor-xyz.js">
</head>
<body>
  <div class="startup-shell" role="status" aria-label="Opening App" data-startup-shell></div>
  <div id="root"></div>
</body>
</html>`;

test('parseViteCssModuleExports collects both identifier and quoted CSS module exports', () => {
  const code = `export const topBar = "_-tTUAZG4h";
export const bar = "_GUn3G3uq5";
export default {
  topBar: topBar,
  bar: bar,
  "ui-dialog-enter": "_UbMw3tZFW"
};`;
  expect(parseViteCssModuleExports(code)).toEqual({
    topBar: '_-tTUAZG4h',
    bar: '_GUn3G3uq5',
    'ui-dialog-enter': '_UbMw3tZFW',
  });
});

test('transformFreshLandingDocument promotes opening CSS, lifts font preloads into head, drops modulepreloads, and emits compact/wide templates', () => {
  const out = transformFreshLandingDocument(
    SAMPLE_HTML.replace(
      '</body>',
      '  <link rel="preload" as="font" type="font/woff2" crossorigin href="/assets/fredoka-latin-wght-normal-1.woff2">\n</body>'
    ),
    {
      compact:
        '<div class="themeHost" data-mode="compact"><button data-testid="space-start">New space</button></div>',
      wide: '<div class="themeHost" data-mode="wide"><button data-testid="space-start">New space</button></div>',
    },
    ['/assets/nunito-sans-latin-wght-normal-2.woff2']
  );
  expect(out.html).toContain(
    '<link rel="stylesheet" crossorigin href="/assets/opening-pkgs-123.css">'
  );
  expect(out.html).not.toContain('rel="modulepreload"');
  expect(out.html).toContain('data-startup-shell');
  expect(out.html).not.toContain('charset=');
  const early = out.tags.filter((tag) => tag.injectTo === 'head-prepend');
  expect(early.map((tag) => tag.tag)).toEqual(['meta', 'script']);
  expect(early[0]?.attrs?.['charset']).toBe('UTF-8');
  const styleTag = out.tags.find(
    (tag) => tag.tag === 'style' && tag.injectTo === 'head'
  );
  expect(styleTag?.children).toContain('[data-fresh-landing-shell]~#root');

  const headFonts = out.tags
    .filter((tag) => tag.tag === 'link' && tag.injectTo === 'head')
    .map((tag) => tag.attrs?.['href']);
  expect(headFonts).toEqual([
    '/assets/fredoka-latin-wght-normal-1.woff2',
    '/assets/nunito-sans-latin-wght-normal-2.woff2',
  ]);
  const templateIds = out.tags
    .filter((tag) => tag.tag === 'template')
    .map((tag) => tag.attrs?.['id']);
  expect(templateIds).toEqual(['fresh-landing-compact', 'fresh-landing-wide']);
  expect(out.tags.some((tag) => tag.tag === 'script')).toBe(true);
});

test('rewriteSwapFontDisplay enforces font-display:optional so webfonts never shift painted text', () => {
  expect(
    rewriteSwapFontDisplay(
      '@font-face{font-family:Nunito Sans Variable;font-display:swap;src:url(a.woff2)}'
    )
  ).toBe(
    '@font-face{font-family:Nunito Sans Variable;font-display:optional;src:url(a.woff2)}'
  );
});

function firstVisitWidth(wideViewport: boolean): string | undefined {
  const script = transformFreshLandingDocument(SAMPLE_HTML, {
    compact: '<div></div>',
    wide: '<div></div>',
  }).tags.find((tag) => tag.tag === 'script')?.children;
  let chosen: string | undefined;
  const template = { content: { cloneNode: () => null }, remove: () => null };
  const storage = { getItem: () => null };
  runInNewContext(String(script), {
    location: { pathname: '/' },
    localStorage: storage,
    sessionStorage: storage,
    window: {
      get innerWidth(): number {
        throw new Error('reading innerWidth forces a layout');
      },
      matchMedia: (query: string) => ({
        matches: wideViewport && query === '(min-width: 1024px)',
      }),
    },
    document: {
      getElementById: (id: string) => (id === 'root' ? null : template),
      querySelector: () => null,
      createElement: () => ({
        setAttribute: (_name: string, value: string) => {
          chosen = value;
        },
        appendChild: () => null,
        addEventListener: () => null,
      }),
    },
  });
  return chosen;
}

// regression: first-visit-forced-a-layout-before-first-paint
test('the first visit picks its screen size without forcing a layout', () => {
  expect(firstVisitWidth(false)).toBe('compact');
  expect(firstVisitWidth(true)).toBe('wide');
});

const BUILT_HTML = SAMPLE_HTML.replace(
  '</head>',
  '  <meta name="staged:returning" content="/assets/full-abc.js,/assets/full-abc.css /assets/opening-vendor-xyz.js">\n</head>'
);

function appPreloadScript(): string {
  const tag = transformFreshLandingDocument(BUILT_HTML, {
    compact: '',
    wide: '',
  }).tags.findLast((candidate) => candidate.tag === 'script');
  expect(tag?.injectTo).toBe('head-prepend');
  return String(tag?.children);
}

function preloadsOnVisit(args: {
  readonly path: string;
  readonly account: string | null;
}): readonly string[] {
  const links: { rel: string; as?: string; href: string }[] = [];
  runInNewContext(appPreloadScript(), {
    location: { pathname: args.path },
    localStorage: { getItem: () => args.account },
    sessionStorage: { getItem: () => null },
    document: {
      createElement: () => ({ rel: '', href: '' }),
      head: {
        appendChild: (link: { rel: string; href: string }) => links.push(link),
      },
    },
  });
  return links.map((link) => `${link.rel} ${link.as ?? '-'} ${link.href}`);
}

const APP_FILES = [
  'modulepreload - /assets/opening-vendor-xyz.js',
  'modulepreload - /assets/full-abc.js',
  'preload style /assets/full-abc.css',
];

// regression: returning-app-found-its-files-one-import-at-a-time
test('a returning device asks for every app file at once', () => {
  expect(preloadsOnVisit({ path: '/', account: 'account-1' })).toEqual(
    APP_FILES
  );
});

test('a first visit to a screen without a landing asks for the app files too', () => {
  expect(preloadsOnVisit({ path: '/search', account: null })).toEqual(
    APP_FILES
  );
});

test('a first visit that shows the landing downloads no app files', () => {
  expect(preloadsOnVisit({ path: '/', account: null })).toEqual([]);
});

test('account preloads accept only local asset paths', () => {
  for (const path of [
    'https://example.org/file.js',
    '//example.org/file.js',
    '/assets/<draft>.js',
  ]) {
    const html = BUILT_HTML.replace('/assets/full-abc.js', path);
    expect(() =>
      transformFreshLandingDocument(html, { compact: '', wide: '' })
    ).toThrow('Invalid app preload');
  }
});
