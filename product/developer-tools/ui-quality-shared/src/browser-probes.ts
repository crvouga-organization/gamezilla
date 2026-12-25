import type { ActFailure } from '@platform/a11y-shared/act-rule';
import type {
  BrokenImageSample,
  BrokenSvgSample,
  DomElementBox,
  KeyValueRowSample,
  SurfaceSeparationSample,
  TextContrastSample,
  TypographySample,
} from './types';

function isNonemptyText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function requireFinding(entry: unknown): asserts entry is object {
  if (
    typeof entry !== 'object' ||
    entry === null ||
    Array.isArray(entry) ||
    !['rule', 'title', 'target', 'wcag'].every((key) =>
      Object.hasOwn(entry, key)
    )
  )
    throw new TypeError('Invalid accessibility finding');
}

function parseActFailure(entry: unknown): ActFailure {
  requireFinding(entry);
  const rule: unknown = Reflect.get(entry, 'rule');
  const title: unknown = Reflect.get(entry, 'title');
  const target: unknown = Reflect.get(entry, 'target');
  const raw: unknown = Reflect.get(entry, 'wcag');
  const wcag: unknown[] = Array.isArray(raw) ? Array.from(raw) : [];
  if (
    !isNonemptyText(rule) ||
    !isNonemptyText(title) ||
    !isNonemptyText(target) ||
    wcag.length === 0 ||
    !wcag.every(isNonemptyText)
  )
    throw new TypeError('Incomplete accessibility finding');
  return { rule, title, wcag, target };
}

export function parseActFailures(raw: unknown): ActFailure[] {
  if (!Array.isArray(raw))
    throw new TypeError('Missing accessibility audit results');
  return Array.from(raw, parseActFailure);
}

export type BrowserStage1DomBundle = {
  readonly domElements: readonly DomElementBox[];
  readonly textSamples: readonly TextContrastSample[];
  readonly surfaceSamples: readonly SurfaceSeparationSample[];
  readonly brokenImages: readonly BrokenImageSample[];
  readonly brokenSvgs: readonly BrokenSvgSample[];
  readonly unloadedFonts: readonly string[];
  readonly visibleTextChunks: readonly {
    readonly target: string;
    readonly text: string;
  }[];
  readonly typographySamples: readonly TypographySample[];
  readonly keyValueRows: readonly KeyValueRowSample[];
};

const PROBE_HELPERS = `
  function describe(el) {
    var named = el.getAttribute('data-testid') || el.getAttribute('data-component') || el.getAttribute('aria-label') || '';
    var text = (el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 28);
    return el.localName + (named ? '[' + named + ']' : '') + (text ? ' "' + text + '"' : '');
  }
  function isSrOnly(el, style) {
    if (style.clipPath === 'inset(50%)') return true;
    var r = el.getBoundingClientRect();
    return (style.overflow === 'hidden' || style.overflow === 'clip') && r.width <= 1 && r.height <= 1;
  }
  function isVisibleEl(el, style) {
    if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return false;
    if (Number(style.opacity) <= 0.01) return false;
    if (el.closest('[aria-hidden="true"], [inert], .sb-errordisplay, .sb-nopreview, .sb-preparing-story, .sb-preparing-docs')) return false;
    if (isSrOnly(el, style)) return false;
    return true;
  }
  function parseRgba(str) {
    var m = /rgba?\\(\\s*(\\d+(?:\\.\\d+)?)\\s*,\\s*(\\d+(?:\\.\\d+)?)\\s*,\\s*(\\d+(?:\\.\\d+)?)(?:\\s*,\\s*(\\d+(?:\\.\\d+)?))?\\s*\\)/.exec(str || '');
    if (!m) return null;
    return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] !== undefined ? Number(m[4]) : 1 };
  }
  function clampBox(r, vw, vh) {
    var x = Math.max(0, Math.round(r.left));
    var y = Math.max(0, Math.round(r.top));
    var width = Math.min(vw, Math.round(r.right)) - x;
    var height = Math.min(vh, Math.round(r.bottom)) - y;
    return width > 0 && height > 0 ? { x: x, y: y, width: width, height: height } : null;
  }
  function countVisualLines(rects) {
    var bands = [];
    for (var i = 0; i < rects.length; i++) {
      var r = rects[i];
      if (r.width < 1 || r.height < 1) continue;
      var cy = r.top + r.height / 2;
      var merged = false;
      for (var j = 0; j < bands.length; j++) {
        if (Math.abs(bands[j] - cy) < Math.max(4, r.height * 0.55)) { merged = true; break; }
      }
      if (!merged) bands.push(cy);
    }
    return bands.length;
  }
  function isUnoccluded(el, box) {
    var cx = box.x + Math.floor(box.width / 2);
    var cy = box.y + Math.floor(box.height / 2);
    var top = document.elementFromPoint(cx, cy);
    if (!top) return false;
    return el.contains(top) || top.contains(el);
  }
  function activeScopeRoot() {
    var modals = Array.prototype.slice.call(document.body.querySelectorAll('[aria-modal="true"], dialog[open]')).filter(function (m) {
      var s = getComputedStyle(m);
      var r = m.getBoundingClientRect();
      return isVisibleEl(m, s) && r.width >= 2 && r.height >= 2;
    });
    return modals.length > 0 ? modals[modals.length - 1] : document.body;
  }
`;

