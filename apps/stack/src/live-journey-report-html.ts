import type {
  CategorySummary,
  LiveJourneyReportManifest,
  ReportEntry,
} from './live-journey-report';

type HtmlChild = HtmlNode | string;
type HtmlNode = {
  readonly tag: string;
  readonly attrs?: Readonly<Record<string, string | boolean>>;
  readonly children?: readonly HtmlChild[];
  readonly void?: boolean;
  readonly rawText?: string;
};

const REPORT_CSS = [
  ':root { color-scheme: dark; --bg:#0d1117; --panel:#161b22; --border:#30363d; --text:#e6edf3; --muted:#8b949e; --pass:#2ea043; --fail:#f85149; --accent:#58a6ff; }',
  '* { box-sizing: border-box; }',
  'body { margin:0; font-family: system-ui, -apple-system, sans-serif; background:var(--bg); color:var(--text); line-height:1.5; }',
  'main { max-width:1320px; margin:0 auto; padding:24px; }',
  'header { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:16px; border-bottom:1px solid var(--border); padding-bottom:16px; margin-bottom:24px; }',
  'h1 { margin:0; font-size:1.5rem; }',
  '.meta-line { color:var(--muted); font-size:0.9rem; margin:6px 0 0; }',
  '.scorecard { display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:12px; margin-bottom:28px; }',
  '.score { background:var(--panel); border:1px solid var(--border); border-radius:10px; padding:14px; }',
  '.score.fail { border-color:var(--fail); }',
  '.score.pass { border-color:var(--pass); }',
  '.score h2 { margin:0 0 6px; font-size:1rem; }',
  '.score p { margin:0; color:var(--muted); font-size:0.85rem; }',
  '.section { margin-bottom:32px; }',
  '.section > h2 { font-size:1.2rem; margin:0 0 12px; border-bottom:1px solid var(--border); padding-bottom:6px; }',
  '.grid { display:grid; grid-template-columns:repeat(auto-fill, minmax(360px, 1fr)); gap:16px; }',
  '.card { background:var(--panel); border:1px solid var(--border); border-radius:10px; padding:14px; display:flex; flex-direction:column; gap:8px; }',
  '.card.fail { border-color:var(--fail); }',
  '.card-head { display:flex; align-items:flex-start; gap:8px; }',
  '.card-head h3 { margin:0; font-size:0.95rem; font-weight:600; }',
  '.badge { font-size:0.72rem; font-weight:700; padding:2px 8px; border-radius:999px; flex:none; }',
  '.badge.pass { background:rgba(46,160,67,0.2); color:#3fb950; }',
  '.badge.fail { background:rgba(248,81,73,0.2); color:#ff7b72; }',
  '.uri { margin:0; color:var(--muted); font-family:ui-monospace, monospace; font-size:0.78rem; word-break:break-all; }',
  'video { width:100%; border-radius:6px; background:#000; border:1px solid var(--border); max-height:300px; }',
  '.meta { display:flex; justify-content:space-between; color:var(--muted); font-size:0.8rem; }',
  '.no-video { color:var(--muted); font-size:0.82rem; padding:10px; background:rgba(255,255,255,0.03); border-radius:6px; }',
  '.error { margin:0; padding:10px; background:#1c1214; border:1px solid var(--fail); border-radius:6px; color:#ffb4ae; font-size:0.76rem; overflow:auto; max-height:180px; }',
  'a { color:var(--accent); text-decoration:none; }',
  'a:hover { text-decoration:underline; }',
].join('\n');

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function serializeAttrs(
  attrs: Readonly<Record<string, string | boolean>> | undefined
): string {
  if (!attrs) return '';
  const parts: string[] = [];
  for (const [key, value] of Object.entries(attrs)) {
    if (value === false) continue;
    parts.push(value === true ? ` ${key}` : ` ${key}="${escapeHtml(value)}"`);
  }
  return parts.join('');
}

const MAX_HTML_SERIALIZE_STEPS = 100_000;

