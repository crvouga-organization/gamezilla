// @io-wall-ok filesystem process
import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { ownerDir } from './dev-owner-paths';

export type Report = (line: string) => void;

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function attemptReporting(
  report: Report,
  label: string,
  run: () => void
): void {
  try {
    run();
  } catch (error) {
    report(`[gc] ${label} failed: ${errorText(error)}\n`);
  }
}

const OWNER_LOG_BYTES = 1_000_000;
function rotateOversizedLog(path: string): void {
  if (existsSync(path) && statSync(path).size > OWNER_LOG_BYTES)
    renameSync(path, `${path}.1`);
}
export function ownerLog(root: string): Report {
  const path = join(ownerDir(root), 'gc.log');
  const toStderr: Report = (line) => {
    process.stderr.write(line);
  };
  return (line) => {
    attemptReporting(toStderr, `prepare ${path}`, () => {
      mkdirSync(ownerDir(root), { recursive: true });
      rotateOversizedLog(path);
    });
    attemptReporting(toStderr, `append ${path}`, () => {
      appendFileSync(path, line);
    });
  };
}

export function bootReporter(logPath: string | undefined): Report {
  return (line) => {
    if (logPath) appendFileSync(logPath, line);
    else process.stdout.write(line);
  };
}

export function resetBootLog(logPath: string): void {
  writeFileSync(logPath, '');
}

export function withBootLog<T>(logPath: string, start: (fd: number) => T): T {
  const fd = openSync(logPath, 'a');
  try {
    return start(fd);
  } finally {
    closeSync(fd);
  }
}