const COLLECT_DOM_AND_SURFACES = `
  var DOM_SEL = '[data-component], button, a[href], h1, h2, h3, h4, input, select, textarea, [role="button"], [role="tab"], [role="menuitem"], [role="dialog"], [role="navigation"], [role="alert"], [role="group"], header, nav, footer, section, img, canvas';
  var domElements = [];
  var seenBoxes = new Set();
  var denseParents = new WeakMap();
  var maxArea = vw * vh * 0.85;
  function isDenseBtn(el) {
    if (el.tagName !== 'BUTTON' || !el.parentElement) return false;
    var cached = denseParents.get(el.parentElement);
    if (cached !== undefined) return cached;
    var isDense = el.parentElement.querySelectorAll(':scope > button').length > 20;
    denseParents.set(el.parentElement, isDense);
    return isDense;
  }
  var domNodes = scopeRoot.querySelectorAll(DOM_SEL);
  for (var di = 0; di < domNodes.length && domElements.length < 120; di++) {
    var el = domNodes[di];
    if (isDenseBtn(el)) continue;
    var st = getComputedStyle(el);
    if (!isVisibleEl(el, st)) continue;
    var b = clampBox(el.getBoundingClientRect(), vw, vh);
    if (!b || b.width < 16 || b.height < 16 || b.width * b.height > maxArea) continue;
    var bkey = b.x + ',' + b.y + ',' + b.width + ',' + b.height;
    if (seenBoxes.has(bkey)) continue;
    seenBoxes.add(bkey);
    var comp = el.getAttribute('data-component') || el.tagName.toLowerCase();
    var lbl = (el.getAttribute('aria-label') || el.getAttribute('data-testid') || (el.textContent || '').trim().replace(/\\s+/g, ' ')).slice(0, 48) || comp;
    domElements.push({ label: lbl, component: comp, role: el.getAttribute('role') || el.tagName.toLowerCase(), x: b.x, y: b.y, width: b.width, height: b.height });
  }
  var surfaceSamples = [];
  var modalEls = document.body.querySelectorAll('[aria-modal="true"], [role="dialog"], [role="alertdialog"], dialog[open]');
  for (var mi = 0; mi < modalEls.length; mi++) {
    var mel = modalEls[mi];
    var mst = getComputedStyle(mel);
    if (!isVisibleEl(mel, mst)) continue;
    var mb = clampBox(mel.getBoundingClientRect(), vw, vh);
    if (!mb || mb.width < 80 || mb.height < 60) continue;
    var hasBorder = parseFloat(mst.borderTopWidth) > 0 || (mst.boxShadow && mst.boxShadow !== 'none');
    surfaceSamples.push({ target: describe(mel), kind: 'modal', rect: mb, hasBorderOrShadow: Boolean(hasBorder) });
  }
`;

