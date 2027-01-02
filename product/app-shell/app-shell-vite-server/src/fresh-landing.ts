// @io-wall-ok filesystem process
import { execFile } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { removeTree } from '@platform/fs-server/remove-tree';
import { compileOpening } from '@platform/ui-shared/document-build';
import {
  type PrintedPageStyles,
  printedPageStyles,
  takeFontFaces,
} from '@platform/vite-exports-server/printed-page-styles';
import type { HtmlTagDescriptor, Plugin, Rollup } from 'vite';

const run = promisify(execFile);

const FRESH_LANDING_STYLE =
  'html[data-app-shell] [data-fresh-landing-shell]{display:flex;flex-direction:column;height:100%;padding-left:env(safe-area-inset-left,0px);padding-right:env(safe-area-inset-right,0px)}' +
  'html[data-app-shell] [data-fresh-landing-shell]>.themeHost{background:transparent}' +
  '[data-fresh-landing-shell]~#root{visibility:hidden;position:fixed;inset:0;pointer-events:none}';

export const RETURNING_STAGE = 'returning';

const MODULE_PRELOAD_PATTERN = /\s*<link\s+rel="modulepreload"[^>]*>\n?/g;
const APP_START_PATTERN = /<script\b[^>]*\btype="module"[^>]*>\s*<\/script>/;
const STYLE_PRELOAD_PATTERN = /\s*<link\s+rel="preload"\s+as="style"[^>]*>\n?/g;
const LATE_FONTS = 'data-late-fonts';
const DOCUMENT_FONTS = 'data-document-fonts';
const AROUND_PRINTED_PAGE = [
  'html',
  'body',
  'div',
  'aside',
  '#root',
  '[lang]',
  '[data-app-shell]',
  ...compileOpening('site').themeSelectors,
  '[data-fresh-landing-shell]',
  '[data-fresh-landing-shell=compact]',
  '[data-fresh-landing-shell=wide]',
  '[data-feedback-root]',
  '[data-component=BugReportHost]',
];
const RETURNING_STAGE_PATTERN = new RegExp(
  `<meta name="staged:${RETURNING_STAGE}" content="([^"]*)"`
);

function scriptPreloadingAppUnlessFreshLanding(
  hrefs: readonly string[]
): string {
  for (const href of hrefs) {
    if (!/^\/[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*$/.test(href))
      throw new Error('Invalid app preload');
  }
  return [
    '(function(){',
    'var k="lastLocalAccountId",fresh=location.pathname==="/";',
    'if(fresh){try{fresh=!localStorage.getItem(k)&&!sessionStorage.getItem(k);}catch(_){}}',
    'if(fresh)return;',
    `${JSON.stringify(hrefs)}.forEach(function(h){`,
    'var l=document.createElement("link");',
    'if(h.slice(-4)===".css"){l.rel="preload";l.as="style";}else l.rel="modulepreload";',
    'l.crossOrigin="";l.href=h;document.head.appendChild(l);',
    '});',
    '})();',
  ].join('');
}

const LANDING_FONT_WAIT_MS = 1_000;

const FRESH_LANDING_BOOT_SCRIPT = [
  '(function(){',
  'var k="lastLocalAccountId",ok=location.pathname==="/";',
  'if(ok){try{ok=!localStorage.getItem(k)&&!sessionStorage.getItem(k);}catch(_){}}',
  'var tc=document.getElementById("fresh-landing-compact"),tw=document.getElementById("fresh-landing-wide"),ts=document.getElementById("fresh-landing-styles");',
  'if(ok&&tc&&tw){',
  'var w=window.matchMedia("(min-width: 1024px)").matches,t=w?tw:tc,s=document.createElement("div");',
  's.setAttribute("data-fresh-landing-shell",w?"wide":"compact");',
  's.appendChild(t.content.cloneNode(true));',
  's.setAttribute("style","visibility:hidden");',
  'if(ts)document.head.appendChild(ts.content.cloneNode(true));',
  'var r=document.getElementById("root"),sh=document.querySelector("[data-startup-shell]");',
  'if(r&&r.parentNode)r.parentNode.insertBefore(s,r);',
  'if(sh)sh.remove();',
  'var hidden=true,loading=[],show=function(ready){',
  'if(!hidden)return;hidden=false;replaced.disconnect();',
  `if(ready!==true)document.documentElement.setAttribute("${LATE_FONTS}","");`,
  's.removeAttribute("style");',
  '};',
  'var replaced=new MutationObserver(function(){if(!s.isConnected)show();});',
  'if(s.parentNode)replaced.observe(s.parentNode,{childList:true});',
  `setTimeout(show,${LANDING_FONT_WAIT_MS});`,
  `try{var fs=document.querySelector("style[${DOCUMENT_FONTS}]");`,
  `if(fs){var first=+fs.getAttribute("${DOCUMENT_FONTS}");`,
  '[].forEach.call(fs.sheet.cssRules,function(rule,i){',
  'var of=function(name){return rule.style.getPropertyValue(name);},',
  'f=new FontFace(of("font-family").replace(/["\']/g,""),of("src"),{',
  'style:of("font-style")||"normal",weight:of("font-weight")||"normal",',
  'unicodeRange:of("unicode-range")||"U+0-10FFFF",',
  'display:i<first?"block":of("font-display")||"optional"});',
  'document.fonts.add(f);if(i<first)loading.push(f.load());',
  '});fs.remove();}',
  'Promise.all(loading).then(function(){show(true);},show);}catch(_){show();}',
  'var q=window.__freshLandingClicks=[];',
  's.addEventListener("click",function(e){',
  'var n=e.target&&e.target.closest?e.target.closest("button,a,[role=\\"button\\"],[role=\\"tab\\"],[role=\\"menuitem\\"]"):null;',
  'if(n)q.push({t:n.getAttribute("data-testid"),r:n.getAttribute("role"),l:(n.textContent||"").trim()});',
  '},true);',
  '}',
  'if(tc)tc.remove();',
  'if(tw)tw.remove();',
  'if(ts)ts.remove();',
  '})();',
].join('');

const BODY_FONT_PRELOAD_PATTERN = /inter-latin-wght-normal.*\.woff2$/;

function collectConstExports(code: string): Map<string, string> {
  const locals = new Map<string, string>();
  for (const match of code.matchAll(
    /export\s+const\s+([A-Za-z_$][\w$]*)\s*=\s*"([^"]+)";/g
  )) {
    const [, key, value] = match;
    if (key !== undefined && value !== undefined) locals.set(key, value);
  }
  return locals;
}

