// @io-wall-ok filesystem
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { artifactDigest } from '@product/app-shell-vite-server/artifact-protection';

export type ReleaseFile = {
  readonly name: string;
  readonly bytes: Uint8Array;
};

export function textFile(name: string, text: string): ReleaseFile {
  return { name, bytes: new TextEncoder().encode(text) };
}

export function installReleaseFiles(
  dist: string,
  directory: string,
  files: readonly ReleaseFile[]
) {
  const folder = join(dist, directory);
  mkdirSync(folder);
  return files.map(({ name, bytes }) => {
    writeFileSync(join(folder, name), bytes, { flag: 'wx' });
    return { path: `${directory}/${name}`, sha256: artifactDigest(bytes) };
  });
}