const COLLECT_TEXT_AND_MEDIA = `
  var textSamples = [];
  var visibleTextChunks = [];
  var walker = document.createTreeWalker(scopeRoot, NodeFilter.SHOW_TEXT);
  var tnode;
  while ((tnode = walker.nextNode())) {
    var rawText = (tnode.nodeValue || '').replace(/\\s+/g, ' ').trim();
    if (!rawText) continue;
    var parent = tnode.parentElement;
    if (!parent) continue;
    var tag = parent.localName;
    if (tag === 'script' || tag === 'style' || tag === 'noscript' || tag === 'title' || parent.closest('svg, canvas')) continue;
    var pst = getComputedStyle(parent);
    if (!isVisibleEl(parent, pst)) continue;
    var range = document.createRange();
    range.selectNodeContents(tnode);
    var tr = range.getBoundingClientRect();
    var tb = clampBox(tr, vw, vh);
    if (!tb || tb.width < 4 || tb.height < 6) continue;
    var tgt = describe(parent);
    if (visibleTextChunks.length < 300) {
      visibleTextChunks.push({
        target: tgt,
        text: rawText.slice(0, 140),
        isCode: Boolean(parent.closest('pre, code, [data-component="CodeBlock"]'))
      });
    }
    if (textSamples.length < 80 && rawText.length >= 2 && isUnoccluded(parent, tb)) {
      var col = parseRgba(pst.color);
      var disabled = Boolean(parent.closest(':disabled, [aria-disabled="true"]'));
      var isCtrl = Boolean(parent.closest('button, a[href], input, select, textarea, [role="button"], [role="tab"]'));
      var pbox = clampBox(parent.getBoundingClientRect(), vw, vh);
      if (col) {
        textSamples.push({
          target: tgt,
          text: rawText.slice(0, 60),
          rect: tb,
          bgRect: pbox || tb,
          fontSizePx: parseFloat(pst.fontSize) || 14,
          fontWeight: parseInt(pst.fontWeight, 10) || 400,
          color: col,
          isDisabled: disabled,
          isControl: isCtrl
        });
      }
    }
  }
  var brokenImages = [];
  var imgs = scopeRoot.querySelectorAll('img');
  for (var ii = 0; ii < imgs.length; ii++) {
    var img = imgs[ii];
    var ist = getComputedStyle(img);
    if (!isVisibleEl(img, ist)) continue;
    var ib = clampBox(img.getBoundingClientRect(), vw, vh);
    if (!ib) continue;
    if (img.complete && img.naturalWidth === 0) {
      brokenImages.push({ target: describe(img), src: img.currentSrc || img.getAttribute('src') || '', rect: ib });
    }
  }
  var brokenSvgs = [];
  var svgs = scopeRoot.querySelectorAll('svg');
  for (var si = 0; si < svgs.length; si++) {
    var svg = svgs[si];
    var sst = getComputedStyle(svg);
    if (!isVisibleEl(svg, sst)) continue;
    var sb = clampBox(svg.getBoundingClientRect(), vw, vh);
    if (!sb || sb.width < 12 || sb.height < 12) continue;
    var hasGraphic = svg.querySelector('path, circle, rect, line, polygon, polyline, ellipse, text, use, image') !== null;
    if (!hasGraphic) {
      brokenSvgs.push({ target: describe(svg), reason: 'svg has no drawable primitives', rect: sb });
    }
  }
  var unloadedFonts = [];
  if (document.fonts) {
    document.fonts.forEach(function (f) {
      if (f.status === 'error' && unloadedFonts.indexOf(f.family) < 0) unloadedFonts.push(f.family);
    });
  }
`;

