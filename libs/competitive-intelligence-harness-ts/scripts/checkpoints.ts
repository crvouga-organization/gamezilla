import { join } from 'node:path';
import {
  type Checkpoint,
  checkpointSchema,
} from '@libs/competitive-intelligence-shared-ts/campaign';
import { sha256Of } from '../src/image-fingerprint';
import { readText, writeAtomically, writeJson } from '../src/repository-files';
import { CACHE } from './workspace';

function checkpointPath(run: string): string {
  return join(CACHE, 'runs', run, 'checkpoint.json');
}

export function readCheckpoint(run: string): Checkpoint {
  const text = readText(checkpointPath(run));
  if (text === null) throw new Error(`no such run: ${run}`);
  return checkpointSchema.parse(JSON.parse(text));
}

export function saveCheckpoint(state: Checkpoint): void {
  writeJson(checkpointPath(state.id), state);
}

export function saveImage(
  run: string,
  name: string,
  bytes: Uint8Array
): string {
  const path = join(CACHE, 'runs', run, name);
  writeAtomically(path, bytes);
  writeAtomically(join(CACHE, 'evidence', `${sha256Of(bytes)}.webp`), bytes);
  return path;
}
