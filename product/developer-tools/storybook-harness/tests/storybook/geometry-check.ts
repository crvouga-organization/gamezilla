import {
  formatGeometryViolation,
  geometryViolations,
  obstructionViolations,
  probePoints,
} from '@platform/a11y-shared/geometry-audit';
import {
  GEOMETRY_COLLECT_SCRIPT,
  geometryProbeScript,
} from '@platform/a11y-shared/geometry-script';
import type { GeometrySnapshot } from '@platform/a11y-shared/geometry-snapshot';
import type { Page } from '@playwright/test';
import { expect } from '../../storybook/browser-test';

export async function expectUsableGeometry(page: Page): Promise<void> {
  await expectControlLabelsToFit(page);
  const snapshot = await page.evaluate<GeometrySnapshot>(
    GEOMETRY_COLLECT_SCRIPT
  );
  const points = probePoints(snapshot);
  const tops = await page.evaluate<string[]>(geometryProbeScript(points));
  const violations = [
    ...geometryViolations(snapshot),
    ...obstructionViolations(snapshot, points, tops),
  ];
  expect(
    violations.map(formatGeometryViolation),
    'Every control and line of text is reachable, uncovered and unclipped'
  ).toEqual([]);
}

export async function controlLabelOverflows(page: Page) {
  const painting = await page.evaluateHandle(labelPainting);
  const rules = await page.evaluateHandle(labelClipRules);
  const clipping = await page.evaluateHandle(labelClipping, rules);
  return page
    .locator(
      '.controlLabel, .btn p, .chip .textLabel, .segment .textLabel, [data-speech-heading], button:not(:has(*)):not(:empty)'
    )
    .evaluateAll(measureControlLabels, { painting, clipping });
}

function labelPainting() {
  function screenReaderOnly(el: Element) {
    return getComputedStyle(el).clipPath === 'inset(50%)';
  }
  function unpainted(el: Element) {
    if (screenReaderOnly(el)) return true;
    if (getComputedStyle(el).display === 'contents') return false;
    return !el.checkVisibility({
      checkOpacity: true,
      checkVisibilityCSS: true,
    });
  }
  function rectsOf(node: Node) {
    const range = document.createRange();
    range.selectNode(node);
    return Array.from(range.getClientRects());
  }
  function paintedRects(root: Node): DOMRect[] {
    const pending: Node[] = [root];
    const rects: DOMRect[] = [];
    for (let visit = 0; visit < 4096; visit++) {
      const node = pending.pop();
      if (!node) return rects;
      if (node instanceof Element && unpainted(node)) continue;
      const mixed =
        node instanceof Element &&
        Array.from(node.querySelectorAll('*')).some(unpainted);
      if (mixed) pending.push(...Array.from(node.childNodes));
      else rects.push(...rectsOf(node));
    }
    throw new Error('Control content exceeds the geometry audit size');
  }
  function paintedBounds(label: Element) {
    const rects = Array.from(label.childNodes).flatMap(paintedRects);
    if (rects.length === 0) return null;
    const left = Math.min(...rects.map((rect) => rect.left));
    const top = Math.min(...rects.map((rect) => rect.top));
    return new DOMRect(
      left,
      top,
      Math.max(...rects.map((rect) => rect.right)) - left,
      Math.max(...rects.map((rect) => rect.bottom)) - top
    );
  }
  return { screenReaderOnly, paintedBounds };
}

function labelClipRules() {
  const ELLIPSIS_CONTROLS =
    '.badge, [data-component="BottomTabBarItem"], [data-component="AppTabButton"]';
  function outside(box: DOMRect, text: DOMRect, horizontal: boolean) {
    const start = horizontal ? 'left' : 'top';
    const end = horizontal ? 'right' : 'bottom';
    return text[start] < box[start] - 1 || text[end] > box[end] + 1;
  }
  function scrollable(el: Element, overflow: string, horizontal: boolean) {
    if (overflow !== 'auto' && overflow !== 'scroll') return false;
    return horizontal
      ? el.scrollWidth > el.clientWidth
      : el.scrollHeight > el.clientHeight;
  }
  function ellipsizes(
    style: CSSStyleDeclaration,
    control: Element,
    horizontal: boolean
  ) {
    return (
      horizontal &&
      control.matches(ELLIPSIS_CONTROLS) &&
      style.overflowX === 'hidden' &&
      style.textOverflow === 'ellipsis' &&
      style.whiteSpace === 'nowrap'
    );
  }
  function boundsText(
    el: Element,
    style: CSSStyleDeclaration,
    control: Element,
    overflow: string
  ) {
    if (style.display === 'contents') return false;
    return el === control || overflow === 'hidden' || overflow === 'clip';
  }
  return { outside, scrollable, ellipsizes, boundsText };
}

function labelClipping(rules: ReturnType<typeof labelClipRules>) {
  function clipped(
    parents: Element[],
    control: Element,
    text: DOMRect,
    horizontal: boolean
  ) {
    let bounds = text;
    for (const el of parents) {
      const style = getComputedStyle(el);
      const overflow = horizontal ? style.overflowX : style.overflowY;
      if (rules.ellipsizes(style, control, horizontal)) {
        bounds = el.getBoundingClientRect();
        continue;
      }
      if (
        rules.boundsText(el, style, control, overflow) &&
        rules.outside(el.getBoundingClientRect(), bounds, horizontal)
      )
        return el;
      if (
        style.position === 'fixed' ||
        rules.scrollable(el, overflow, horizontal)
      )
        break;
    }
    return null;
  }
  function clippingAncestor(
    parents: Element[],
    control: Element,
    text: DOMRect
  ) {
    return (
      clipped(parents, control, text, true) ??
      clipped(parents, control, text, false)
    );
  }
  return { clippingAncestor };
}

function measureControlLabels(
  labels: Element[],
  {
    painting,
    clipping,
  }: {
    painting: ReturnType<typeof labelPainting>;
    clipping: ReturnType<typeof labelClipping>;
  }
) {
  function visible(label: Element) {
    return (
      label.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
      !label.closest('[aria-hidden="true"], [inert]')
    );
  }
  return labels.filter(visible).flatMap((label) => {
    const control = label.closest(
      'button, a, [role="option"], [role="radio"], [role="combobox"], .badge, [data-component="ListItem"], [data-component="FloatingMenuHeader"], [data-speech-heading]'
    );
    if (!control) return [];
    const bounds = painting.paintedBounds(label);
    if (!bounds) return [];
    const parents: Element[] = [];
    let parent: Element | null = label;
    for (let depth = 0; depth < 256 && parent; depth++) {
      if (painting.screenReaderOnly(parent)) return [];
      parents.push(parent);
      parent = parent.parentElement;
    }
    if (parent)
      throw new Error('Control nesting exceeds the geometry audit depth');
    const item = clipping.clippingAncestor(parents, control, bounds);
    if (!item) return [];
    return [
      {
        label: label.textContent,
        clippedBy: item.getAttribute('data-component') ?? item.tagName,
      },
    ];
  });
}

export async function expectControlLabelsToFit(page: Page): Promise<void> {
  expect(
    await controlLabelOverflows(page),
    'Visible control labels fit inside their controls'
  ).toEqual([]);
}
