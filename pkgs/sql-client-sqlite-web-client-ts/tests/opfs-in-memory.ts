import { dirname, join } from 'node:path';
import type sqlite3InitModule from '@sqlite.org/sqlite-wasm';

type MemoryFile = ReturnType<typeof memoryFile>;
type MemoryEntry = MemoryFile | MemoryDirectory;

export type MemoryOpfs = {
  readonly sqlite3: Awaited<ReturnType<typeof sqlite3InitModule>>;
  readonly flushes: () => number;
  readonly uninstall: () => void;
};

function bytesOf(buffer: ArrayBufferView): Uint8Array {
  return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
}

function memoryFile(name: string) {
  let bytes = new Uint8Array(0);
  let flushes = 0;
  const resize = (size: number) => {
    const next = new Uint8Array(size);
    next.set(bytes.subarray(0, size));
    bytes = next;
  };
  const access = {
    read(into: ArrayBufferView, options?: { readonly at?: number }) {
      const at = options?.at ?? 0;
      const found = bytes.subarray(at, at + into.byteLength);
      bytesOf(into).set(found);
      return found.byteLength;
    },
    write(from: ArrayBufferView, options?: { readonly at?: number }) {
      const at = options?.at ?? 0;
      const end = at + from.byteLength;
      if (end > bytes.length) resize(end);
      bytes.set(bytesOf(from), at);
      return from.byteLength;
    },
    flush() {
      flushes += 1;
    },
    truncate: resize,
    getSize: () => bytes.length,
    close() {},
  };
  return {
    kind: 'file' as const,
    name,
    flushes: () => flushes,
    createSyncAccessHandle: () => Promise.resolve(access),
  };
}

class MemoryDirectory {
  readonly kind = 'directory';
  private readonly children = new Map<string, MemoryEntry>();

  constructor(readonly name: string) {}

  private child(
    name: string,
    create: boolean | undefined,
    make: () => MemoryEntry
  ): Promise<MemoryEntry> {
    const existing = this.children.get(name);
    if (existing !== undefined) return Promise.resolve(existing);
    if (!create) return Promise.reject(new DOMException(name, 'NotFoundError'));
    const made = make();
    this.children.set(name, made);
    return Promise.resolve(made);
  }

  getDirectoryHandle(name: string, options?: { readonly create?: boolean }) {
    return this.child(name, options?.create, () => new MemoryDirectory(name));
  }

  getFileHandle(name: string, options?: { readonly create?: boolean }) {
    return this.child(name, options?.create, () => memoryFile(name));
  }

  removeEntry(name: string): Promise<void> {
    this.children.delete(name);
    return Promise.resolve();
  }

  flushes(): number {
    let sum = 0;
    for (const entry of this.children.values()) sum += entry.flushes();
    return sum;
  }

  async *values(): AsyncGenerator<MemoryEntry> {
    yield* this.children.values();
  }

  async *entries(): AsyncGenerator<[string, MemoryEntry]> {
    yield* this.children.entries();
  }

  [Symbol.asyncIterator]() {
    return this.entries();
  }
}

function replaceProperty(
  target: object,
  name: string,
  value: unknown
): () => void {
  const before = Object.getOwnPropertyDescriptor(target, name);
  Object.defineProperty(target, name, { configurable: true, value });
  return () => {
    if (before) Object.defineProperty(target, name, before);
    else Reflect.deleteProperty(target, name);
  };
}

async function loadBrowserBuild(): Promise<MemoryOpfs['sqlite3']> {
  const nodeBuild = Bun.resolveSync('@sqlite.org/sqlite-wasm', import.meta.dir);
  const browserBuild: { readonly default: typeof sqlite3InitModule } =
    await import(join(dirname(nodeBuild), 'index.mjs'));
  return browserBuild.default();
}

export async function installMemoryOpfs(): Promise<MemoryOpfs> {
  const sqlite3 = await loadBrowserBuild();
  const root = new MemoryDirectory('');
  const fileHandle = { prototype: { createSyncAccessHandle: () => {} } };
  const restores = [
    replaceProperty(globalThis, 'FileSystemHandle', fileHandle),
    replaceProperty(globalThis, 'FileSystemDirectoryHandle', fileHandle),
    replaceProperty(globalThis, 'FileSystemFileHandle', fileHandle),
    replaceProperty(navigator, 'storage', {
      getDirectory: () => Promise.resolve(root),
    }),
  ];
  return {
    sqlite3,
    flushes: () => root.flushes(),
    uninstall: () => {
      for (const restore of restores) restore();
    },
  };
}
