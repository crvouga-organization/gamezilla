import { assert } from '@platform/assert-shared/singleton';
import { PackedRows } from './packed-rows';
import type {
  DurableObjectKvStorage,
  DurableObjectKvTransaction,
} from './types';

export class PackedStorage extends PackedRows {
  constructor(
    private readonly storage: DurableObjectKvStorage,
    packFrom?: number
  ) {
    super(storage, packFrom);
    assert.defined(storage.transaction, 'packed rows are stored together');
  }

  transaction<T>(
    body: (tx: DurableObjectKvTransaction) => Promise<T>
  ): Promise<T> {
    return this.storage.transaction((tx) =>
      body(new PackedRows(tx, this.packFrom))
    );
  }

  async deleteAllOf(prefix: string): Promise<void> {
    assert.nonEmptyString(prefix, 'deleteAllOf prefix must be non-empty');
    const first = await this.storage.list({ limit: 1 });
    if (first.size === 0) {
      if (
        this.storage.getAlarm !== undefined &&
        (await this.storage.getAlarm()) !== null
      ) {
        await this.storage.deleteAlarm?.();
      }
      return;
    }
    const last = await this.storage.list({ limit: 1, reverse: true });
    assert.ok(
      [...first.keys(), ...last.keys()].every((key) => key.startsWith(prefix)),
      'a room that forgets everything has its storage to itself'
    );
    await this.storage.deleteAll();
  }
}
