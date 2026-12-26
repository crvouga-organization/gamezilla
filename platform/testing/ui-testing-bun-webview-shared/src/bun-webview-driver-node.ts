// @io-wall-ok clock timers platform

import { wallClock, wallTimers } from '@platform/clock-shared/wall';
import { controlIsEnabled } from '@platform/ui-testing-shared/control-is-enabled';
import type {
  DriverNode,
  DriverWaitOptions,
  ElementLayout,
  GestureOptions,
  ScrollDirection,
  TapPosition,
  UiWaitOptions,
  WaitState,
  WaitTextCondition,
} from '@platform/ui-testing-shared/driver';
import {
  isWaitTextCondition,
  waitTextMatches,
} from '@platform/ui-testing-shared/driver';
import {
  runExpectHidden,
  runExpectText,
  runExpectVisible,
} from '@platform/ui-testing-shared/driver-expect';
import { ElementNotFoundError } from '@platform/ui-testing-shared/element-not-found-error';
import { formatTestIdPath } from '@platform/ui-testing-shared/format';
import type { DriverKey, KeyPhase } from '@platform/ui-testing-shared/keys';
import { DRIVER_KEY_TO_DOM } from '@platform/ui-testing-shared/keys';
import { TimeoutError } from '@platform/ui-testing-shared/timeout-error';
import { UiTestError } from '@platform/ui-testing-shared/ui-test-error';
import { waitUntil } from '@platform/ui-testing-shared/wait';
import { pressBrowserKey } from './browser-key';
import type { BunWebView, BunWebviewHost } from './bun-webview-host';
import { embedInScript } from './embed-in-script';
import type { PressTarget } from './native-click';
import { nativeClick, sendNativeClick } from './native-click';
import { diagnosePress } from './press-diagnosis';
import {
  pressableTargetScript,
  pressStillOfferedScript,
} from './pressable-target';
import { firstVisibleExpr, visibilityScript } from './visibility-script';

const ELEMENT_NOT_FOUND_SENTINEL = '__uiTestingElementNotFound';
const PRESS_REMOUNT_LIMIT = 3;

const IS_TEXT_FIELD = `(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)`;

const VISIBLE_TEXT = `function visibleText(node) {
  let out = '';
  for (const child of node.childNodes) {
    if (child.nodeType === 3) { out += child.nodeValue; continue; }
    if (child.nodeType !== 1) continue;
    if (child.hasAttribute('hidden') || child.hasAttribute('inert') || child.getAttribute('aria-hidden') === 'true') continue;
    if (child.tagName === 'BR') { out += ' '; continue; }
    const style = getComputedStyle(child);
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    const inline = style.display.startsWith('inline') || style.display === 'contents';
    out += inline ? visibleText(child) : ' ' + visibleText(child) + ' ';
  }
  return out;
}`;

const FIND_SCROLLER = `function findScroller(el) {
  function isScroller(node) {
    const comp = node.getAttribute('data-component');
    if (comp !== null && /(Scroll|ScrollView|VirtualList)$/.test(comp)) return true;
    const style = getComputedStyle(node);
    return ['overflow', 'overflowX', 'overflowY'].some(function(k) {
      return style[k] === 'auto' || style[k] === 'scroll';
    });
  }
  if (isScroller(el)) return el;
  const all = el.querySelectorAll('*');
  for (let i = 0; i < all.length; i++) {
    if (isScroller(all[i])) return all[i];
  }
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (isScroller(p)) return p;
  }
  return el;
}`;

function textFieldExpr(sel: string): string {
  return `(function(){ const el = ${firstVisibleExpr(sel)}; if (!el) return null; return ${IS_TEXT_FIELD} ? el : el.querySelector('input, textarea'); })()`;
}