function collectDefaultEntries(
  defaultBlock: string,
  locals: ReadonlyMap<string, string>,
  target: Record<string, string>
): void {
  const pattern =
    /(?:"([^"]+)"|([A-Za-z_$][\w$]*))\s*:\s*(?:"([^"]+)"|([A-Za-z_$][\w$]*))/g;
  for (const match of defaultBlock.matchAll(pattern)) {
    const key = match[1] ?? match[2];
    const value =
      match[3] ?? (match[4] !== undefined ? locals.get(match[4]) : undefined);
    if (key !== undefined && value !== undefined) target[key] = value;
  }
}

export function parseViteCssModuleExports(
  code: string
): Record<string, string> {
  const locals = collectConstExports(code);
  const result: Record<string, string> = {};
  const defaultBlock = /export\s+default\s*\{([\s\S]*?)\};/.exec(code)?.[1];
  if (defaultBlock !== undefined) {
    collectDefaultEntries(defaultBlock, locals, result);
  }
  for (const [key, value] of locals) {
    if (!(key in result)) result[key] = value;
  }
  return result;
}

export function rewriteSwapFontDisplay(css: string): string {
  return css.replace(/font-display\s*:\s*swap\b/g, 'font-display:optional');
}

const FONT_PRELOAD_PATTERN = /\s*<link\s+rel="preload"\s+as="font"[^>]*>\n?/g;

export type FreshLandingMarkup = {
  readonly compact: string;
  readonly wide: string;
};

function withAppPreloadAfterStart(
  html: string,
  modulePreloads: readonly string[]
): string {
  const staged = RETURNING_STAGE_PATTERN.exec(html)?.[1] ?? '';
  const hrefs = [
    ...new Set([...modulePreloads, ...staged.split(/[ ,]/).filter(Boolean)]),
  ];
  if (hrefs.length === 0) return html;
  if (!APP_START_PATTERN.test(html))
    throw new Error('Missing the script that starts the app');
  const preload = scriptPreloadingAppUnlessFreshLanding(hrefs);
  return html.replace(
    APP_START_PATTERN,
    (start) => `${start}\n  <script>${preload}</script>`
  );
}

function freshLandingBodyTags(
  rendered: FreshLandingMarkup,
  styles: PrintedPageStyles
): HtmlTagDescriptor[] {
  return [
    {
      tag: 'template',
      attrs: { id: 'fresh-landing-styles' },
      children: [
        {
          tag: 'style',
          attrs: { 'data-printed-styles': true },
          children: styles.rules,
        },
      ],
      injectTo: 'body',
    },
    {
      tag: 'template',
      attrs: { id: 'fresh-landing-compact' },
      children: rendered.compact,
      injectTo: 'body',
    },
    {
      tag: 'template',
      attrs: { id: 'fresh-landing-wide' },
      children: rendered.wide,
      injectTo: 'body',
    },
    {
      tag: 'script',
      children: FRESH_LANDING_BOOT_SCRIPT,
      injectTo: 'body',
    },
  ];
}

