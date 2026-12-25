// @io-wall-ok platform timers
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Page } from '@playwright/test';

type Finding = {
  category: string;
  rule: string;
  target: string;
  detail: string;
};

type Experience = {
  metrics: Record<string, number>;
  findings: Finding[];
};

export const DOM_ELEMENT_BUDGET = 5_000;

function rememberPage() {
  const focused = document.activeElement;
  const scroll = Array.from(document.querySelectorAll('*'), (element) => ({
    element,
    left: element.scrollLeft,
    top: element.scrollTop,
  }));
  return () => {
    if (focused !== document.activeElement) {
      if (
        focused instanceof HTMLElement &&
        focused !== document.body &&
        focused.isConnected
      )
        focused.focus({ preventScroll: true });
      else if (document.activeElement instanceof HTMLElement)
        document.activeElement.blur();
    }
    for (const { element, left, top } of scroll) {
      if (
        element.isConnected &&
        (element.scrollTop !== top || element.scrollLeft !== left)
      )
        element.scrollTo({ left, top, behavior: 'instant' });
    }
  };
}

function afterLayout() {
  return new Promise<number>((resolve) => {
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const root = document.documentElement;
        resolve(root.scrollWidth - root.clientWidth);
      })
    );
  });
}

function motionInPage() {
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
    throw new Error('Expected reduced motion during experience probe');
  const targets = new Set<string>();
  const spatial = [
    'transform',
    'rotate',
    'translate',
    'scale',
    'left',
    'top',
    'offsetDistance',
  ];
  const changesPosition = (effect: KeyframeEffect) => {
    const frames = effect.getKeyframes();
    return spatial.some(
      (key) => new Set(frames.map((frame) => frame[key])).size > 1
    );
  };
  const visible = (el: Element) => {
    if (
      el.hasAttribute('data-activity-motion') ||
      !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
      return false;
    const box = el.getBoundingClientRect();
    return (
      box.right > 0 &&
      box.bottom > 0 &&
      box.left < innerWidth &&
      box.top < innerHeight
    );
  };
  const running = document
    .getAnimations()
    .filter(
      (animation) =>
        animation.playState === 'running' && animation.playbackRate !== 0
    );
  for (const animation of running) {
    const effect = animation.effect;
    if (!(effect instanceof KeyframeEffect) || !effect.target) continue;
    const el = effect.target;
    if (!visible(el)) continue;
    if (
      Number(effect.getComputedTiming().activeDuration) >= 500 &&
      changesPosition(effect)
    )
      targets.add(el.id ? el.localName + '#' + el.id : el.localName);
  }
  return Array.from(targets);
}

function keyboardScope() {
  const dialogs = Array.from(
    document.querySelectorAll<HTMLElement>('dialog:modal, [aria-modal="true"]')
  ).filter(
    (el) =>
      !el.closest('[inert], [aria-hidden="true"]') &&
      el.checkVisibility({ visibilityProperty: true, opacityProperty: true })
  );
  const modal = dialogs.at(-1);
  const scope = modal ?? document.body;
  const stops = Array.from(
    scope.querySelectorAll<HTMLElement>(
      'button, a[href], input, select, textarea, [tabindex], [contenteditable="true"]'
    )
  ).filter(
    (el) =>
      el.tabIndex >= 0 &&
      !el.matches(':disabled') &&
      !el.closest('[inert]') &&
      el.checkVisibility({ visibilityProperty: true })
  );
  return { modal, stops };
}

function inspectFocus({ modal }: ReturnType<typeof keyboardScope>) {
  const el = document.activeElement;
  if (!el || el === document.body) return null;
  const rect = el.getBoundingClientRect();
  return {
    target: el.id ? el.localName + '#' + el.id : el.localName,
    escaped: modal?.isConnected && !modal.contains(el),
    hidden: el.closest('[aria-hidden="true"]') !== null,
    outside:
      rect.right <= 0 ||
      rect.bottom <= 0 ||
      rect.left >= innerWidth ||
      rect.top >= innerHeight,
  };
}

function recordFocus(
  findings: Finding[],
  focus: NonNullable<ReturnType<typeof inspectFocus>>,
  key: string
) {
  const { target } = focus;
  if (focus.escaped) {
    findings.push({
      category: 'keyboard',
      rule: 'dialog-focus-escape',
      target,
      detail: key + ' moved focus behind the modal dialog',
    });
  } else if (focus.hidden || focus.outside) {
    findings.push({
      category: 'keyboard',
      rule: 'hidden-focus',
      target,
      detail:
        key +
        (focus.hidden
          ? ' focused an aria-hidden control'
          : ' focused an offscreen control'),
    });
  }
}

export function reachedFocus(
  boundaries: number | undefined,
  candidates: number,
  stops: number
) {
  return boundaries ? stops === boundaries : candidates === 0 || stops > 0;
}

async function checkKeyboard(page: Page, findings: Finding[]) {
  const scope = await page.evaluateHandle(keyboardScope);
  try {
    const { dialog, candidates, keys, target } = await scope.evaluate(
      ({ modal, stops }) => ({
        dialog: Boolean(modal),
        candidates: stops.length,
        keys: modal ? ['Tab', 'Shift+Tab'] : ['Tab', 'Tab', 'Shift+Tab'],
        target: modal ? 'dialog' : 'document',
      })
    );
    let focused = 0;
    let tabPresses = 0;
    const pressTab = async (key: string) => {
      tabPresses++;
      await page.keyboard.press(key);
      return scope.evaluate(inspectFocus);
    };
    for (const key of keys) {
      if (dialog)
        await scope.evaluate(({ modal, stops }, backwards) => {
          const edge = backwards ? stops[0] : stops.at(-1);
          (edge ?? modal)?.focus({ preventScroll: true });
        }, key === 'Shift+Tab');
      let focus = await pressTab(key);
      if (dialog && !focus) focus = await pressTab(key);
      if (!focus) continue;
      focused++;
      recordFocus(findings, focus, key);
    }
    const dialogChecks = dialog ? keys.length : 0;
    if (!reachedFocus(dialogChecks, candidates, focused))
      findings.push({
        category: 'keyboard',
        rule: 'keyboard-unreachable',
        target,
        detail: dialog
          ? 'Focus was lost at a modal boundary'
          : 'Tab and Shift+Tab failed to reach a control',
      });
    return {
      tabPresses,
      keyboardCandidates: candidates,
      focusedStops: focused,
      dialogChecks,
    };
  } finally {
    await scope.dispose();
  }
}

export function fitsViewport(overflow: number | undefined) {
  return overflow === 0 || overflow === 1;
}

async function checkTextSize(page: Page, findings: Finding[]) {
  const fontSize = () =>
    parseFloat(getComputedStyle(document.documentElement).fontSize);
  const size = await page.evaluate(fontSize);
  assert.positive(size, 'root font size must be positive');
  const sheet = await page.addStyleTag({
    content: `:root { font-size: ${size * 2}px !important; }`,
  });
  try {
    const textOverflowPx = await page.evaluate(afterLayout);
    const textScale = (await page.evaluate(fontSize)) / size;
    if (!Number.isFinite(textScale) || textScale < 1.99)
      throw new Error('Unable to apply 200% root text size');
    if (!fitsViewport(textOverflowPx))
      findings.push({
        category: 'responsive',
        rule: 'text-size-overflow',
        target: 'document',
        detail: `Horizontal overflow of ${textOverflowPx}px at 200% text size`,
      });
    return { textScale, textOverflowPx };
  } finally {
    await sheet.evaluate((node) => {
      node.parentNode?.removeChild(node);
    });
    await sheet.dispose();
    await page.evaluate(afterLayout);
  }
}

export function resizeTarget(initialWidth: number) {
  const width = initialWidth >= 1024 ? 1024 : 320;
  const size = { width, height: width === 320 ? 568 : 768 };
  if (initialWidth === width) size.width = width === 320 ? 390 : 1440;
  return size;
}

async function checkResize(page: Page, findings: Finding[]) {
  const initial = page.viewportSize();
  if (!initial) throw new Error('Experience probe requires a managed viewport');
  const size = resizeTarget(initial.width);
  let resizeOverflowPx: number;
  try {
    await page.setViewportSize(size);
    resizeOverflowPx = await page.evaluate(afterLayout);
  } finally {
    await page.setViewportSize(initial);
  }
  const restoredOverflowPx = await page.evaluate(afterLayout);
  for (const [phase, overflow] of [
    ['resize', resizeOverflowPx],
    ['restore', restoredOverflowPx],
  ] as const) {
    if (!fitsViewport(overflow))
      findings.push({
        category: 'responsive',
        rule: phase + '-overflow',
        target: 'document',
        detail: `Horizontal overflow of ${overflow}px after ${phase}`,
      });
  }
  return { resizeWidth: size.width, resizeOverflowPx, restoredOverflowPx };
}

export async function probeExperience(page: Page): Promise<Experience> {
  const findings: Finding[] = [];
  const { reduced, domElements } = await page.evaluate(() => ({
    reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
    domElements: (
      document.getElementById('storybook-root') ?? document.body
    ).getElementsByTagName('*').length,
  }));
  if (domElements > DOM_ELEMENT_BUDGET)
    findings.push({
      category: 'performance',
      rule: 'dom-element-budget',
      target: 'story',
      detail: `${domElements} elements exceed the ${DOM_ELEMENT_BUDGET} element budget`,
    });
  const restore = await page.evaluateHandle(rememberPage);
  try {
    if (!reduced) {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.evaluate(afterLayout);
    }
    const motion = await page.evaluate(motionInPage);
    for (const target of motion)
      findings.push({
        category: 'motion',
        rule: 'reduced-motion',
        target,
        detail:
          'Spatial animation runs for at least 500ms under reduced motion',
      });
    const keyboard = await checkKeyboard(page, findings);
    const text = await checkTextSize(page, findings);
    const resize = await checkResize(page, findings);
    return {
      metrics: {
        domElements,
        reducedMotionTargets: motion.length,
        ...keyboard,
        ...text,
        ...resize,
      },
      findings,
    };
  } finally {
    try {
      if (!reduced) await page.emulateMedia({ reducedMotion: 'no-preference' });
      await restore.evaluate((reset) => reset());
    } finally {
      await restore.dispose();
    }
  }
}
