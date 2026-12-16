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

export type ControlLabelOverflow = {
  readonly label: string;
  readonly clippedBy: string;
};

const CONTROL_LABEL_SELECTOR =
  '.controlLabel, .btn p, .chip .textLabel, .segment .textLabel, [data-speech-heading], button:not(:has(*)):not(:empty)';

const CONTROL_LABEL_OVERFLOW_SCRIPT = `(function (selector) {
  var CLIP_RECT = /^rect\\(\\s*0(px)?[,\\s]+0(px)?[,\\s]+0(px)?[,\\s]+0(px)?\\s*\\)$/;
  var CONTROL_SELECTOR = 'button, a, [role="option"], [role="radio"], [role="combobox"], .badge, [data-component="ListItem"], [data-component="FloatingMenuHeader"], [data-speech-heading]';
  function outside(box, text, horizontal) {
    var start = horizontal ? 'left' : 'top';
    var end = horizontal ? 'right' : 'bottom';
    return text[start] < box[start] - 1 || text[end] > box[end] + 1;
  }
  function scrollable(el, overflow, horizontal) {
    if (overflow !== 'auto' && overflow !== 'scroll') return false;
    return horizontal
      ? el.scrollWidth > el.clientWidth
      : el.scrollHeight > el.clientHeight;
  }
  function visible(label) {
    return (
      label.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
      !label.closest('[aria-hidden="true"], [inert]')
    );
  }
  function hiddenAncestor(el) {
    if (
      el.hasAttribute('hidden') ||
      el.getAttribute('aria-hidden') === 'true' ||
      el.hasAttribute('inert')
    )
      return true;
    var style = getComputedStyle(el);
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      style.visibility === 'collapse' ||
      style.opacity === '0' ||
      style.clipPath === 'inset(50%)' ||
      CLIP_RECT.test(style.clip)
    )
      return true;
    if (style.overflowX !== 'visible' && style.overflowY !== 'visible') {
      var box = el.getBoundingClientRect();
      if (box.width <= 1 && box.height <= 1) return true;
    }
    return false;
  }
  function visibleTextNode(node, root) {
    if (!(node.nodeValue || '').trim()) return false;
    var el = node.parentElement;
    while (el) {
      if (hiddenAncestor(el)) return false;
      el = el === root ? null : el.parentElement;
    }
    return true;
  }
  function measureLabelText(label) {
    var walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
    var left = Infinity;
    var top = Infinity;
    var right = -Infinity;
    var bottom = -Infinity;
    var hasRect = false;
    var parts = [];
    for (var step = 0; step < 100000; step++) {
      var current = walker.nextNode();
      if (!current) break;
      if (current.nodeType !== Node.TEXT_NODE || !visibleTextNode(current, label))
        continue;
      var range = document.createRange();
      range.selectNodeContents(current);
      var rects = Array.prototype.filter.call(
        range.getClientRects(),
        function (rect) {
          return rect.width > 0 || rect.height > 0;
        }
      );
      if (rects.length === 0) continue;
      parts.push(current.nodeValue || '');
      for (var i = 0; i < rects.length; i++) {
        var rect = rects[i];
        left = Math.min(left, rect.left);
        top = Math.min(top, rect.top);
        right = Math.max(right, rect.right);
        bottom = Math.max(bottom, rect.bottom);
        hasRect = true;
      }
    }
    if (!hasRect) return null;
    return {
      text: new DOMRect(left, top, right - left, bottom - top),
      label: parts.join(''),
    };
  }
  return Array.prototype.filter
    .call(document.querySelectorAll(selector), visible)
    .flatMap(function (label) {
      var control = label.closest(CONTROL_SELECTOR);
      if (!control) return [];
      var measured = measureLabelText(label);
      if (!measured) return [];
      var parents = [];
      var parent = label;
      for (var depth = 0; depth < 256 && parent; depth++) {
        if (getComputedStyle(parent).clipPath === 'inset(50%)') return [];
        parents.push(parent);
        parent = parent.parentElement;
      }
      if (parent)
        throw new Error('Control nesting exceeds the geometry audit depth');
      function clipped(horizontal) {
        for (var i = 0; i < parents.length; i++) {
          var el = parents[i];
          var style = getComputedStyle(el);
          var overflow = horizontal ? style.overflowX : style.overflowY;
          var boundsText =
            el === control || overflow === 'hidden' || overflow === 'clip';
          if (
            boundsText &&
            outside(el.getBoundingClientRect(), measured.text, horizontal)
          )
            return el;
          if (style.position === 'fixed' || scrollable(el, overflow, horizontal))
            break;
        }
        return null;
      }
      var item = clipped(true) || clipped(false);
      if (!item) return [];
      return [
        {
          label: measured.label,
          clippedBy: item.getAttribute('data-component') || item.tagName,
        },
      ];
    });
})(${JSON.stringify(CONTROL_LABEL_SELECTOR)})`;

export async function controlLabelOverflows(
  page: Page
): Promise<readonly ControlLabelOverflow[]> {
  return page.evaluate<ControlLabelOverflow[]>(CONTROL_LABEL_OVERFLOW_SCRIPT);
}

export async function expectControlLabelsToFit(page: Page): Promise<void> {
  expect(
    await controlLabelOverflows(page),
    'Visible control labels fit inside their controls'
  ).toEqual([]);
}