function takeLinks(
  html: string,
  pattern: RegExp
): { readonly html: string; readonly hrefs: readonly string[] } {
  const hrefs: string[] = [];
  const stripped = html.replace(pattern, (tag) => {
    const href = /href="([^"]+)"/.exec(tag)?.[1];
    if (href !== undefined) hrefs.push(href);
    return '\n';
  });
  return { html: stripped, hrefs };
}

function landingStyles(
  rendered: FreshLandingMarkup,
  stylesheets: readonly string[]
): PrintedPageStyles {
  const styles = printedPageStyles({
    stylesheets,
    markup: rendered.compact + rendered.wide,
    around: AROUND_PRINTED_PAGE,
    withoutFonts: `html[${LATE_FONTS}]`,
  });
  if (/<\//.test(JSON.stringify(styles)))
    throw new Error('Landing styles would close their own element');
  return styles;
}

export function transformFreshLandingDocument(
  html: string,
  rendered: FreshLandingMarkup,
  extraFontPreloads: readonly string[] = [],
  readStylesheet: (href: string) => string = () => ''
): {
  readonly html: string;
  readonly tags: HtmlTagDescriptor[];
  readonly fontFaces: readonly string[];
} {
  const styles = takeLinks(html, STYLE_PRELOAD_PATTERN);
  const modules = takeLinks(styles.html, MODULE_PRELOAD_PATTERN);
  const fonts = takeLinks(modules.html, FONT_PRELOAD_PATTERN);
  const printed = landingStyles(rendered, styles.hrefs.map(readStylesheet));
  const fontFaces = [...printed.fonts.faces, ...printed.fonts.others];
  const styleTag: HtmlTagDescriptor = {
    tag: 'style',
    children: FRESH_LANDING_STYLE + printed.fonts.without,
    injectTo: 'head',
  };
  const fontFaceTag: HtmlTagDescriptor = {
    tag: 'style',
    attrs: { [DOCUMENT_FONTS]: String(printed.fonts.faces.length) },
    children: rewriteSwapFontDisplay(fontFaces.join('')),
    injectTo: 'head',
  };
  const fontTags: HtmlTagDescriptor[] = [
    ...new Set([...fonts.hrefs, ...extraFontPreloads]),
  ].map((href) => ({
    tag: 'link',
    attrs: {
      rel: 'preload',
      as: 'font',
      type: 'font/woff2',
      crossorigin: true,
      href,
    },
    injectTo: 'head',
  }));
  return {
    html: withAppPreloadAfterStart(fonts.html, [
      ...styles.hrefs,
      ...modules.hrefs,
    ]).replace(/<meta charset="utf-8"\s*\/?>/i, ''),
    tags: [
      { tag: 'meta', attrs: { charset: 'UTF-8' }, injectTo: 'head-prepend' },
      styleTag,
      fontFaceTag,
      ...fontTags,
      ...freshLandingBodyTags(rendered, printed),
    ],
    fontFaces,
  };
}

type PrerenderedSite = FreshLandingMarkup & {
  readonly documents: Record<string, string>;
};

function parseLandingMarkup(raw: string): PrerenderedSite {
  const parsed: unknown = JSON.parse(raw);
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    !('compact' in parsed) ||
    !('wide' in parsed) ||
    typeof parsed.compact !== 'string' ||
    typeof parsed.wide !== 'string'
  ) {
    throw new Error('fresh-landing prerender returned invalid payload');
  }
  return {
    compact: parsed.compact,
    wide: parsed.wide,
    documents: parseDocuments(parsed),
  };
}

function parseDocuments(parsed: object): Record<string, string> {
  if (
    !('documents' in parsed) ||
    !parsed.documents ||
    typeof parsed.documents !== 'object'
  )
    throw new Error('Missing public documents');
  const documents: Record<string, string> = {};
  for (const [file, html] of Object.entries(parsed.documents)) {
    if (
      !/^[a-z-]+\.html$/.test(file) ||
      file === 'index.html' ||
      typeof html !== 'string'
    )
      throw new Error('Invalid public document');
    documents[file] = html;
  }
  return documents;
}