type StackFrame =
  | { readonly kind: 'node'; readonly value: HtmlChild }
  | { readonly kind: 'close'; readonly tag: string };

function pushElementChildren(
  stack: StackFrame[],
  node: HtmlNode,
  parts: string[]
): void {
  parts.push(`<${node.tag}${serializeAttrs(node.attrs)}>`);
  if (node.void) return;
  if (node.rawText !== undefined) {
    parts.push(node.rawText, `</${node.tag}>`);
    return;
  }
  stack.push({ kind: 'close', tag: node.tag });
  const children = node.children ?? [];
  for (let i = children.length - 1; i >= 0; i -= 1) {
    const child = children[i];
    if (child !== undefined) stack.push({ kind: 'node', value: child });
  }
}

function serializeNode(root: HtmlChild): string {
  const parts: string[] = [];
  const stack: StackFrame[] = [{ kind: 'node', value: root }];
  for (
    let step = 0;
    step < MAX_HTML_SERIALIZE_STEPS && stack.length > 0;
    step += 1
  ) {
    const frame = stack.pop();
    if (frame === undefined) break;
    if (frame.kind === 'close') {
      parts.push(`</${frame.tag}>`);
    } else if (typeof frame.value === 'string') {
      parts.push(escapeHtml(frame.value));
    } else {
      pushElementChildren(stack, frame.value, parts);
    }
  }
  return parts.join('');
}

function formatDuration(durationMs: number): string {
  return `${Math.max(0.1, durationMs / 1000).toFixed(1)}s`;
}

function statusBadgeText(status: 'pass' | 'fail' | 'missing'): string {
  if (status === 'pass') return '✅ PASS';
  if (status === 'fail') return '❌ FAIL';
  return '⚪ NOT RUN';
}

function videoNodes(entry: ReportEntry): readonly HtmlNode[] {
  if (!entry.video) {
    return [
      {
        tag: 'div',
        attrs: { class: 'no-video' },
        children: ['Browser-free probe (no video)'],
      },
    ];
  }
  const links: HtmlChild[] = [
    {
      tag: 'a',
      attrs: { href: `./${entry.video.mp4File}` },
      children: ['MP4'],
    },
  ];
  if (entry.video.gifFile) {
    links.push(' · ', {
      tag: 'a',
      attrs: { href: `./${entry.video.gifFile}` },
      children: ['GIF'],
    });
  }
  return [
    {
      tag: 'video',
      attrs: {
        controls: true,
        muted: true,
        loop: true,
        playsinline: true,
        preload: 'metadata',
        src: `./${entry.video.mp4File}`,
      },
    },
    {
      tag: 'div',
      attrs: { class: 'meta' },
      children: [
        {
          tag: 'span',
          children: [
            `${formatDuration(entry.video.durationMs)} · ${String(entry.video.frameCount)} frames`,
          ],
        },
        { tag: 'span', children: links },
      ],
    },
  ];
}

function cardNode(entry: ReportEntry): HtmlNode {
  const statusClass = entry.status === 'pass' ? 'pass' : 'fail';
  const children: HtmlChild[] = [
    {
      tag: 'div',
      attrs: { class: 'card-head' },
      children: [
        {
          tag: 'span',
          attrs: { class: `badge ${statusClass}` },
          children: [entry.status === 'pass' ? 'PASS' : 'FAIL'],
        },
        { tag: 'h3', children: [entry.scenarioName] },
      ],
    },
    { tag: 'p', attrs: { class: 'uri' }, children: [entry.featureUri] },
    ...videoNodes(entry),
  ];
  if (entry.status === 'fail' && entry.detail) {
    children.push({
      tag: 'pre',
      attrs: { class: 'error' },
      children: [entry.detail.slice(0, 1200)],
    });
  }
  return { tag: 'article', attrs: { class: `card ${statusClass}` }, children };
}

