import {
  formatGeometryViolation,
  geometryViolations,
  obstructionViolations,
  probePoints,
} from '@pkgs/a11y-shared-ts/geometry-audit';
import {
  GEOMETRY_COLLECT_SCRIPT,
  geometryProbeScript,
} from '@pkgs/a11y-shared-ts/geometry-script';
import type { GeometrySnapshot } from '@pkgs/a11y-shared-ts/geometry-snapshot';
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
  return page
    .locator(
      '.controlLabel, .btn p, .chip .textLabel, .segment .textLabel, [data-speech-heading], button:not(:has(*)):not(:empty)'
    )
    .evaluateAll(measureControlLabels);
}

function measureControlLabels(labels: Element[]) {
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
    const range = document.createRange();
    range.selectNodeContents(label);
    if (range.getClientRects().length === 0) return [];
    const text = range.getBoundingClientRect();
    const parents: Element[] = [];
    let parent: Element | null = label;
    for (let depth = 0; depth < 256 && parent; depth++) {
      if (getComputedStyle(parent).clipPath === 'inset(50%)') return [];
      parents.push(parent);
      parent = parent.parentElement;
    }
    if (parent)
      throw new Error('Control nesting exceeds the geometry audit depth');
    function clipped(horizontal: boolean) {
      for (const el of parents) {
        const style = getComputedStyle(el);
        const overflow = horizontal ? style.overflowX : style.overflowY;
        const boundsText =
          el === control || overflow === 'hidden' || overflow === 'clip';
        if (boundsText && outside(el.getBoundingClientRect(), text, horizontal))
          return el;
        if (style.position === 'fixed' || scrollable(el, overflow, horizontal))
          break;
      }
      return null;
    }
    const item = clipped(true) ?? clipped(false);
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