const DISPATCH_DRAG = `function (pts) {
  var target = document.elementFromPoint(pts.start.x, pts.start.y);
  if (!target) return;
  var pressed = pts.secondary ? 2 : 0;
  var held = pts.secondary ? 2 : 1;
  function fire(type, mouseType, p, button, buttons) {
    var init = {
      bubbles: true, cancelable: true, composed: true,
      pointerId: 1, pointerType: 'mouse', isPrimary: true,
      button: button, buttons: buttons,
      clientX: p.x, clientY: p.y, screenX: p.x, screenY: p.y
    };
    target.dispatchEvent(new PointerEvent(type, init));
    target.dispatchEvent(new MouseEvent(mouseType, init));
  }
  fire('pointerdown', 'mousedown', pts.start, pressed, held);
  if (pts.secondary) {
    target.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true, cancelable: true, button: 2, buttons: 2,
      clientX: pts.start.x, clientY: pts.start.y
    }));
  }
  fire('pointermove', 'mousemove', pts.mid, -1, held);
  fire('pointermove', 'mousemove', pts.end, -1, held);
  fire('pointerup', 'mouseup', pts.end, pressed, 0);
}`;

function cssPath(path: readonly string[]): string {
  return path.map((id) => `[data-testid=${JSON.stringify(id)}]`).join(' ');
}

function selectorLiteral(path: readonly string[]): string {
  return embedInScript(cssPath(path));
}

function pressTarget(selector: string, options?: UiWaitOptions): PressTarget {
  return options?.timeoutMs === undefined
    ? selector
    : { selector, timeoutMs: options.timeoutMs };
}

async function pressSelector(
  view: BunWebView,
  selector: string,
  options: UiWaitOptions | undefined,
  timers: BunWebviewHost['timers']
): Promise<void> {
  try {
    await sendNativeClick(view, pressTarget(selector, options));
  } catch (error) {
    throw new UiTestError(
      `${String(error)}; ${await diagnosePress(view, selector, timers)}`,
      { cause: error }
    );
  }
}

async function pressMarkedTarget({
  view,
  target,
  selector,
  options,
  timers,
  pressId,
  retry,
}: {
  readonly view: BunWebView;
  readonly target: string;
  readonly selector: string;
  readonly options: UiWaitOptions | undefined;
  readonly timers: BunWebviewHost['timers'];
  readonly pressId: number;
  readonly retry: boolean;
}): Promise<boolean> {
  try {
    await nativeClick(view, pressTarget(target, options), 'primary', 'click');
    return true;
  } catch (error) {
    const diagnosis = await diagnosePress(view, target, timers, pressId);
    if (
      retry &&
      diagnosis === 'the element is gone' &&
      (await view.evaluate(pressStillOfferedScript(selector))) === true
    )
      return false;
    throw new UiTestError(`${String(error)}; ${diagnosis}`, { cause: error });
  }
}

export function createPressIdSequence(): () => number {
  let last = 0;
  return () => {
    last += 1;
    return last;
  };
}

function isElementLayout(value: object): value is ElementLayout {
  return ['x', 'y', 'width', 'height'].every(
    (field) => typeof Reflect.get(value, field) === 'number'
  );
}

export class BunWebviewDriverNode implements DriverNode {
  readonly expect: DriverNode['expect'] = {
    visible: (options) => runExpectVisible(this, options),
    hidden: (options) => runExpectHidden(this, options),
    text: (expected, options) => runExpectText(this, expected, options),
  };

  constructor(
    private readonly host: BunWebviewHost,
    private readonly path: readonly string[]
  ) {}

  get(testId: string): DriverNode {
    return new BunWebviewDriverNode(this.host, [...this.path, testId]);
  }

  async tap(options?: UiWaitOptions): Promise<void> {
    await this.waitVisible(options);
    const view = await this.view();
    const selector = cssPath(this.path);
    for (let attempt = 0; attempt < PRESS_REMOUNT_LIMIT; attempt += 1) {
      if (attempt > 0) await this.waitVisible(options);
      const pressId = this.host.nextPressId();
      const target = await view.evaluate(
        pressableTargetScript(selector, pressId)
      );
      if (typeof target !== 'string') {
        await pressSelector(view, selector, options, this.host.timers);
        return;
      }
      const pressed = await pressMarkedTarget({
        view,
        target,
        selector,
        options,
        timers: this.host.timers,
        pressId,
        retry: attempt + 1 < PRESS_REMOUNT_LIMIT,
      });
      if (pressed) return;
    }
    throw new UiTestError(
      `node ${formatTestIdPath(this.path)} tap: the marked control kept remounting`
    );
  }

