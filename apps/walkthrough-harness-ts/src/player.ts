import type { Actor, Step } from '@pkgs/experience-harness-ts/contracts';
import { expect, type Page } from '@playwright/test';

type Session = {
  time: () => number;
  stack: { web: string };
  readonly current: Step;
};

import { browserDriver } from './driver';
export class Player {
  readonly ui;
  readonly handle;
  constructor(
    readonly meta: Actor,
    readonly page: Page,
    readonly director: Session
  ) {
    this.ui = browserDriver(page, director.stack.web);
    this.handle = meta.name.toLowerCase() + '_play';
  }
  get id() {
    return this.meta.id;
  }
  get email() {
    return this.handle + '@example.test';
  }
  loc(id: string) {
    return this.page.getByTestId(id);
  }
  async hit(...ids: string[]) {
    for (const id of ids) await this.loc(id).filter({ visible: true }).click();
  }
  async see(id: string, text?: string) {
    await this.verify(
      id + (text ? ' contains ' + text : ' visible'),
      async () => {
        const el = this.loc(id);
        await expect(el).toBeVisible({ timeout: 15000 });
        if (text) await expect(el).toContainText(text, { timeout: 12000 });
        return (await el.innerText()).trim().slice(0, 100) || 'Visible';
      }
    );
  }
  async absent(id: string) {
    await this.verify(id + ' hidden', async () => {
      await expect(this.loc(id)).toBeHidden();
      return 'Hidden';
    });
  }
  async verify(expected: string, read: () => Promise<string>) {
    const d = this.director;
    try {
      const observed = await read();
      d.current.checks.push({
        actor: this.id,
        expected,
        observed: redact(observed),
        passed: true,
        at: d.time(),
      });
    } catch (e) {
      d.current.checks.push({
        actor: this.id,
        expected,
        observed: redact(String(e)),
        passed: false,
        at: d.time(),
      });
      throw e;
    }
  }
  async goto(path: string) {
    const dest = new URL(path, this.director.stack.web);
    if (dest.origin !== this.director.stack.web)
      throw Error('Nonlocal navigation');
    await this.page.goto(dest.href, { waitUntil: 'domcontentloaded' });
  }
}
export function redact(message: string) {
  return message
    .replace(/\x1b\[[\d;]*m/g, '')
    .replace(/(https?:\/\/[^\s?#'"]+)[?#][^\s'"]*/g, '$1')
    .replace(
      /(authorization|bearer|token|cookie|password|secret)[:=\s]+[^\s]+/gi,
      '$1 [redacted]'
    )
    .replace(/[\w-]{48,}/g, '[redacted]')
    .slice(0, 650);
}
