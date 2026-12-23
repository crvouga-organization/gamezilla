import type {
  DurableObjectKvStorage,
  DurableObjectKvTransaction,
} from '@pkgs/room-adapter-durable-object-shared-ts/types';

export class MemoryKv implements DurableObjectKvStorage {
  values = new Map<string, unknown>([]);
  interruptAfterEventWrite = false;
  interruptAfterTransaction = false;
  failPutNumber: number | null = null;
  puts = 0;

  async get<T>(key: string): Promise<T | undefined>;
  get(key: string): Promise<unknown> {
    return new Promise<unknown>((resolve) => {
      resolve(this.values.get(key));
    });
  }

  put(key: string, value: unknown): Promise<void>;
  put(entries: Record<string, unknown>): Promise<void>;
  put(key: string | Record<string, unknown>, value?: unknown): Promise<void> {
    this.puts++;
    if (this.puts === this.failPutNumber) {
      return Promise.reject(new Error('interrupted write'));
    }
    const entries = typeof key === 'string' ? { [key]: value } : key;
    for (const [name, item] of Object.entries(entries))
      this.values.set(name, item);
    if (
      this.interruptAfterEventWrite &&
      Object.keys(entries).some((name) => name.includes('.e.'))
    ) {
      this.interruptAfterEventWrite = false;
      return Promise.reject(new Error('stopped after event write'));
    }
    return Promise.resolve();
  }

  delete(key: string): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      resolve(this.values.delete(key));
    });
  }

  async list<T>(options?: {
    prefix?: string;
    startAfter?: string;
    reverse?: boolean;
    limit?: number;
  }): Promise<Map<string, T>>;
  list(options?: {
    prefix?: string;
    startAfter?: string;
    reverse?: boolean;
    limit?: number;
  }): Promise<Map<string, unknown>> {
    return new Promise<Map<string, unknown>>((resolve) => {
      const ordered = [...this.values]
        .filter(
          ([key]) =>
            (options?.prefix === undefined || key.startsWith(options.prefix)) &&
            (options?.startAfter === undefined || key > options.startAfter)
        )
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
      if (options?.reverse === true) ordered.reverse();
      resolve(
        new Map(
          options?.limit === undefined
            ? ordered
            : ordered.slice(0, options.limit)
        )
      );
    });
  }

  async transaction<T>(
    body: (tx: DurableObjectKvTransaction) => Promise<T>
  ): Promise<T> {
    const saved = new Map(this.values);
    let result: T;
    try {
      result = await body(this);
    } catch (error) {
      this.values = saved;
      throw error;
    }
    if (this.interruptAfterTransaction) {
      this.interruptAfterTransaction = false;
      throw new Error('stopped after transaction committed');
    }
    return result;
  }
}