  async tapAt(position: TapPosition, options?: GestureOptions): Promise<void> {
    await this.waitVisible();
    await this.scrollIntoView();
    const box = await this.requireBox();
    const x = box.x + box.width * position.xRatio;
    const y = box.y + box.height * position.yRatio;
    await nativeClick(await this.view(), { x, y }, options?.button);
  }

  async drag(
    from: TapPosition,
    to: TapPosition,
    options?: GestureOptions
  ): Promise<void> {
    await this.waitVisible();
    await this.scrollIntoView();
    const box = await this.requireBox();
    const point = (p: TapPosition) => ({
      x: box.x + box.width * p.xRatio,
      y: box.y + box.height * p.yRatio,
    });
    const start = point(from);
    const end = point(to);
    const mid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
    const secondary = options?.button === 'secondary';
    await (await this.view()).evaluate(
      `(${DISPATCH_DRAG})(${embedInScript({ start, mid, end, secondary })})`
    );
  }

  async layout(): Promise<ElementLayout | null> {
    const sel = selectorLiteral(this.path);
    const box = await (await this.view()).evaluate(
      `(function(){ const el = ${firstVisibleExpr(sel)}; if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()`
    );
    if (box === null || typeof box !== 'object') return null;
    if (!isElementLayout(box))
      throw new UiTestError(
        'Bun.WebView: element layout has an unexpected shape'
      );
    return box;
  }

  async input(text: string, options?: UiWaitOptions): Promise<void> {
    await this.waitVisible(options);
    const sel = selectorLiteral(this.path);
    const value = embedInScript(text);
    await (await this.view()).evaluate(
      `(function(){ const el = ${textFieldExpr(sel)}; if (!el) return; el.focus(); el.value = el.type === 'range' ? ${value} : el.value + ${value}; el.dispatchEvent(new Event('input', { bubbles: true })); })()`
    );
  }

  async clear(): Promise<void> {
    const sel = selectorLiteral(this.path);
    await (await this.view()).evaluate(
      `(function(){ const el = ${textFieldExpr(sel)}; if (!el) return; el.focus(); el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); })()`
    );
  }

  async selectFile(file: {
    readonly name: string;
    readonly bytes: readonly number[];
  }): Promise<void> {
    await this.waitVisible();
    const sel = selectorLiteral(this.path);
    await (await this.view()).evaluate(
      `(function(){ const root = ${firstVisibleExpr(sel)}; const input = root?.matches('input[type="file"]') ? root : root?.querySelector('input[type="file"]'); if (!input) throw new Error('File input not found'); const file = ${embedInScript(file)}; const data = new DataTransfer(); data.items.add(new File([new Uint8Array(file.bytes)], file.name)); input.files = data.files; input.dispatchEvent(new Event('change', { bubbles: true })); })()`
    );
  }

  async key(key: DriverKey, phase?: KeyPhase): Promise<void> {
    await pressBrowserKey(
      await this.view(),
      DRIVER_KEY_TO_DOM[key],
      cssPath(this.path),
      phase
    );
  }

  async scroll(direction: ScrollDirection, amount = 100): Promise<void> {
    const delta = scrollDelta(direction, amount);
    const sel = selectorLiteral(this.path);
    await (await this.view()).evaluate(
      `(function(){ ${FIND_SCROLLER} const el = ${firstVisibleExpr(sel)}; if (!el) return; const target = findScroller(el); target.scrollBy(${delta.x}, ${delta.y}); })()`
    );
  }

  private async checkWaitCondition(
    state: WaitState | WaitTextCondition,
    options?: DriverWaitOptions
  ): Promise<boolean> {
    if (
      (state === 'visible' || state === 'hidden') &&
      options?.visibleOr !== undefined
    ) {
      const parent = this.path.slice(0, -1);
      const selectors = [
        this.path,
        ...options.visibleOr.map((id) => [...parent, id]),
      ].map(cssPath);
      const view = await this.host.resolveView(selectors.join(', '));
      return (
        (await view.evaluate(
          visibilityScript(selectors, state, this.host.drawnBoxes === true)
        )) === true
      );
    }
    if (isWaitTextCondition(state)) {
      const text = await this.text().catch(() => null);
      return waitTextMatches(
        state.exact === false ? text : (text?.trim() ?? null),
        state
      );
    }
    const visible = await this.isVisible();
    if (state !== 'enabled') return state === 'visible' ? visible : !visible;
    if (!visible) return false;
    const sel = selectorLiteral(this.path);
    const enabled = await (await this.view()).evaluate(
      `(function(){ const el = ${firstVisibleExpr(sel)}; return el !== null && (${controlIsEnabled.toString()})(el.getAttribute('disabled'), el.getAttribute('aria-disabled')); })()`
    );
    return enabled === true;
  }

