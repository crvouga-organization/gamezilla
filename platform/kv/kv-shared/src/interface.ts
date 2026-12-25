import type { AttributeState } from '@platform/attribute-shared/attribute';
import type { Keyword } from '@platform/keyword-shared/keyword';

export type KvRecord = AttributeState;

export interface Kv {
  get(key: Keyword): Promise<KvRecord | null>;

  put(key: Keyword, value: KvRecord): Promise<void>;

  zap(key: Keyword): Promise<void>;

  tx<T>(fn: (tx: Kv) => Promise<T>): Promise<T>;
}
