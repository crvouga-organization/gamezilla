// @io-wall-ok filesystem
import { createReadStream, existsSync } from 'node:fs';
import { readdir, realpath } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const ONLY_BESIDE_A_BROWSER = 'icudtl.dat';

async function read(path: string): Promise<number> {
  let bytes = 0;
  for await (const part of createReadStream(path)) bytes += part.length;
  return bytes;
}

export async function readBrowserIntoMemory(
  executable: string
): Promise<number> {
  const folder = dirname(await realpath(executable));
  if (!existsSync(join(folder, ONLY_BESIDE_A_BROWSER))) return 0;
  const entries = await readdir(folder, {
    recursive: true,
    withFileTypes: true,
  });
  let bytes = 0;
  for (const entry of entries)
    if (entry.isFile()) bytes += await read(join(entry.parentPath, entry.name));
  return bytes;
}
