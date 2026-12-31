import { assert } from '@platform/assert-shared/singleton';
import { createReminder, type Reminder } from '@platform/clock-shared/reminder';
import type { Timers } from '@platform/clock-shared/types';
import {
  emitTamperRefusal,
  type RoomTamperSink,
} from '@platform/room-shared/room-server-types';
import type { TakenBack, UnsavedStore } from '@platform/room-shared/unsaved';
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
  readonly onTamper?: RoomTamperSink;
};

export class MissingEntries {
  private since: number | null = null;
  private patienceArmed = false;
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
    this.patienceArmed = false;
    for (const proceed of this.waiting) proceed();
    this.waiting.clear();
  }

  hear(
    person: string,
    {
      keepsEntries,
      returned,
    }: {
      readonly keepsEntries: boolean;
      readonly returned?: TakenBack | null;
    }
  ): { readonly isEverythingBack: boolean } {
    assert.nonEmptyString(person, 'somebody came back');
    const keepers = this.ports.keepers();
    const isKeeper = keepers.length === 0 || keepers.includes(person);
    if (!this.areExpected || !isKeeper) return { isEverythingBack: false };
    const validated =
      keepsEntries && (returned === 'restored' || returned === 'known');
    if (validated) this.back.add(person);
    else this.recordUnvalidated(keepsEntries, returned);
    this.armPatienceOnce(validated);
    return { isEverythingBack: keepers.every((one) => this.back.has(one)) };
  }

  private recordUnvalidated(
    keepsEntries: boolean,
    returned: TakenBack | null | undefined
  ): void {
    if (!keepsEntries) return;
    if (returned === 'refused')
      emitTamperRefusal(
        {
          code: 'missing_entries_refused_return',
          layer: 'room-server',
          reason: 'keeper returned invalid or forged unsaved entries',
        },
        this.ports.onTamper
      );
    else if (returned == null)
      emitTamperRefusal(
        {
          code: 'missing_entries_unvalidated_return',
          layer: 'room-server',
          reason: 'keeper synced without returning unsaved entries',
        },
        this.ports.onTamper
      );
  }

  private armPatienceOnce(validated: boolean): void {
    assert.nonEmptyString(this.ports.topic, 'missing entries require a topic');
    if (!validated) return;
    if (this.patienceArmed) {
      emitTamperRefusal(
        {
          code: 'missing_entries_patience_already_armed',
          layer: 'room-server',
          reason: 'patience timer already armed; ignoring reset attempt',
        },
        this.ports.onTamper
      );
      return;
    }
    const remaining =
      this.since === null
        ? PLAYERS_WAIT_MS
        : Math.max(
            0,
            Math.min(
              PLAYERS_WAIT_MS,
              this.since + JUDGES_WAIT_MS - this.ports.now()
            )
          );
    this.patienceArmed = true;
    this.patience?.setIn(remaining);
  }

  untilBack(): Promise<void> {
    if (!this.areExpected) return Promise.resolve();
    return new Promise((proceed) => {
      this.waiting.add(proceed);
    });
  }

  async untilJudgeable(): Promise<void> {
    const { now, topic } = this.ports;
    assert.nonEmptyString(topic, 'missing entries require a topic');
    if (this.since !== null && now() - this.since < JUDGES_WAIT_MS) {
      if (this.patience?.isSet() === true) return this.untilBack();
      throw new RoomMissesEntriesError(topic);
    }
    this.patience?.clear();
    this.patienceArmed = false;
  }
}