function categoryScoreNode(cat: CategorySummary): HtmlNode {
  return {
    tag: 'div',
    attrs: { class: `score ${cat.status}` },
    children: [
      { tag: 'h2', children: [cat.label] },
      {
        tag: 'p',
        children: [
          { tag: 'strong', children: [statusBadgeText(cat.status)] },
          ` · ${String(cat.passed)} passed · ${String(cat.failed)} failed · ${String(cat.videos)} videos`,
        ],
      },
      { tag: 'p', children: [cat.description] },
    ],
  };
}

function categorySectionNode(
  cat: CategorySummary,
  entries: readonly ReportEntry[]
): HtmlNode | null {
  const items = entries.filter((entry) => entry.category === cat.id);
  if (items.length === 0) return null;
  const ordered = [
    ...items.filter((item) => item.status === 'fail'),
    ...items.filter(
      (item) => item.status === 'pass' && item.video !== undefined
    ),
    ...items.filter(
      (item) => item.status === 'pass' && item.video === undefined
    ),
  ];
  return {
    tag: 'section',
    attrs: { class: 'section' },
    children: [
      {
        tag: 'h2',
        children: [
          `${cat.label} (${String(cat.passed)}/${String(items.length)})`,
        ],
      },
      { tag: 'div', attrs: { class: 'grid' }, children: ordered.map(cardNode) },
    ],
  };
}

function headerNode(manifest: LiveJourneyReportManifest): HtmlNode {
  const overall = manifest.status === 'pass' ? 'PASS' : 'FAIL';
  const metaChildren: HtmlChild[] = [
    'Environment: ',
    { tag: 'code', children: [manifest.environment] },
    ' · Commit: ',
    { tag: 'code', children: [manifest.sha.slice(0, 12)] },
    ` · ${String(manifest.totals.passed)}/${String(manifest.totals.total)} passed · ${String(manifest.totals.videos)} videos · ${manifest.generatedAt}`,
  ];
  if (manifest.workflowRunUrl) {
    metaChildren.push(' · ', {
      tag: 'a',
      attrs: { href: manifest.workflowRunUrl },
      children: ['GitHub Actions Run'],
    });
  }
  return {
    tag: 'header',
    children: [
      {
        tag: 'div',
        children: [
          { tag: 'h1', children: ['Production Critical Flows Report'] },
          { tag: 'p', attrs: { class: 'meta-line' }, children: metaChildren },
        ],
      },
      {
        tag: 'span',
        attrs: { class: `badge ${manifest.status}` },
        children: [overall],
      },
    ],
  };
}

export function renderLiveJourneyReportHtml(
  manifest: LiveJourneyReportManifest
): string {
  const overall = manifest.status === 'pass' ? 'PASS' : 'FAIL';
  const sections = manifest.categories
    .map((cat) => categorySectionNode(cat, manifest.entries))
    .filter((section): section is HtmlNode => section !== null);
  const root: HtmlNode = {
    tag: 'html',
    attrs: { lang: 'en' },
    children: [
      {
        tag: 'head',
        children: [
          { tag: 'meta', attrs: { charset: 'utf-8' }, void: true },
          {
            tag: 'meta',
            attrs: {
              name: 'viewport',
              content: 'width=device-width, initial-scale=1',
            },
            void: true,
          },
          {
            tag: 'meta',
            attrs: { name: 'robots', content: 'noindex, nofollow' },
            void: true,
          },
          {
            tag: 'title',
            children: [`Production Critical Flows Report — ${overall}`],
          },
          { tag: 'style', rawText: REPORT_CSS },
        ],
      },
      {
        tag: 'body',
        children: [
          {
            tag: 'main',
            children: [
              headerNode(manifest),
              {
                tag: 'section',
                attrs: { class: 'scorecard' },
                children: manifest.categories.map(categoryScoreNode),
              },
              ...sections,
            ],
          },
        ],
      },
    ],
  };
  const doctype = 'html';
  return `<!doctype ${doctype}>\n${serializeNode(root)}\n`;
}
