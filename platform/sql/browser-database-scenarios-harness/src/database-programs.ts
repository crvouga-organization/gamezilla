import type { BrowserThread } from '@platform/browser-model-harness/browser-thread';
import type { WorkerPrograms } from '@platform/browser-model-harness/browser-workers';
import type { ProductScripts } from './product-scripts';

const MOST_SPARE = 8;

const STORAGE_CLASSES = {
  FileSystemDirectoryHandle: { prototype: {} },
  FileSystemFileHandle: { prototype: { createSyncAccessHandle: true } },
  FileSystemHandle: { prototype: {} },
};

const spareMemories: WebAssembly.Memory[] = [];

function memoryFor(thread: BrowserThread, how: WebAssembly.MemoryDescriptor) {
  const memory = spareMemories.pop() ?? new WebAssembly.Memory(how);
  const { byteLength } = memory.buffer;
  thread.onEnd(() => {
    const hasGrown = memory.buffer.byteLength > byteLength;
    if (hasGrown || spareMemories.length >= MOST_SPARE) return;
    new Uint8Array(memory.buffer, 0, byteLength).fill(0);
    spareMemories.push(memory);
  });
  return memory;
}

function assemblyFor(
  { database }: ProductScripts,
  thread: BrowserThread
): object {
  return {
    Instance: WebAssembly.Instance,
    Memory: new Proxy(WebAssembly.Memory, {
      construct: (_, [how]) => memoryFor(thread, how),
    }),
    Module: WebAssembly.Module,
    RuntimeError: WebAssembly.RuntimeError,
    Table: WebAssembly.Table,
    instantiateStreaming: async (
      _response: unknown,
      imports: WebAssembly.Imports
    ) => ({ instance: new WebAssembly.Instance(database, imports) }),
  };
}

export function databasePrograms(scripts: ProductScripts): WorkerPrograms {
  return {
    worker: () => (globals, thread) =>
      scripts.databaseWorker({
        ...globals,
        ...STORAGE_CLASSES,
        WorkerGlobalScope: {},
        WebAssembly: assemblyFor(scripts, thread),
        fetch: () => undefined,
        location: { href: 'https://app.example/sql-workers/sqlite-worker.js' },
      }).scope,
    sharedWorker: () => (globals) => scripts.sharedWorker(globals).scope,
  };
}
