/// <reference lib="webworker" />
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { webPrivateFiles } from '@pkgs/browser-client-ts/web-private-files';

type Folder = FileSystemDirectoryHandle;

const MOST_BYTES = 1 << 20;
const handles = new Map<string, FileSystemSyncAccessHandle>();

function held(id: string): FileSystemSyncAccessHandle {
  const handle = handles.get(id);
  if (handle === undefined) throw new Error('NotHeld');
  return handle;
}

function namesIn(path: string): readonly string[] {
  return path.split('/').filter((name) => name !== '');
}

async function folderAt(
  names: readonly string[],
  create = false
): Promise<Folder> {
  const openRoot = webPrivateFiles();
  if (openRoot === null) throw new Error('NoPrivateFiles');
  return names.reduce<Promise<Folder>>(
    async (folder, name) => (await folder).getDirectoryHandle(name, { create }),
    openRoot()
  );
}

async function around(
  path: string
): Promise<{ readonly folder: Folder; readonly name: string }> {
  const names = namesIn(path);
  return {
    folder: await folderAt(names.slice(0, -1)),
    name: names.at(-1) ?? '',
  };
}

const PLAYS = {
  folder: async (path: string, create: boolean) => {
    await folderAt(namesIn(path), create);
    return 'there';
  },
  file: async (path: string, create: boolean) => {
    const { folder, name } = await around(path);
    await folder.getFileHandle(name, { create });
    return 'there';
  },
  hold: async (path: string, id: string) => {
    const { folder, name } = await around(path);
    const file = await folder.getFileHandle(name);
    handles.set(id, await file.createSyncAccessHandle());
    return 'held';
  },
  write: (id: string, text: string, at?: number) =>
    held(id).write(
      new TextEncoder().encode(text),
      at === undefined ? undefined : { at }
    ),
  read: (id: string, length: number, at?: number) => {
    assert.inRange(length, 0, MOST_BYTES, 'a contract reads a few bytes');
    const bytes = new Uint8Array(length);
    const count = held(id).read(bytes, at === undefined ? undefined : { at });
    const text = new TextDecoder().decode(bytes.subarray(0, count));
    return `${String(count)}:${text.replaceAll('\0', '_')}`;
  },
  cut: (id: string, size: number) => {
    held(id).truncate(size);
    return 'cut';
  },
  size: (id: string) => held(id).getSize(),
  flush: (id: string) => {
    held(id).flush();
    return 'flushed';
  },
  'let go': (id: string) => {
    held(id).close();
    return 'free';
  },
  remove: async (path: string, recursive: boolean) => {
    const { folder, name } = await around(path);
    await folder.removeEntry(name, { recursive });
    return 'removed';
  },
  list: async (path: string) => {
    const names: string[] = [];
    for await (const [name, { kind }] of await folderAt(namesIn(path)))
      names.push(`${kind} ${name}`);
    return names.sort();
  },
} as const;

type Plays = typeof PLAYS;

export type FileStep = {
  readonly [Kind in keyof Plays]: readonly [Kind, ...Parameters<Plays[Kind]>];
}[keyof Plays];

export async function playFileSteps(
  steps: readonly FileStep[]
): Promise<readonly unknown[]> {
  const outcomes: unknown[] = [];
  for (const [kind, ...args] of steps) {
    try {
      outcomes.push(await Reflect.apply(PLAYS[kind], undefined, args));
    } catch (error: unknown) {
      outcomes.push(error instanceof Error ? error.name : String(error));
    }
  }
  return outcomes;
}
