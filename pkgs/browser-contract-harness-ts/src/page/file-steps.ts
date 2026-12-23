type Folder = FileSystemDirectoryHandle;

export type FileStep =
  | readonly ['folder' | 'file', path: string, create: boolean]
  | readonly ['hold', path: string, id: string]
  | readonly ['write', id: string, text: string, at?: number]
  | readonly ['read', id: string, length: number, at?: number]
  | readonly ['cut', id: string, size: number]
  | readonly ['size' | 'flush' | 'let go', id: string]
  | readonly ['remove', path: string, everything: boolean]
  | readonly ['list', path: string];

const handles = new Map<string, FileSystemSyncAccessHandle>();

function held(id: string): FileSystemSyncAccessHandle {
  const handle = handles.get(id);
  if (handle === undefined) throw new Error('NotHeld');
  return handle;
}

async function folderAt(
  names: readonly string[],
  create = false
): Promise<Folder> {
  const root = await navigator.storage.getDirectory();
  return names.reduce<Promise<Folder>>(
    async (folder, name) => (await folder).getDirectoryHandle(name, { create }),
    Promise.resolve(root)
  );
}

function split(path: string): readonly [readonly string[], string] {
  const names = path.split('/').filter((name) => name !== '');
  return [names.slice(0, -1), names.at(-1) ?? ''];
}

async function hold(path: string, id: string): Promise<string> {
  const [folders, name] = split(path);
  const file = await (await folderAt(folders)).getFileHandle(name);
  handles.set(id, await file.createSyncAccessHandle());
  return 'held';
}

function write(id: string, text: string, at?: number): number {
  const bytes = new TextEncoder().encode(text);
  return held(id).write(bytes, at === undefined ? undefined : { at });
}

function read(id: string, length: number, at?: number): string {
  const bytes = new Uint8Array(length);
  const count = held(id).read(bytes, at === undefined ? undefined : { at });
  const text = new TextDecoder().decode(bytes.subarray(0, count));
  return `${String(count)}:${text.replaceAll('\0', '_')}`;
}

async function list(path: string): Promise<readonly string[]> {
  const folder = await folderAt(path.split('/').filter((name) => name !== ''));
  const names: string[] = [];
  for await (const [name, { kind }] of folder) names.push(`${kind} ${name}`);
  return names.sort();
}

async function play(step: FileStep): Promise<unknown> {
  switch (step[0]) {
    case 'folder':
      await folderAt(step[1].split('/').filter((name) => name !== ''), step[2]);
      return 'there';
    case 'file': {
      const [folders, name] = split(step[1]);
      await (await folderAt(folders)).getFileHandle(name, { create: step[2] });
      return 'there';
    }
    case 'hold':
      return hold(step[1], step[2]);
    case 'write':
      return write(step[1], step[2], step[3]);
    case 'read':
      return read(step[1], step[2], step[3]);
    case 'cut':
      held(step[1]).truncate(step[2]);
      return 'cut';
    case 'size':
      return held(step[1]).getSize();
    case 'flush':
      held(step[1]).flush();
      return 'flushed';
    case 'let go':
      held(step[1]).close();
      return 'free';
    case 'remove': {
      const [folders, name] = split(step[1]);
      await (await folderAt(folders)).removeEntry(name, { recursive: step[2] });
      return 'removed';
    }
    case 'list':
      return list(step[1]);
  }
}

export async function playFileSteps(
  steps: readonly FileStep[]
): Promise<readonly unknown[]> {
  const outcomes: unknown[] = [];
  for (const step of steps) {
    try {
      outcomes.push(await play(step));
    } catch (error: unknown) {
      outcomes.push(error instanceof Error ? error.name : String(error));
    }
  }
  return outcomes;
}