  async wait(
    state: WaitState | WaitTextCondition,
    options?: DriverWaitOptions
  ): Promise<void> {
    const timeoutMs = options?.timeoutMs ?? 5_000;
    const description =
      options?.description ??
      `${formatTestIdPath(this.path)} wait ${JSON.stringify(state)}`;
    try {
      await waitUntil(() => this.checkWaitCondition(state, options), {
        timeoutMs,
        description,
        now: this.host.clock ? this.host.clock.now : wallClock.now,
        timers: this.host.clock ? this.host.timers : wallTimers,
      });
    } catch (err) {
      if (err instanceof TimeoutError) throw err;
      throw new TimeoutError(description, timeoutMs, { cause: err });
    }
  }

  async isVisible(): Promise<boolean> {
    const expression = visibilityScript(
      [cssPath(this.path)],
      'visible',
      this.host.drawnBoxes === true
    );
    if (this.host.readVisibility) return this.host.readVisibility(expression);
    return (await (await this.view()).evaluate(expression)) === true;
  }

  async text(): Promise<string | null> {
    const sel = selectorLiteral(this.path);
    const result = await (await this.view()).evaluate(
      `(function(){ const el = ${firstVisibleExpr(sel)}; if (!el) return ${embedInScript(ELEMENT_NOT_FOUND_SENTINEL)}; if (${IS_TEXT_FIELD}) return el.value; const fields = el.querySelectorAll('input, textarea'); if (fields.length === 1) return fields[0].value; const shown = (${VISIBLE_TEXT})(el).replace(/\\s+/g, ' ').trim(); if (shown.length > 0) return shown; const label = el.getAttribute('aria-label'); return label !== null && label.length > 0 ? label : null; })()`
    );
    if (result === ELEMENT_NOT_FOUND_SENTINEL) {
      throw new ElementNotFoundError(formatTestIdPath(this.path));
    }
    if (result === null) return null;
    return typeof result === 'string' ? result : String(result);
  }

  async attribute(name: string): Promise<string | null> {
    const sel = selectorLiteral(this.path);
    const result = await (await this.view()).evaluate(
      `(function(){ const el = ${firstVisibleExpr(sel)}; return el?.getAttribute(${embedInScript(name)}) ?? null; })()`
    );
    return typeof result === 'string' ? result : null;
  }

  private async view() {
    return await this.host.resolveView(cssPath(this.path));
  }

  private async scrollIntoView(): Promise<void> {
    const selector = selectorLiteral(this.path);
    await (await this.view()).evaluate(
      `(function(){ const el = ${firstVisibleExpr(selector)}; el?.scrollIntoView({ block: 'center', inline: 'center' }); })()`
    );
  }

  private async waitVisible(options?: UiWaitOptions): Promise<void> {
    await this.wait(
      'visible',
      options?.timeoutMs !== undefined
        ? { timeoutMs: options.timeoutMs }
        : undefined
    );
  }

  private async requireBox(): Promise<ElementLayout> {
    const box = await this.layout();
    if (box === null) {
      throw new ElementNotFoundError(
        formatTestIdPath(this.path),
        'no bounding box'
      );
    }
    return box;
  }
}

function scrollDelta(
  direction: ScrollDirection,
  amount: number
): { x: number; y: number } {
  switch (direction) {
    case 'down':
      return { x: 0, y: amount };
    case 'up':
      return { x: 0, y: -amount };
    case 'right':
      return { x: amount, y: 0 };
    case 'left':
      return { x: -amount, y: 0 };
  }
}
