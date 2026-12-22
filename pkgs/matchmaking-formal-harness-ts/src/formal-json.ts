// @io-wall-ok filesystem
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FORMAL_DIR } from './paths';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function field(value: unknown, key: string): unknown {
  if (!isRecord(value)) throw new Error(`expected an object with ${key}`);
  return value[key];
}

export function text(value: unknown, what: string): string {
  if (typeof value !== 'string') throw new Error(`${what} must be a string`);
  return value;
}

export function items(value: unknown, what: string): readonly unknown[] {
  if (!Array.isArray(value)) throw new Error(`${what} must be a list`);
  return value;
}

export function texts(value: unknown, what: string): readonly string[] {
  return items(value, what).map((item) => text(item, what));
}

export function naturals(value: unknown, what: string): readonly number[] {
  return items(value, what).map((item) => {
    if (typeof item !== 'number' || !Number.isInteger(item) || item < 0) {
      throw new Error(`${what} must hold naturals`);
    }
    return item;
  });
}

export function readFormalManifest(kind: 'lean' | 'tla'): unknown {
  return JSON.parse(
    readFileSync(join(FORMAL_DIR, kind, 'manifest.json'), 'utf8')
  );
}
