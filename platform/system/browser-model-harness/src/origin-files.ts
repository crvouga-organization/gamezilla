import type { FaultRecorder } from '@platform/test-runtime-shared/fault-sites';
import { createQuota } from './browser-faults';
import type { BrowserThread } from './browser-thread';

const STORAGE_MS = 1;
const NO_LIMIT = Number.POSITIVE_INFINITY;

export type FilesThread = Pick<BrowserThread, 'later' | 'onEnd'>;

export type StoredFile = {
  readonly kind: 'file';
  readonly name: string;
  bytes: Uint8Array;
  size: number;
  readonly holders: Set<FilesThread>;
};

type Folder = {
  readonly kind: 'directory';
  readonly name: string;
  readonly entries: Map<string, Folder | StoredFile>;
};

type Place = { readonly at?: number };

type Path = readonly string[];

export type LostFolder = 'NotFoundError' | 'UnknownError';

type FileHabits = {
  readonly recorder?: FaultRecorder;
  readonly sharesFiles?: boolean;
  readonly lostFolder?: LostFolder;
};

type Store = {
  readonly root: Folder;
  readonly state: { changes: number };
  readonly quota: ReturnType<typeof createQuota>;
  readonly letGo: (release: () => void) => void;
  readonly sharesFiles: boolean;
  readonly lostFolder: LostFolder;
  readonly openFolder: (path: Path, thread: FilesThread) => FolderHandle;
};

export type OriginFiles = {
  readonly storageFor: (thread: FilesThread) => {
    readonly getDirectory: () => Promise<FolderHandle>;
  };
  readonly filesIn: (...path: readonly string[]) => readonly StoredFile[];
  readonly heldBy: (thread: FilesThread) => number;
  readonly changes: () => number;
  readonly limitTo: (spareBytes: number | null, thenMs?: number) => void;
  readonly evict: () => void;
  readonly touch: () => void;
};

function refusal(name: string): DOMException {
  return new DOMException(`${name}: the browser refused this`, name);
}

function filesBelow(folder: Folder): readonly StoredFile[] {
  const folders = [folder];
  const files: StoredFile[] = [];
  for (const { entries } of folders)
    for (const entry of entries.values())
      if (entry.kind === 'file') files.push(entry);
      else folders.push(entry);
  return files;
}

function usedBytes(root: Folder): number {
  return filesBelow(root).reduce((sum, { size }) => sum + size, 0);
}

function resize(store: Store, file: StoredFile, size: number): void {
  const growth = size - file.size;
  if (store.quota.refuses(growth)) throw refusal('QuotaExceededError');
  if (size > file.bytes.byteLength) {
    const bytes = new Uint8Array(Math.max(size, file.bytes.byteLength * 2));
    bytes.set(file.bytes.subarray(0, file.size));
    file.bytes = bytes;
  }
  file.bytes.fill(0, Math.min(size, file.size), Math.max(size, file.size));
  file.size = size;
}

function bytesOf(view: ArrayBufferView): Uint8Array {
  return new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
}

function accessHandle(store: Store, file: StoredFile, thread: FilesThread) {
  const state = { isOpen: true, at: 0 };
  file.holders.add(thread);
  const release = (): void => {
    file.holders.delete(thread);
  };
  thread.onEnd(() => {
    if (!state.isOpen) return;
    state.isOpen = false;
    store.letGo(release);
  });
  const opened = (): StoredFile => {
    if (!state.isOpen) throw refusal('InvalidStateError');
    return file;
  };
  const changed = (): StoredFile => {
    store.state.changes += 1;
    return opened();
  };
  return {
    getSize: () => opened().size,
    flush: () => {
      opened();
    },
    close: () => {
      if (!state.isOpen) return;
      state.isOpen = false;
      release();
    },
    truncate: (size: number) => {
      resize(store, changed(), size);
      state.at = Math.min(state.at, size);
    },
    read: (view: ArrayBufferView, { at = state.at }: Place = {}) => {
      const { bytes, size } = opened();
      const found = bytes.subarray(at, Math.min(size, at + view.byteLength));
      bytesOf(view).set(found);
      state.at = at + found.byteLength;
      return found.byteLength;
    },
    write: (view: ArrayBufferView, { at = state.at }: Place = {}) => {
      const target = changed();
      const end = at + view.byteLength;
      if (end > target.size) resize(store, target, end);
      target.bytes.set(bytesOf(view), at);
      state.at = end;
      return view.byteLength;
    },
  };
}

function soon<T>(thread: FilesThread, work: () => T): Promise<T> {
  return new Promise((resolve, reject) => {
    thread.later(() => {
      try {
        resolve(work());
      } catch (error: unknown) {
        reject(error);
      }
    }, STORAGE_MS);
  });
}

function fileHandle(
  store: Store,
  { folder, name }: { readonly folder: Path; readonly name: string },
  thread: FilesThread
) {
  return {
    kind: 'file',
    name,
    createSyncAccessHandle: () =>
      soon(thread, () => {
        const file = entryNamed(folderAt(store, folder), name, 'file');
        if (file === undefined) throw refusal('NotFoundError');
        if (file.holders.size > 0 && !store.sharesFiles)
          throw refusal('NoModificationAllowedError');
        return accessHandle(store, file, thread);
      }),
  };
}

type Wanted = { readonly create?: boolean };

