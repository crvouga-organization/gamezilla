// @io-wall-ok filesystem process
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { sleepSync } from '@platform/fs-server/lock-retry';
import { removeTree } from '@platform/fs-server/remove-tree';
import { drawDirectory, type QuintDrawCache } from './draw-key';

const WAIT_SLICES = 1800;
const SLEEP_MS = 100;
const ITF = 'itf';
const FAILED = 'failed.txt';
export function cachedQuintDir(draw: QuintDrawCache): string {
  const dir = drawDirectory(draw);
  if (drawReady(dir)) return join(dir, ITF);
  const produced = tryProduce(dir, draw.produce);
  if (produced !== null) return produced;
  return waitForDraw(dir, draw.produce);
}

function drawReady(dir: string): boolean {
  return (
    existsSync(join(dir, 'ready')) &&
    statSync(join(dir, ITF), { throwIfNoEntry: false })?.isDirectory() === true
  );
}

function readFailed(dir: string): string | null {
  const path = join(dir, FAILED);
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return null;
    throw error;
  }
}

function tryProduce(
  dir: string,
  produce: (itfDir: string) => void
): string | null {
  const lock = join(dir, 'lock');
  mkdirSync(dir, { recursive: true });
  try {
    mkdirSync(lock);
  } catch (error) {
    if (errorCode(error) === 'EEXIST') return null;
    throw error;
  }
  const itf = join(dir, ITF);
  try {
    if (drawReady(dir)) return itf;
    writeFileSync(join(lock, 'pid'), String(process.pid));
    rmSync(join(dir, 'ready'), { force: true });
    rmSync(join(dir, FAILED), { force: true });
    removeTree(itf);
    mkdirSync(itf, { recursive: true });
    produce(itf);
    writeFileSync(join(dir, 'ready'), '');
    return itf;
  } catch (error) {
    writeFileSync(
      join(dir, FAILED),
      error instanceof Error ? error.message : String(error)
    );
    throw error;
  } finally {
    removeTree(lock, { whenLocked: 'leave' });
  }
}

function waitForDraw(dir: string, produce: (itfDir: string) => void): string {
  pollProducer(dir);
  if (drawReady(dir)) return join(dir, ITF);
  const failed = readFailed(dir);
  if (failed !== null) throw new Error(failed);
  const lock = join(dir, 'lock');
  if (existsSync(lock) && lockIsDead(lock)) removeTree(lock);
  const produced = tryProduce(dir, produce);
  if (produced !== null) return produced;
  throw new Error(`quint draw cache timed out waiting for ${dir}`);
}

function pollProducer(dir: string): void {
  for (let slice = 0; slice < WAIT_SLICES; slice++) {
    if (producerSettled(dir)) return;
    sleepSync(SLEEP_MS);
  }
}

function producerSettled(dir: string): boolean {
  if (drawReady(dir)) return true;
  if (existsSync(join(dir, FAILED))) return true;
  const lock = join(dir, 'lock');
  return !existsSync(lock) || lockIsDead(lock);
}

function lockIsDead(lock: string): boolean {
  try {
    const pid = Number(readFileSync(join(lock, 'pid'), 'utf8'));
    if (!Number.isSafeInteger(pid) || pid <= 0) return false;
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return errorCode(error) === 'ESRCH';
  }
}

function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error))
    return undefined;
  return typeof error.code === 'string' ? error.code : undefined;
}
