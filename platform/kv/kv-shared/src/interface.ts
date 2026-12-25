import type { AttributeState } from '@platform/attribute-shared/attribute';
import type { Keyword } from '@platform/keyword-shared/keyword';

export type KvRecord = AttributeState;

export interface Kv {
  get(key: Keyword): Promise<KvRecord | null>;

  /** Consecutive coalescible snapshots may share the last write and its result. */
  put(key: Keyword, value: KvRecord, mode?: 'coalesce'): Promise<void>;

  zap(key: Keyword): Promise<void>;

  tx<T>(fn: (tx: Kv) => Promise<T>): Promise<T>;
}