function entryNamed<K extends 'file' | 'directory'>(
  { entries }: Folder,
  name: string,
  kind: K
): Extract<Folder | StoredFile, { readonly kind: K }> | undefined {
  const entry = entries.get(name);
  const isKind = (
    found: Folder | StoredFile
  ): found is Extract<Folder | StoredFile, { readonly kind: K }> =>
    found.kind === kind;
  if (entry === undefined) return undefined;
  if (!isKind(entry)) throw refusal('TypeMismatchError');
  return entry;
}

function folderAt(
  { root }: Store,
  path: Path,
  ifLost: LostFolder = 'NotFoundError'
): Folder {
  return path.reduce<Folder>((at, name) => {
    const found = entryNamed(at, name, 'directory');
    if (found === undefined) throw refusal(ifLost);
    return found;
  }, root);
}

function newFile(folder: Folder, name: string): void {
  const file: StoredFile = {
    kind: 'file',
    name,
    bytes: new Uint8Array(0),
    size: 0,
    holders: new Set(),
  };
  folder.entries.set(name, file);
}

function newFolder(folder: Folder, name: string): void {
  const made: Folder = { kind: 'directory', name, entries: new Map() };
  folder.entries.set(name, made);
}

function removeFrom(
  store: Store,
  folder: Folder,
  { name, recursive }: { readonly name: string; readonly recursive: boolean }
): void {
  const entry = folder.entries.get(name);
  if (entry === undefined) throw refusal('NotFoundError');
  if (entry.kind === 'directory' && entry.entries.size > 0 && !recursive)
    throw refusal('InvalidModificationError');
  const files = entry.kind === 'file' ? [entry] : filesBelow(entry);
  if (files.some(({ holders }) => holders.size > 0))
    throw refusal('NoModificationAllowedError');
  folder.entries.delete(name);
  store.state.changes += 1;
}

type FolderHandle = {
  readonly kind: 'directory';
  readonly name: string;
  readonly [Symbol.asyncIterator]: () => AsyncIterator<
    readonly [string, unknown]
  >;
  readonly getDirectoryHandle: (
    name: string,
    wanted?: Wanted
  ) => Promise<FolderHandle>;
  readonly getFileHandle: (
    name: string,
    wanted?: Wanted
  ) => Promise<ReturnType<typeof fileHandle>>;
  readonly removeEntry: (
    name: string,
    how?: { readonly recursive?: boolean }
  ) => Promise<void>;
};

function folderHandle(
  store: Store,
  path: Path,
  thread: FilesThread
): FolderHandle {
  const here = (): Folder => folderAt(store, path);
  const fileNamed = (name: string) =>
    fileHandle(store, { folder: path, name }, thread);
  const handleOf = ({ kind, name }: Folder | StoredFile) =>
    kind === 'file' ? fileNamed(name) : { kind, name };
  return {
    kind: 'directory',
    name: path.at(-1) ?? '',
    async *[Symbol.asyncIterator]() {
      const listed = await soon(thread, () => [...here().entries]);
      for (const [name, entry] of listed) yield [name, handleOf(entry)];
    },
    getDirectoryHandle: (name, { create = false } = {}) =>
      soon(thread, () => {
        const folder = here();
        if (entryNamed(folder, name, 'directory') === undefined) {
          if (!create) throw refusal('NotFoundError');
          newFolder(folder, name);
        }
        return store.openFolder([...path, name], thread);
      }),
    getFileHandle: (name, { create = false } = {}) =>
      soon(thread, () => {
        const folder = folderAt(
          store,
          path,
          create ? store.lostFolder : 'NotFoundError'
        );
        if (entryNamed(folder, name, 'file') === undefined) {
          if (!create) throw refusal('NotFoundError');
          newFile(folder, name);
        }
        return fileNamed(name);
      }),
    removeEntry: (name, { recursive = false } = {}) =>
      soon(thread, () => removeFrom(store, here(), { name, recursive })),
  };
}

export function createOriginFiles(
  letGo: (release: () => void) => void,
  {
    sharesFiles = false,
    lostFolder = 'NotFoundError',
    recorder,
  }: FileHabits = {}
): OriginFiles {
  const root: Folder = { kind: 'directory', name: '', entries: new Map() };
  const state = { changes: 0 };
  const quota = createQuota(
    'storageIsFull',
    () => usedBytes(root),
    NO_LIMIT,
    recorder
  );
  const store: Store = {
    root,
    state,
    quota,
    letGo,
    sharesFiles,
    lostFolder,
    openFolder: (path, thread) => folderHandle(store, path, thread),
  };
  return {
    storageFor: (thread) => ({
      getDirectory: () => soon(thread, () => store.openFolder([], thread)),
    }),
    filesIn: (...path) => {
      const folder = path.reduce<Folder | undefined>(
        (at, name) =>
          at === undefined ? undefined : entryNamed(at, name, 'directory'),
        root
      );
      return folder === undefined ? [] : filesBelow(folder);
    },
    heldBy: (thread) =>
      filesBelow(root).filter(({ holders }) => holders.has(thread)).length,
    changes: () => state.changes,
    limitTo: quota.limitTo,
    evict: () => {
      root.entries.clear();
      state.changes += 1;
    },
    touch: () => {
      state.changes += 1;
    },
  };
}
