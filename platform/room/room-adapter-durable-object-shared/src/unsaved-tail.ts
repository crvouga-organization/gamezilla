import { assert } from '@platform/assert-shared/singleton';
import { plainDeepEqual } from '@platform/room-shared/plain-deep-equal';
import {
  MAX_UNSAVED_ENTRIES,
  type ReturnedEntries,
  unsavedText,
} from '@platform/room-shared/unsaved';
import {
  lateKeyOf,
  moreMayFollow,
  type StoredEventRow,
  type StoredLogEntry,
  storedRowLastSeq,
  stripStoredCid,
} from './event-rows';
import { isSealOf, sealOf } from './seal';

export type HeldEntries = {
  readonly after: number;
  readonly entries: readonly StoredLogEntry[];
};

export type EntryHolders = {
  readonly hold: (held: HeldEntries) => boolean;
  readonly holdAny?: (held: HeldEntries) => boolean;
  readonly release: () => void;
  readonly held: () => HeldEntries | null;
};

export type TailOptions = {
  readonly holders: EntryHolders;
  readonly createKey: () => string;
};

export type Beyond =
  | { readonly outcome: 'known' | 'refused' }
  | {
      readonly outcome: 'restored';
      readonly entries: readonly StoredLogEntry[];
      readonly key: string;
    };

function followsOn(
  own: readonly StoredLogEntry[],
  returned: ReturnedEntries
): boolean {
  return own
    .slice(0, returned.entries.length)
    .every((stored, at) =>
      plainDeepEqual(stripStoredCid(stored).entry, returned.entries[at])
    );
}

export class UnsavedTail {
  private waiting: readonly StoredLogEntry[] = [];
  private key: string | null = null;
  private lateKey: string | null = null;
  private missing = false;

  constructor(private readonly options: TailOptions | undefined) {}

  get entries(): readonly StoredLogEntry[] {
    return this.waiting;
  }

  get isMissing(): boolean {
    return this.missing;
  }

  get mayGrow(): boolean {
    return this.key !== null && !this.missing;
  }

  get hasSealKey(): boolean {
    return this.key !== null;
  }

  get canTakeBack(): boolean {
    return (this.missing && this.key !== null) || this.lateKey !== null;
  }

  holdOpening(entries: readonly StoredLogEntry[]): boolean {
    if (this.options === undefined || entries.length === 0) return false;
    const hold = this.options.holders.holdAny ?? this.options.holders.hold;
    return hold({ after: 0, entries });
  }

  heldOpening(): readonly StoredLogEntry[] {
    const held = this.options?.holders.held() ?? null;
    return held !== null && held.after === 0 && held.entries.length > 0
      ? held.entries
      : [];
  }

  releaseHolders(): void {
    this.options?.holders.release();
  }

  wakeAfter(last: StoredEventRow | null): void {
    assert.equals(this.waiting.length, 0, 'a room wakes up without a memory');
    this.key = moreMayFollow(last);
    this.lateKey = this.key === null ? lateKeyOf(last) : null;
    if (last === null || this.key === null) return;
    const held = this.options?.holders.held() ?? null;
    this.missing = held?.after !== storedRowLastSeq(last);
    if (!this.missing) this.waiting = held?.entries ?? [];
  }

  keep(added: readonly StoredLogEntry[]): boolean {
    const [first] = added;
    assert.defined(first, 'a room keeps at least one entry');
    if (this.options === undefined || this.key === null) return false;
    const entries = [...this.waiting, ...added];
    if (entries.length > MAX_UNSAVED_ENTRIES) return false;
    const after = (this.waiting[0] ?? first).seq - 1;
    if (!this.options.holders.hold({ after, entries })) return false;
    this.waiting = entries;
    return true;
  }

  keyFor(mayWait: boolean): string | null {
    if (!mayWait || this.options === undefined) return null;
    return this.key ?? this.options.createKey();
  }

  saved(
    through: number,
    key: string | null,
    lateKey: string | null = null
  ): boolean {
    assert.nonNegativeInteger(through, 'a room log is saved up to an entry');
    assert.ok(
      key === null || lateKey === null,
      'active and late seal keys cannot coexist'
    );
    const holders = this.options?.holders;
    if (key === null && this.key !== null) holders?.release();
    this.waiting = [];
    this.key = key;
    this.lateKey = lateKey;
    this.missing = false;
    return (
      key === null || holders?.hold({ after: through, entries: [] }) === true
    );
  }

  returned(through: number): void {
    assert.ok(
      this.canTakeBack,
      'only missing or late-sealed entries are brought back'
    );
    assert.positive(through, 'brought back entries end at a number');
    this.waiting = [];
  }

  async sealed(topic: string): Promise<ReturnedEntries | null> {
    const [first] = this.waiting;
    if (first === undefined || this.key === null) return null;
    const waiting = this.waiting.map(stripStoredCid);
    const unsaved = {
      after: first.seq - 1,
      ids: waiting.map(({ commandId }) => commandId ?? ''),
      entries: waiting.map(({ entry }) => entry),
    };
    const seal = await sealOf(unsavedText(topic, unsaved), this.key);
    return { ...unsaved, seal };
  }

  async beyond(
    topic: string,
    own: readonly StoredLogEntry[],
    returned: ReturnedEntries
  ): Promise<Beyond> {
    if (!followsOn(own, returned)) return { outcome: 'refused' };
    const entries = returned.entries
      .map((entry, at) => ({ ...entry, _cid: returned.ids[at] ?? '' }))
      .slice(own.length);
    if (entries.length === 0) return { outcome: 'known' };
    const key = this.missing ? this.key : this.lateKey;
    if (key === null) return { outcome: 'refused' };
    const text = unsavedText(topic, returned);
    return (await isSealOf(text, returned.seal, key))
      ? { outcome: 'restored', entries, key }
      : { outcome: 'refused' };
  }
}
