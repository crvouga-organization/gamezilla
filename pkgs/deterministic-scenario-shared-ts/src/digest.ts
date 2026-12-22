import {
  assertJsonValue,
  canonicalJsonStringify,
} from '@pkgs/harness-root-shared-ts/json';
import { createSeededRng } from '@pkgs/uuid-shared-ts/seeded-rng';
import fc from 'fast-check';

export function digestText(text: string): string {
  return createSeededRng(text).seed.toString(16).padStart(16, '0');
}

export function checksum(text: string): string {
  return `${(fc.hash(text) >>> 0).toString(16).padStart(8, '0')}${text.length.toString(16)}`;
}

export function digestJson(value: unknown): string {
  return digestText(canonicalJsonStringify(assertJsonValue(value)));
}