async function renderFreshLandingMarkup(args: {
  readonly repoRoot: string;
  readonly preload: string;
  readonly entry: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly cssModules: Readonly<
    Record<string, Readonly<Record<string, string>>>
  >;
}): Promise<PrerenderedSite> {
  const dir = mkdtempSync(join(tmpdir(), 'fresh-landing-css-'));
  const mapPath = join(dir, 'css-modules.json');
  try {
    writeFileSync(mapPath, JSON.stringify(args.cssModules));
    const { stdout } = await run(
      'bun',
      [
        '--tsconfig-override',
        resolve(args.repoRoot, 'tsconfig.json'),
        '--conditions=browser',
        '--conditions=development',
        '--preload',
        args.preload,
        '--preload',
        '@platform/bun-test-solid-client/register',
        args.entry,
      ],
      {
        cwd: args.repoRoot,
        encoding: 'utf8',
        maxBuffer: 16 * 1024 * 1024,
        env: { ...args.env, FRESH_LANDING_CSS_MODULES: mapPath },
      }
    );
    return parseLandingMarkup(stdout);
  } catch (error) {
    throw new Error('fresh-landing prerender failed', { cause: error });
  } finally {
    removeTree(dir, { whenLocked: 'leave' });
  }
}

type BuiltFile =
  | { readonly type: 'chunk' }
  | {
      readonly type: 'asset';
      readonly fileName: string;
      source: string | Uint8Array;
    };

function moveFontFacesToDocument(
  files: readonly BuiltFile[],
  fontFaces: readonly string[]
): void {
  const faces = new Set(fontFaces);
  const moved = new Set<string>();
  for (const file of files) {
    if (file.type !== 'asset' || !file.fileName.endsWith('.css')) continue;
    const { css, taken } = takeFontFaces(String(file.source), faces);
    if (taken.length > 0) file.source = css;
    for (const face of taken) moved.add(face);
  }
  if (moved.size < faces.size)
    throw new Error('The document repeats a font face of its stylesheets');
}

export function transformBuiltDocument(
  html: string,
  args: {
    readonly rendered: FreshLandingMarkup;
    readonly bundle: Readonly<Record<string, BuiltFile>>;
    readonly base: string;
  }
) {
  const files = Object.values(args.bundle);
  const extraFonts = files.flatMap((item) =>
    item.type === 'asset' && BODY_FONT_PRELOAD_PATTERN.test(item.fileName)
      ? [`${args.base}${item.fileName}`]
      : []
  );
  const { fontFaces, ...page } = transformFreshLandingDocument(
    html,
    args.rendered,
    extraFonts,
    (href) => {
      const file = args.bundle[href.slice(args.base.length)];
      if (file?.type !== 'asset') throw new Error(`Missing stylesheet ${href}`);
      return String(file.source);
    }
  );
  moveFontFacesToDocument(files, fontFaces);
  return page;
}

function swapBundledFonts(bundle: Rollup.OutputBundle): void {
  for (const item of Object.values(bundle)) {
    if (
      item.type === 'asset' &&
      item.fileName.endsWith('.css') &&
      typeof item.source === 'string' &&
      item.source.includes('@font-face')
    ) {
      item.source = rewriteSwapFontDisplay(item.source);
    }
  }
}

export function freshLandingHtml(options: {
  readonly repoRoot: string;
  readonly preload: string;
  readonly entry: string;
  readonly env: Readonly<Record<string, string | undefined>>;
}): Plugin {
  const cssModules: Record<string, Record<string, string>> = {};
  let base = '/';
  let rendering: Promise<PrerenderedSite> | undefined;
  const rendered = (): Promise<PrerenderedSite> => {
    if (rendering === undefined) throw new Error('Missing opening page');
    return rendering;
  };
  return {
    name: 'fresh-landing-html',
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      base = config.base;
    },
    transform(code, id) {
      const cleanId = id.split('?', 1)[0] ?? id;
      if (!cleanId.endsWith('.module.css')) return null;
      const parsed = parseViteCssModuleExports(code);
      if (Object.keys(parsed).length > 0) {
        cssModules[cleanId] = parsed;
      }
      return null;
    },
    renderStart() {
      rendering = renderFreshLandingMarkup({ ...options, cssModules });
      rendering.catch(() => undefined);
    },
    generateBundle: {
      order: 'pre',
      async handler(_options, bundle) {
        const { documents } = await rendered();
        for (const [fileName, source] of Object.entries(documents))
          this.emitFile({ type: 'asset', fileName, source });
        swapBundledFonts(bundle);
      },
    },
    transformIndexHtml: {
      order: 'post',
      handler: async (html, ctx) =>
        transformBuiltDocument(html, {
          rendered: await rendered(),
          bundle: ctx.bundle ?? {},
          base,
        }),
    },
  };
}
