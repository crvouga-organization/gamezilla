import type {
  Driver,
  DriverNode,
  TapPosition,
} from '@pkgs/ui-testing-root-shared-ts/driver';
import { DRIVER_KEY_TO_DOM } from '@pkgs/ui-testing-root-shared-ts/keys';
import { expect, type Locator, type Page } from '@playwright/test';

type UiNode = Pick<DriverNode, 'tapAt' | 'drag' | 'key' | 'scroll'>;
function gestures(page: Page, loc: Locator): UiNode {
  const box = async () => {
    await loc.scrollIntoViewIfNeeded();
    const b = await loc.boundingBox();
    if (!b) throw Error('Missing board');
    return b;
  };
  const point = async (p: TapPosition) => {
    const b = await box();
    return { x: b.x + b.width * p.xRatio, y: b.y + b.height * p.yRatio };
  };
  return {
    async tapAt(p, opts) {
      const q = await point(p);
      await page.mouse.click(q.x, q.y, {
        button: opts?.button === 'secondary' ? 'right' : 'left',
      });
    },
    async drag(start, end) {
      const a = await point(start),
        b = await point(end);
      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
      await page.mouse.move(b.x, b.y, { steps: 8 });
      await page.mouse.up();
    },
    async key(k, phase) {
      const key = DRIVER_KEY_TO_DOM[k];
      if (!phase) return loc.press(key);
      await expect(loc).toBeFocused();
      await page.keyboard[phase === 'keydown' ? 'down' : 'up'](key);
    },
    async scroll(dir, n = 300) {
      await loc.hover();
      await page.mouse.wheel(
        dir === 'left' ? -n : dir === 'right' ? n : 0,
        dir === 'up' ? -n : dir === 'down' ? n : 0
      );
    },
  };
}
function observations(
  page: Page,
  loc: Locator
): Pick<DriverNode, 'wait' | 'expect' | 'text' | 'isVisible'> {
  const read = () =>
    loc.evaluate((el) =>
      el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
        ? el.value
        : (el.querySelector('input')?.value ?? el.textContent)
    );
  const text = async (
    expected: string,
    opts?: { exact?: boolean; timeoutMs?: number }
  ) => {
    const probe = expect.poll(read, { timeout: opts?.timeoutMs ?? 12000 });
    if (opts?.exact === false) await probe.toContain(expected);
    else await probe.toBe(expected);
  };
  return {
    async wait(state, o) {
      const timeout = o?.timeoutMs ?? 12000;
      if (typeof state === 'object') {
        const choices =
          typeof state.text === 'string' ? [state.text] : state.text;
        await expect
          .poll(
            async () => {
              const value = await read();
              return choices.some((s) =>
                state.exact === false ? value?.includes(s) : value === s
              );
            },
            { timeout }
          )
          .toBe(true);
      } else if (state === 'enabled')
        await expect(loc).toBeEnabled({ timeout });
      else
        await (o?.visibleOr ?? [])
          .reduce((l, id) => l.or(page.getByTestId(id)), loc)
          .filter(state === 'visible' ? { visible: true } : {})
          .first()
          .waitFor({ state, timeout });
    },
    expect: {
      visible: (o) =>
        loc.waitFor({ state: 'visible', timeout: o?.timeoutMs ?? 12000 }),
      hidden: (o) =>
        loc.waitFor({ state: 'hidden', timeout: o?.timeoutMs ?? 12000 }),
      text,
    },
    isVisible: () => loc.isVisible(),
    text: read,
  };
}
class BrowserNode {
  constructor(
    readonly page: Page,
    readonly loc: Locator
  ) {}
  get child(): DriverNode {
    const { page, loc } = this;
    const field = () =>
      loc
        .or(loc.locator('input,textarea'))
        .and(page.locator('input,textarea'))
        .first();
    return {
      ...gestures(page, loc),
      ...observations(page, loc),
      get: (id) => new BrowserNode(page, loc.getByTestId(id)).child,
      attribute: (key) => loc.getAttribute(key),
      tap: () => loc.click(),
      layout: () => loc.boundingBox(),
      input: (value) => field().fill(value),
      selectFile: (f) =>
        loc.setInputFiles({
          name: f.name,
          mimeType: 'application/octet-stream',
          buffer: Buffer.from(f.bytes),
        }),
      clear: () => field().clear(),
    };
  }
}
export function browserDriver(page: Page, origin: string): Driver {
  return {
    kind: 'playwright',
    launch: async () => {
      await page.goto(origin);
    },
    close: () => page.close(),
    get: (id) =>
      new BrowserNode(
        page,
        page.getByTestId(id).filter({ visible: true }).last()
      ).child,
    key: (k) => page.keyboard.press(DRIVER_KEY_TO_DOM[k]),
    snapshotHtml: () => page.content(),
    activate: () => page.bringToFront(),
  };
}
