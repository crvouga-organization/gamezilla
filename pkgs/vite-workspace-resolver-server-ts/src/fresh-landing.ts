// @io-wall-ok filesystem process
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';
import type { HtmlTagDescriptor, Plugin } from 'vite';

const FRESH_LANDING_STYLE =
  'html[data-app-shell] [data-fresh-landing-shell]{display:flex;flex-direction:column;height:100%;padding-left:env(safe-area-inset-left,0px);padding-right:env(safe-area-inset-right,0px)}' +
  'html[data-app-shell] [data-fresh-landing-shell]>.themeHost{background:transparent}' +
  '[data-fresh-landing-shell]~#root{visibility:hidden;position:fixed;inset:0;pointer-events:none}';

export const RETURNING_STAGE = 'returning';

const MODULE_PRELOAD_PATTERN = /\s*<link\s+rel="modulepreload"[^>]*>\n?/g;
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

const FRESH_LANDING_BOOT_SCRIPT = [
  '(function(){',
  'var k="lastLocalAccountId",ok=location.pathname==="/";',
  'if(ok){try{ok=!localStorage.getItem(k)&&!sessionStorage.getItem(k);}catch(_){}}',
  'var tc=document.getElementById("fresh-landing-compact"),tw=document.getElementById("fresh-landing-wide");',
  'if(ok&&tc&&tw){',
  'var w=window.matchMedia("(min-width: 1024px)").matches,t=w?tw:tc,s=document.createElement("div");',
  's.setAttribute("data-fresh-landing-shell",w?"wide":"compact");',
  's.appendChild(t.content.cloneNode(true));',
  'var r=document.getElementById("root"),sh=document.querySelector("[data-startup-shell]");',
  'if(r&&r.parentNode)r.parentNode.insertBefore(s,r);',
  'if(sh)sh.remove();',
  'var q=window.__freshLandingClicks=[];',
  's.addEventListener("click",function(e){',
  'var n=e.target&&e.target.closest?e.target.closest("button,a,[role=\\"button\\"],[role=\\"tab\\"],[role=\\"menuitem\\"]"):null;',
  'if(n)q.push({t:n.getAttribute("data-testid"),r:n.getAttribute("role"),l:(n.textContent||"").trim()});',
  '},true);',
  '}',
  'if(tc)tc.remove();',
  'if(tw)tw.remove();',
  '})();',
].join('');

const BODY_FONT_PRELOAD_PATTERN = /nunito-sans-latin-wght-normal.*\.woff2$/;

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

function extractFontPreloadHrefs(html: string): {
  readonly html: string;
  readonly hrefs: readonly string[];
} {
  const hrefs: string[] = [];
  const stripped = html.replace(
    /\s*<link\s+rel="preload"\s+as="font"[^>]*>\n?/g,
    (tag) => {
      const href = /href="([^"]+)"/.exec(tag)?.[1];
      if (href !== undefined) hrefs.push(href);
      return '\n';
    }
  );
  return { html: stripped, hrefs };
}

export type FreshLandingMarkup = {
  readonly compact: string;
  readonly wide: string;
};

function appPreloadTagsAfterStylesheets(
  html: string,
  modulePreloads: readonly string[]
): HtmlTagDescriptor[] {
  const staged = RETURNING_STAGE_PATTERN.exec(html)?.[1] ?? '';
  const hrefs = [
    ...new Set([...modulePreloads, ...staged.split(/[ ,]/).filter(Boolean)]),
  ];
  if (hrefs.length === 0) return [];
  return [
    {
      tag: 'script',
      children: scriptPreloadingAppUnlessFreshLanding(hrefs),
      injectTo: 'body',
    },
  ];
}

function freshLandingBodyTags(
  rendered: FreshLandingMarkup
): HtmlTagDescriptor[] {
  return [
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

export function transformFreshLandingDocument(
  html: string,
  rendered: FreshLandingMarkup,
  extraFontPreloads: readonly string[] = []
): { readonly html: string; readonly tags: HtmlTagDescriptor[] } {
  const withStylesheets = html.replace(
    /<link\s+rel="preload"\s+as="style"([^>]*)>/g,
    '<link rel="stylesheet"$1>'
  );
  const appPreloads: string[] = [];
  const withoutPreloads = withStylesheets.replace(
    MODULE_PRELOAD_PATTERN,
    (tag) => {
      const href = /href="([^"]+)"/.exec(tag)?.[1];
      if (href !== undefined) appPreloads.push(href);
      return '\n';
    }
  );
  const extracted = extractFontPreloadHrefs(withoutPreloads);
  const fontHrefs = [...new Set([...extracted.hrefs, ...extraFontPreloads])];
  const styleTag: HtmlTagDescriptor = {
    tag: 'style',
    children: FRESH_LANDING_STYLE,
    injectTo: 'head',
  };
  const fontTags: HtmlTagDescriptor[] = fontHrefs.map((href) => ({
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
    html: extracted.html,
    tags: [
      styleTag,
      ...fontTags,
      ...freshLandingBodyTags(rendered),
      ...appPreloadTagsAfterStylesheets(extracted.html, appPreloads),
    ],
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
    const result = await new Promise<{
      readonly status: number | null;
      readonly stdout: string;
      readonly stderr: string;
    }>((resolvePromise, rejectPromise) => {
      const child = spawn(
        'bun',
        [
          '--tsconfig-override',
          resolve(args.repoRoot, 'tsconfig.json'),
          '--conditions=browser',
          '--conditions=development',
          '--preload',
          args.preload,
          '--preload',
          '@pkgs/bun-test-solid-client-ts/register',
          args.entry,
        ],
        {
          cwd: args.repoRoot,
          env: { ...args.env, FRESH_LANDING_CSS_MODULES: mapPath },
          stdio: ['ignore', 'pipe', 'pipe'],
        }
      );
      const stdoutChunks: Buffer[] = [];
      const stderrChunks: Buffer[] = [];
      child.stdout.on('data', (chunk: Buffer) => stdoutChunks.push(chunk));
      child.stderr.on('data', (chunk: Buffer) => stderrChunks.push(chunk));
      child.on('error', rejectPromise);
      child.on('close', (status) => {
        resolvePromise({
          status,
          stdout: Buffer.concat(stdoutChunks).toString('utf8'),
          stderr: Buffer.concat(stderrChunks).toString('utf8'),
        });
      });
    });
    if (result.status !== 0) {
      throw new Error(
        `fresh-landing prerender failed (${String(result.status)}): ${result.stderr}`
      );
    }
    return parseLandingMarkup(result.stdout);
  } finally {
    removeTree(dir, { whenLocked: 'leave' });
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
  let rendered: PrerenderedSite;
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
    async renderStart() {
      rendered = await renderFreshLandingMarkup({ ...options, cssModules });
      for (const [fileName, source] of Object.entries(rendered.documents))
        this.emitFile({ type: 'asset', fileName, source });
    },
    generateBundle(_options, bundle) {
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
    },
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const extraFonts = Object.values(ctx.bundle ?? {})
          .filter(
            (item) =>
              item.type === 'asset' &&
              BODY_FONT_PRELOAD_PATTERN.test(item.fileName)
          )
          .map((item) => `${base}${item.fileName}`);
        return transformFreshLandingDocument(html, rendered, extraFonts);
      },
    },
  };
}
