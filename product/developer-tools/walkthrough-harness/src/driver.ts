import type {
  Driver,
  DriverNode,
  TapPosition,
} from '@platform/ui-testing-shared/driver';
import { DRIVER_KEY_TO_DOM } from '@platform/ui-testing-shared/keys';
import { expect, type Locator, type Page } from '@playwright/test';
import type { Actor, Step } from '@product/experience-harness/contracts';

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
async function hiddenOr(
  page: Page,
  loc: Locator,
  ids: readonly string[],
  timeout: number
) {
  const alternatives = ids.map((id) =>
    page.getByTestId(id).filter({ visible: true }).first()
  );
  await expect
    .poll(
      async () =>
        (await loc.isHidden()) ||
        (
          await Promise.all(alternatives.map((other) => other.isVisible()))
        ).some(Boolean),
      { timeout }
    )
    .toBe(true);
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
      else if (state === 'hidden' && o?.visibleOr?.length) {
        await hiddenOr(page, loc, o.visibleOr, timeout);
      } else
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
function browserDriver(page: Page, origin: string): Driver {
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

type Session = {
  time: () => number;
  stack: { web: string };
  readonly current: Step;
};

function record(d: Session, actor: string) {
  return async function verify(expected: string, read: () => Promise<string>) {
    try {
      const observed = await read();
      d.current.checks.push({
        actor,
        expected,
        observed: redact(observed),
        passed: true,
        at: d.time(),
      });
    } catch (e) {
      d.current.checks.push({
        actor,
        expected,
        observed: redact(String(e)),
        passed: false,
        at: d.time(),
      });
      throw e;
    }
  };
}
async function takeAddress(page: Page): Promise<string> {
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.waitForTimeout(1000);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  return page.url();
}
export type Player = ReturnType<typeof createPlayer>;
export function createPlayer(meta: Actor, page: Page, director: Session) {
  const handle = meta.name.toLowerCase() + '_play';
  const loc = (id: string) => page.getByTestId(id);
  const verify = record(director, meta.id);
  return {
    meta,
    page,
    id: meta.id,
    handle,
    email: handle + '@example.test',
    loc,
    verify,
    ui: browserDriver(page, director.stack.web),
    async hit(...ids: string[]) {
      for (const id of ids) await loc(id).filter({ visible: true }).click();
    },
    async see(id: string, text?: string) {
      await verify(id + (text ? ' contains ' + text : ' visible'), async () => {
        const el = loc(id).filter({ visible: true });
        await expect(el).toBeVisible({ timeout: 15000 });
        if (text) await expect(el).toContainText(text, { timeout: 12000 });
        const value = await el.evaluate((node) =>
          node instanceof HTMLElement ? node.innerText : node.textContent
        );
        return value?.trim().slice(0, 100) || 'Visible';
      });
    },
    async attribute(id: string, key: string, value: string) {
      await verify(id + ' ' + key + ' is ' + value, async () => {
        await expect(loc(id)).toHaveAttribute(key, value, { timeout: 12000 });
        return value;
      });
    },
    async reveal(id: string) {
      const el = loc(id);
      await verify(id + ' in viewport', async () => {
        await expect(async () => {
          await el.scrollIntoViewIfNeeded({ timeout: 1500 });
          await expect(el).toBeInViewport({ ratio: 0.8, timeout: 1500 });
        }).toPass({ timeout: 10000 });
        return 'Visible in viewport';
      });
    },
    async absent(id: string) {
      await verify(id + ' hidden', async () => {
        await expect(loc(id)).toBeHidden();
        return 'Hidden';
      });
    },
    takeAddress: () => takeAddress(page),
    async goto(path: string) {
      const dest = new URL(path, director.stack.web);
      if (dest.origin !== director.stack.web)
        throw Error('Nonlocal navigation');
      await page.goto(dest.href, { waitUntil: 'domcontentloaded' });
    },
  };
}
export function redact(message: string) {
  return message
    .replace(/\x1b\[[\d;]*m/g, '')
    .replace(/\\["']/g, '"')
    .replace(
      /(["'](?:authorization|bearer|[\w-]*token|cookie|password|secret)["']\s*:\s*)["'][^"'\r\n]*/gi,
      '$1"[redacted]'
    )
    .replace(/(https?:\/\/[^\s?#'"]+)[?#][^\s'"]*/g, '$1')
    .replace(
      /(authorization|bearer|token|cookie|password|secret)[:=\s]+[^\s]+/gi,
      '$1 [redacted]'
    )
    .replace(/[\w-]{48,}/g, '[redacted]')
    .slice(0, 650);
}
