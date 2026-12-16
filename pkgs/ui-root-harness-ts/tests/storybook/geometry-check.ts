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

/** A visible control can still lose text at an inner wrapper or a parent
 * with a fixed height. A scrollable axis can reveal its content, so leave
 * the reachability of that viewport to the shared geometry audit. */
export async function controlLabelOverflows(page: Page) {
  return page
    .locator(
      '.controlLabel, .btn p, .chip .textLabel, .segment .textLabel, [data-speech-heading], button:not(:has(*)):not(:empty)'
    )
    .evaluateAll(measureControlLabels);
}

function measureControlLabels(labels: Element[]) {
  function hasScrollRoom(item: Element, overflow: string, horizontal: boolean) {
    if (overflow !== 'auto' && overflow !== 'scroll') return false;
    return horizontal
      ? item.scrollWidth > item.clientWidth
      : item.scrollHeight > item.clientHeight;
  }
  function outside(item: Element, text: DOMRect, horizontal: boolean) {
    const start = horizontal ? 'left' : 'top';
    const end = horizontal ? 'right' : 'bottom';
    const box = item.getBoundingClientRect();
    return text[start] < box[start] - 1 || text[end] > box[end] + 1;
  }
  function clipped(
    label: Element,
    control: Element,
    text: DOMRect,
    axis: 'x' | 'y'
  ) {
    const horizontal = axis === 'x';
    let item: Element | null = label;
    while (item) {
      const style = getComputedStyle(item);
      const overflow = horizontal ? style.overflowX : style.overflowY;
      const boundsText =
        item === control || overflow === 'hidden' || overflow === 'clip';
      if (boundsText && outside(item, text, horizontal)) return item;
      if (
        style.position === 'fixed' ||
        hasScrollRoom(item, overflow, horizontal)
      )
        break;
      item = item.parentElement;
    }
    return null;
  }

  function visible(label: Element) {
    // A visually hidden heading can contain several nested labels.
    let item: Element | null = label;
    while (item) {
      if (getComputedStyle(item).clipPath === 'inset(50%)') return false;
      item = item.parentElement;
    }
    return (
      label.checkVisibility({
        checkOpacity: true,
        checkVisibilityCSS: true,
      }) && !label.closest('[aria-hidden="true"], [inert]')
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
    const item =
      clipped(label, control, text, 'x') ?? clipped(label, control, text, 'y');
    if (!item) return [];
    const box = item.getBoundingClientRect();
    return [
      {
        label: label.textContent,
        control: control.getAttribute('data-component'),
        clippedBy: item.getAttribute('data-component') ?? item.tagName,
        box: [box.width, box.height],
        text: [text.width, text.height],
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
