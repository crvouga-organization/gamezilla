import { assert } from '@platform/assert-shared/singleton';
import { createReminder, type Reminder } from '@platform/clock-shared/reminder';
import type { Timers } from '@platform/clock-shared/types';
import type { UnsavedStore } from '@platform/room-shared/unsaved';
import { RoomMissesEntriesError } from './room-misses-entries-error';

export const PLAYERS_WAIT_MS = 10_000;
export const JUDGES_WAIT_MS = 10 * 60_000;

type MissingEntriesPorts = {
  readonly store: UnsavedStore | undefined;
  readonly topic: string;
  readonly keepers: () => readonly string[];
  readonly now: () => number;
  readonly timers: Timers | undefined;
  readonly outOfPatience: () => void;
};

export class MissingEntries {
  private since: number | null = null;
  private readonly back = new Set<string>();
  private readonly waiting = new Set<() => void>();
  private readonly patience: Reminder | null;

  constructor(private readonly ports: MissingEntriesPorts) {
    assert.nonEmptyString(ports.topic, 'entries are missing in some room');
    this.patience =
      ports.timers === undefined
        ? null
        : createReminder(ports.timers, ports.outOfPatience);
  }

  get areExpected(): boolean {
    return this.since !== null;
  }

  async look(): Promise<void> {
    const { now, store, topic } = this.ports;
    const since = (await store?.missingSince(topic, now())) ?? null;
    assert.ok(since === null || since <= now(), 'entries went missing before');
    this.since = since;
    if (since !== null) return;
    this.back.clear();
    this.patience?.clear();
    for (const proceed of this.waiting) proceed();
    this.waiting.clear();
  }

  hear(
    person: string,
    { keepsEntries }: { readonly keepsEntries: boolean }
  ): { readonly isEverythingBack: boolean } {
    assert.nonEmptyString(person, 'somebody came back');
    const keepers = this.ports.keepers();
    const isKeeper = keepers.length === 0 || keepers.includes(person);
    if (!this.areExpected || !isKeeper) return { isEverythingBack: false };
    if (keepsEntries) this.back.add(person);
    this.patience?.setIn(PLAYERS_WAIT_MS);
    return { isEverythingBack: keepers.every((one) => this.back.has(one)) };
  }

  untilBack(): Promise<void> {
    if (!this.areExpected) return Promise.resolve();
    return new Promise((proceed) => {
      this.waiting.add(proceed);
    });
  }

  async untilJudgeable(): Promise<void> {
    if (this.patience?.isSet() === true) return this.untilBack();
    const { now, topic } = this.ports;
    if (this.since !== null && now() - this.since < JUDGES_WAIT_MS)
      throw new RoomMissesEntriesError(topic);
  }
}