const COLLECT_TYPOGRAPHY = `
  var typographySamples = [];
  var typoNodes = scopeRoot.querySelectorAll('button, [role="tab"], [data-component="Badge"], [data-component="Chip"], [data-component="Tag"], .badge, .chip');
  for (var tyi = 0; tyi < typoNodes.length && typographySamples.length < 80; tyi++) {
    var tel = typoNodes[tyi];
    if (isDenseBtn(tel) || tel.closest('th') !== null) continue;
    var compName = tel.getAttribute('data-component') || '';
    if (compName === 'MenuRow' || compName === 'ListItem' || (tel.tagName === 'BUTTON' && tel.closest('[data-component="MenuList"]') !== null && tel.querySelector('p, [data-component="Subtitle"]'))) continue;
    var tst = getComputedStyle(tel);
    if (!isVisibleEl(tel, tst)) continue;
    var rawRect = tel.getBoundingClientRect();
    var tbox = clampBox(rawRect, vw, vh);
    if (!tbox || !isUnoccluded(tel, tbox)) continue;
    var labelText = (tel.textContent || '').replace(/\\s+/g, ' ').trim();
    if (!labelText || labelText.length < 2) continue;
    var lines = 1;
    var overflowing = false;
    var tw = document.createTreeWalker(tel, NodeFilter.SHOW_TEXT);
    var tchild;
    while ((tchild = tw.nextNode())) {
      if (!(tchild.nodeValue || '').trim()) continue;
      var cp = tchild.parentElement;
      if (cp && (isSrOnly(cp, getComputedStyle(cp)) || cp.closest('svg'))) continue;
      var cr = document.createRange();
      cr.selectNodeContents(tchild);
      var nodeLines = countVisualLines(Array.prototype.slice.call(cr.getClientRects()));
      if (nodeLines > lines) lines = nodeLines;
      var tcr = cr.getBoundingClientRect();
      if (tcr.width > 0 && tcr.height > 0 && (tcr.right > rawRect.right + 2 || tcr.left < rawRect.left - 2)) {
        var clip = cp;
        while (clip && clip !== tel && getComputedStyle(clip).display === 'inline') clip = clip.parentElement;
        var cpOv = clip ? getComputedStyle(clip).overflowX : 'visible';
        if (cpOv === 'visible' && tst.overflowX === 'visible') overflowing = true;
      }
    }
    if (lines < 2 && !overflowing) continue;
    var kind = compName === 'Badge' || tel.classList.contains('badge')
      ? 'badge'
      : compName === 'Chip' || compName === 'Tag' || tel.classList.contains('chip')
        ? 'chip'
        : tel.getAttribute('role') === 'tab'
          ? 'tab'
          : 'button';
    var lh = parseFloat(tst.lineHeight);
    var fs = parseFloat(tst.fontSize) || 14;
    typographySamples.push({
      target: describe(tel),
      kind: kind,
      text: labelText.slice(0, 60),
      lineCount: lines,
      lineHeightPx: Number.isFinite(lh) ? lh : fs * 1.25,
      inCommandBar: Boolean(
        tel.getAttribute('role') === 'combobox' ||
        tel.getAttribute('aria-haspopup') === 'listbox' ||
        tel.closest('[data-component="GameActionBar"], [data-component="GameCommandBar"]')
      ),
      overflowing: overflowing,
      rect: tbox
    });
  }
  var keyValueRows = [];
  var kvCandidates = scopeRoot.querySelectorAll('[data-component="MenuRow"], [data-component="ListItem"], [data-component="KeyValueRow"], dl > div');
  for (var kvi = 0; kvi < kvCandidates.length && keyValueRows.length < 40; kvi++) {
    var row = kvCandidates[kvi];
    var rst = getComputedStyle(row);
    if (!isVisibleEl(row, rst)) continue;
    var rbox = clampBox(row.getBoundingClientRect(), vw, vh);
    if (!rbox || rbox.width < 120) continue;
    var children = Array.prototype.filter.call(row.children, function (c) {
      return isVisibleEl(c, getComputedStyle(c));
    });
    if (children.length < 2) continue;
    var valEl = children[children.length - 1];
    var valText = (valEl.textContent || '').replace(/\\s+/g, ' ').trim();
    if (valText.length < 10) continue;
    var vbox = clampBox(valEl.getBoundingClientRect(), vw, vh);
    if (!vbox) continue;
    var vr = document.createRange();
    vr.selectNodeContents(valEl);
    var vlines = countVisualLines(Array.prototype.slice.call(vr.getClientRects()));
    if (vlines < 3) continue;
    keyValueRows.push({
      target: describe(row),
      valueText: valText.slice(0, 80),
      rowWidth: rbox.width,
      valueWidth: vbox.width,
      valueLineCount: vlines,
      rect: vbox
    });
  }
`;

export function buildStage1DomProbeScript(vw: number, vh: number): string {
  if (
    !Number.isSafeInteger(vw) ||
    !Number.isSafeInteger(vh) ||
    vw <= 0 ||
    vh <= 0
  )
    throw new RangeError('Invalid audit viewport');
  return `(function (vw, vh) {
    ${PROBE_HELPERS}
    var scopeRoot = activeScopeRoot();
    ${COLLECT_DOM_AND_SURFACES}
    ${COLLECT_TEXT_AND_MEDIA}
    ${COLLECT_TYPOGRAPHY}
    return {
      domElements: domElements,
      textSamples: textSamples,
      surfaceSamples: surfaceSamples,
      brokenImages: brokenImages,
      brokenSvgs: brokenSvgs,
      unloadedFonts: unloadedFonts,
      visibleTextChunks: visibleTextChunks,
      typographySamples: typographySamples,
      keyValueRows: keyValueRows
    };
  })(${String(vw)}, ${String(vh)})`;
}
