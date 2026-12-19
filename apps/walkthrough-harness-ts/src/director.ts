// @io-wall-ok clock timers

import type {
  Diagnostic,
  Manifest,
  Step,
} from '@pkgs/experience-harness-ts/contracts';
import { type Player, redact } from './player';

export { Player, redact } from './player';

import type { Stack } from './environment';
import { saveResult } from './report';

export async function barrier<T>(tasks: Promise<T>[]) {
  const results = await Promise.allSettled(tasks);
  return results.map((r) => {
    if (r.status === 'rejected') throw r.reason;
    return r.value;
  });
}
export class Director {
  readonly players: Player[] = [];
  epoch = performance.now();
  constructor(
    readonly result: Manifest,
    readonly dir: string,
    readonly stack: Stack,
    readonly pace: number
  ) {}
  get current() {
    const step = this.result.timeline.at(-1);
    if (!step) throw Error('No active step');
    return step;
  }
  get all() {
    return this.players.map((p) => p.id).join('');
  }
  actor(id: string) {
    const p = this.players.find((a) => a.id === id);
    if (!p) throw Error('Unknown actor ' + id);
    return p;
  }
  time() {
    return Math.round(performance.now() - this.epoch) / 1000;
  }
  async together(ids: string, act: (p: Player) => Promise<void>) {
    await barrier(
      [...ids].map(async (id) => {
        try {
          await act(this.actor(id));
        } catch (e) {
          throw Error(id + ' · ' + redact(String(e)), { cause: e });
        }
      })
    );
  }
  report(kind: Diagnostic['kind'], actor: string, message: string) {
    const list = this.result.diagnostics;
    if (list.filter((d) => d.kind === kind && d.actor === actor).length < 30)
      list.push({
        actor,
        kind,
        step: this.result.timeline.at(-1)?.id ?? 'setup',
        at: this.time(),
        message: redact(message),
      });
  }
  save() {
    saveResult(this.dir, this.result);
  }
  async capture(s: Step) {
    await this.together(this.all, async (p) => {
      const stem = s.id + '-' + p.id;
      try {
        const at = this.time();
        const route = new URL(p.page.url()).pathname;
        const observed = redact(
          (await p.page.locator('body').innerText({ timeout: 2000 }))
            .replace(/\s+/g, ' ')
            .slice(0, 320)
        );
        await p.page.screenshot({
          path: this.dir + '/' + stem + '.jpg',
          type: 'jpeg',
          quality: 91,
          timeout: 6000,
        });
        const checks = s.checks.filter((c) => c.actor === p.id);
        s.shots.push({
          scenario: this.result.scenario.id,
          actor: p.id,
          step: s.id,
          at,
          route,
          image: stem + '.jpg',
          thumb: stem + '-sm.jpg',
          expected: checks.map((c) => c.expected).join(', ') || s.expected,
          observed,
          checks,
        });
      } catch (e) {
        this.report('capture', p.id, String(e));
      }
    });
    s.shots.sort((a, b) => a.actor.localeCompare(b.actor, 'en'));
  }
  async step(
    [id, chapter, active]: [id: string, chapter: string, active: string],
    action: string,
    expected: string,
    act: () => Promise<void>
  ) {
    if (this.result.timeline.some((s) => s.id === id))
      throw Error('Duplicate step ' + id);
    const s: Step = {
      id,
      chapter,
      active: [...active],
      action,
      expected,
      start: this.time(),
      checks: [],
      shots: [],
      end: 0,
      passed: false,
    };

    this.result.timeline.push(s);
    try {
      await act();
      if (!s.checks.length) throw Error('Step needs an observable assertion');
      s.passed = s.checks.every((c) => c.passed);
    } catch (e) {
      const actor = s.checks.find((c) => !c.passed)?.actor ?? active;
      this.report('assertion', actor, String(e));
      throw e;
    } finally {
      if (this.pace) await Bun.sleep(this.pace * 0.45);
      await this.capture(s);
      if (this.pace) await Bun.sleep(this.pace * 0.55);
      s.end = this.time();
      this.save();
    }
  }
}
