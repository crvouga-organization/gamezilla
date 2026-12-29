import { assert } from '@platform/assert-shared/singleton';
import { createReminder, type Reminder } from '@platform/clock-shared/reminder';
import type { Timers } from '@platform/clock-shared/types';

const TURNS_APART = 5;

type TurnsOptions = {
  readonly timers: Timers;
  readonly now: () => number;
  readonly random: () => number;
  readonly withinMs: () => number;
  readonly answeredAt: (scope: string) => number;
  readonly ask: (scopes: readonly string[]) => void;
};

export class Turns {
  private readonly dueAt = new Map<string, number>();
  private readonly nextTurn: Reminder;

  constructor(private readonly options: TurnsOptions) {
    assert.nonNegative(options.withinMs(), 'turns are taken within some time');
    this.nextTurn = createReminder(options.timers, () => this.askDue());
  }

  waits(scope: string): boolean {
    return this.dueAt.has(scope);
  }

  take(scopes: readonly string[]): void {
    const { answeredAt, ask, now, random, withinMs } = this.options;
    const crowdMs = withinMs();
    if (crowdMs <= 0) {
      ask(scopes);
      return;
    }
    const fresh = scopes.filter((scope) => !this.dueAt.has(scope));
    const dueAt = Math.max(
      now() + random() * crowdMs,
      ...fresh.map((scope) => answeredAt(scope) + TURNS_APART * crowdMs)
    );
    for (const scope of fresh) this.dueAt.set(scope, dueAt);
    this.wait();
  }

  forget(scopes: readonly string[]): void {
    for (const scope of scopes) this.dueAt.delete(scope);
  }

  stop(): void {
    this.dueAt.clear();
    this.nextTurn.clear();
  }

  private wait(): void {
    this.nextTurn.clear();
    if (this.dueAt.size === 0) return;
    const nextAt = Math.min(...this.dueAt.values());
    this.nextTurn.setIn(Math.max(0, nextAt - this.options.now()));
  }

  private askDue(): void {
    const nowMs = this.options.now();
    const due = [...this.dueAt].flatMap(([scope, at]) =>
      at <= nowMs ? [scope] : []
    );
    this.forget(due);
    this.wait();
    if (due.length > 0) this.options.ask(due);
  }
}
