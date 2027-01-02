import type { AttributeState } from '@platform/attribute-shared/attribute';
import type { Keyword } from '@platform/keyword-shared/keyword';

export type KvRecord = AttributeState;

export interface Kv {
  get(key: Keyword): Promise<KvRecord | null>;

  peek?(key: Keyword): KvRecord | null | undefined;

  put(key: Keyword, value: KvRecord, mode?: 'coalesce'): Promise<void>;

  zap(key: Keyword): Promise<void>;

  tx<T>(fn: (tx: Kv) => Promise<T>): Promise<T>;

  sizes?(): ReadonlyMap<string, number>;

  onChangeElsewhere?(key: Keyword, hear: () => void): () => void;
}
