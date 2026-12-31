export interface StoredObject {
  readonly etag?: string;
  readonly body: ReadableStream<Uint8Array>;
  readonly contentType: string;
  readonly size: number;
}

export interface ObjectStore {
  get(key: string): Promise<StoredObject | null>;

  size?(key: string): Promise<number | null>;

  put(
    key: string,
    bytes: Uint8Array,
    contentType: string,
    expected?: string | null
  ): Promise<void>;

  head(key: string): Promise<boolean>;

  delete(key: string): Promise<void>;

  deleteMany(keys: readonly string[]): Promise<void>;

  getUri(key: string): Promise<string | null>;

  listKeys(prefix?: string, signal?: AbortSignal): Promise<readonly string[]>;

  withPrefix(prefix: string): ObjectStore;
}
