export interface StoredObject {
  readonly body: ReadableStream<Uint8Array>;
  readonly contentType: string;
  readonly size: number;
}

export interface ObjectStore {
  get(key: string): Promise<StoredObject | null>;

  /** Current payload length, or null if missing. Use objectSize for the fallback. */
  size?(key: string): Promise<number | null>;

  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;

  head(key: string): Promise<boolean>;

  delete(key: string): Promise<void>;

  deleteMany(keys: readonly string[]): Promise<void>;

  getUri(key: string): Promise<string | null>;

  /** Browser stores can stop enumeration when their owner is disposed. */
  listKeys(prefix?: string, signal?: AbortSignal): Promise<readonly string[]>;

  withPrefix(prefix: string): ObjectStore;
}
