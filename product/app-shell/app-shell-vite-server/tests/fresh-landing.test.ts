import { expect, test } from 'bun:test';
import { runInNewContext } from 'node:vm';
import {
  parseViteCssModuleExports,
  rewriteSwapFontDisplay,
  transformBuiltDocument,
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

test('transformFreshLandingDocument takes opening CSS out of the way of the first paint, lifts font preloads into head, drops modulepreloads, and emits compact/wide templates', () => {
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
  expect(out.html).not.toContain('<link rel="preload" as="style"');
  expect(out.html).not.toContain('<link rel="modulepreload"');
  expect(out.html).toContain('data-startup-shell');
  expect(out.html).not.toContain('charset=');
  const early = out.tags.filter((tag) => tag.injectTo === 'head-prepend');
  expect(early.map((tag) => tag.tag)).toEqual(['meta']);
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
  expect(templateIds).toEqual([
    'fresh-landing-styles',
    'fresh-landing-compact',
    'fresh-landing-wide',
  ]);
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

function observerOf(watch: (changed: (() => void) | undefined) => void) {
  return class {
    constructor(changed: () => void) {
      watch(changed);
    }
    observe(): void {}
    disconnect(): void {
      watch(undefined);
    }
  };
}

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
    setTimeout: () => 0,
    MutationObserver: observerOf(() => undefined),
    window: {
      get innerWidth(): number {
        throw new Error('reading innerWidth forces a layout');
      },
      matchMedia: (query: string) => ({
        matches: wideViewport && query === '(min-width: 1024px)',
      }),
    },
    document: {
      head: { appendChild: () => null },
      fonts: new Set(),
      getElementById: (id: string) => (id === 'root' ? null : template),
      querySelector: () => null,
      createElement: () => ({
        setAttribute: (name: string, value: string) => {
          if (name === 'data-fresh-landing-shell') chosen = value;
        },
        removeAttribute: () => null,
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

const LANDING_CSS = [
  ':root{--display:"Fredoka Variable",sans-serif}',
  '.title{font-family:var(--display)}.board{display:grid}',
].join('');

function landingWith(css: string) {
  return transformFreshLandingDocument(
    SAMPLE_HTML,
    { compact: '<h1 class="title">Spaces</h1>', wide: '' },
    [],
    (href) => {
      expect(href).toBe('/assets/opening-pkgs-123.css');
      return css;
    }
  );
}

function documentFonts(
  tags: ReturnType<typeof transformFreshLandingDocument>['tags']
): string {
  return String(
    tags.find((tag) => tag.attrs?.['data-document-fonts'] !== undefined)
      ?.children
  );
}

// regression: first-paint-waited-for-the-whole-stylesheet
test('the landing carries the rules it needs and none of the rest', () => {
  const out = landingWith(LANDING_CSS);
  const styles = JSON.stringify(
    out.tags.find((tag) => tag.attrs?.['id'] === 'fresh-landing-styles')
  );
  expect(styles).toContain('data-printed-styles');
  expect(styles).toContain('.title{font-family:var(--display)}');
  expect(styles).not.toContain('.board');
  expect(out.html).not.toContain('rel="stylesheet"');
  expect(() => landingWith('.title:after{content:"</style>"}')).toThrow(
    'Landing styles would close their own element'
  );
});

const LANDING_FACE =
  '@font-face{font-family:"Fredoka Variable";font-display:swap;font-weight:300 700;src:url(/f.woff2)}';
const OTHER_FACE =
  '@font-face{font-family:Fredoka Variable;font-display:swap;src:url(/ext.woff2);unicode-range:U+100-2BA}';

const readable = (css: string) =>
  css.replaceAll('{', ' {\n  /* } */ ').replaceAll(';', ';\n  ');

// regression: start-page-stands-still-for-font-answers
test.each([
  ['minified', (css: string) => css],
  ['readable', readable],
])(
  'the document and its %s stylesheets share one face for each font file',
  (_name, written) => {
    const sheet = {
      type: 'asset' as const,
      fileName: 'assets/opening-pkgs-123.css',
      source: written(`${LANDING_FACE}${OTHER_FACE}${LANDING_CSS}`),
    };
    const { tags } = transformBuiltDocument(SAMPLE_HTML, {
      rendered: { compact: '<h1 class="title">Spaces</h1>', wide: '' },
      bundle: { [sheet.fileName]: sheet, 'a.js': { type: 'chunk' } },
      base: '/',
    });
    const filesIn = (css: string) =>
      [...css.matchAll(/src:url\(([^)]*)\)/g)].map(([, file]) => file);
    expect(filesIn(documentFonts(tags))).toEqual(['/f.woff2', '/ext.woff2']);
    expect(documentFonts(tags)).not.toContain('font-display:swap');
    expect(filesIn(sheet.source)).toEqual([]);
    expect(sheet.source).toContain('.board');
  }
);

function pendingFace(asked: () => void) {
  let settle: { loaded: () => void; failed: () => void } | undefined;
  return {
    load: () => {
      asked();
      return new Promise<void>((loaded, failed) => {
        settle = { loaded, failed };
      });
    },
    loaded: () => settle?.loaded(),
    failed: () => settle?.failed(),
  };
}

function landingShell(changes: string[]) {
  return {
    parentNode: {},
    isConnected: true,
    setAttribute: (name: string) => {
      if (name === 'style') changes.push('hide');
    },
    removeAttribute: () => changes.push('show'),
    appendChild: () => null,
    addEventListener: () => null,
  };
}

function fontStyle(css: string, removed: () => void) {
  const cssRules = [...css.matchAll(/@font-face\{([^}]*)\}/g)].map(
    ([, declarations = '']) => {
      const values = new Map(
        declarations
          .split(';')
          .map((each) => [
            each.slice(0, each.indexOf(':')),
            each.slice(each.indexOf(':') + 1),
          ])
      );
      return {
        style: { getPropertyValue: (name: string) => values.get(name) ?? '' },
      };
    }
  );
  return {
    sheet: { cssRules },
    getAttribute: () => '1',
    remove: removed,
  };
}

type Descriptors = Readonly<Record<string, string>>;

function scriptFonts(changes: string[]) {
  const made: { family: string; source: string; as: Descriptors }[] = [];
  const face = pendingFace(() => {
    changes.push(`load ${made.at(-1)?.as['display'] ?? ''}`);
  });
  function ScriptFont(family: string, source: string, as: Descriptors) {
    const font = { family, source, as };
    made.push(font);
    return { ...font, load: face.load };
  }
  return { made, added: new Set<object>(), face, ScriptFont };
}

function landingFonts() {
  const changes: string[] = [];
  const shell = landingShell(changes);
  const out = landingWith(LANDING_FACE + OTHER_FACE + LANDING_CSS);
  const style = { onPage: true };
  const fonts = fontStyle(documentFonts(out.tags), () => {
    style.onPage = false;
  });
  const { made, added, face, ScriptFont } = scriptFonts(changes);
  let deadline: (() => void) | undefined;
  let pageChanged: (() => void) | undefined;
  const storage = { getItem: () => null };
  const template = { content: { cloneNode: () => null }, remove: () => null };
  runInNewContext(
    String(out.tags.find((tag) => tag.tag === 'script')?.children),
    {
      location: { pathname: '/' },
      localStorage: storage,
      sessionStorage: storage,
      setTimeout: (run: () => void) => {
        deadline = run;
      },
      MutationObserver: observerOf((changed) => {
        pageChanged = changed;
      }),
      window: { matchMedia: () => ({ matches: false }) },
      FontFace: ScriptFont,
      document: {
        head: { appendChild: () => null },
        fonts: added,
        documentElement: {
          setAttribute: (name: string) => changes.push(name),
        },
        getElementById: (id: string) => (id === 'root' ? null : template),
        querySelector: (selector: string) =>
          selector === 'style[data-document-fonts]' ? fonts : null,
        createElement: () => shell,
      },
    }
  );
  return {
    changes,
    made,
    added,
    style,
    loaded: face.loaded,
    failed: face.failed,
    timeOut: () => deadline?.(),
    somethingElseChanged: () => pageChanged?.(),
    replaced: () => {
      shell.isConnected = false;
      pageChanged?.();
    },
  };
}

// regression: start-page-words-jump-between-two-fonts
test('the landing makes its fonts itself, so no arriving stylesheet can reset them', () => {
  const landing = landingFonts();
  expect(landing.made).toEqual([
    {
      family: 'Fredoka Variable',
      source: 'url(/f.woff2)',
      as: {
        style: 'normal',
        weight: '300 700',
        unicodeRange: 'U+0-10FFFF',
        display: 'block',
      },
    },
    {
      family: 'Fredoka Variable',
      source: 'url(/ext.woff2)',
      as: {
        style: 'normal',
        weight: 'normal',
        unicodeRange: 'U+100-2BA',
        display: 'optional',
      },
    },
  ]);
  expect(landing.added.size).toBe(2);
  expect(landing.changes).toEqual(['hide', 'load block']);
  expect(landing.style.onPage).toBe(false);
});

async function drain(): Promise<void> {
  for (let step = 0; step < 6; step++) await Promise.resolve();
}

// regression: first-paint-waited-for-the-whole-stylesheet
test('the landing waits for its fonts, then shows with them for good', async () => {
  const landing = landingFonts();
  landing.somethingElseChanged();
  expect(landing.changes).toEqual(['hide', 'load block']);
  landing.loaded();
  await drain();
  landing.timeOut();
  landing.replaced();
  expect(landing.changes).toEqual(['hide', 'load block', 'show']);
});

test.each(['timeOut', 'failed', 'replaced'] as const)(
  'a visit whose fonts are late goes without them for good: %s',
  async (outcome) => {
    const landing = landingFonts();
    landing[outcome]();
    await drain();
    landing.loaded();
    await drain();
    expect(landing.changes).toEqual([
      'hide',
      'load block',
      'data-late-fonts',
      'show',
    ]);
    expect(
      landingWith(LANDING_FACE + LANDING_CSS).tags.find(
        (tag) => tag.tag === 'style'
      )?.children
    ).toContain('html[data-late-fonts]{--display:sans-serif}');
  }
);

const BUILT_HTML = SAMPLE_HTML.replace(
  '</head>',
  '  <meta name="staged:returning" content="/assets/full-abc.js,/assets/full-abc.css /assets/opening-vendor-xyz.js">\n</head>'
);

function appPreloadScript(): string {
  const { html } = transformFreshLandingDocument(BUILT_HTML, {
    compact: '',
    wide: '',
  });
  const [, script] =
    /<script type="module"[^>]*><\/script>\s*<script>([^<]*)<\/script>/.exec(
      html
    ) ?? [];
  if (script === undefined) throw new Error('No script asks for the app files');
  return script;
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
  'preload style /assets/opening-pkgs-123.css',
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

test('a page that never starts the app cannot ask for its files', () => {
  expect(() =>
    transformFreshLandingDocument(
      BUILT_HTML.replace(/<script type="module"[^>]*><\/script>/, ''),
      { compact: '', wide: '' }
    )
  ).toThrow('Missing the script that starts the app');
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
