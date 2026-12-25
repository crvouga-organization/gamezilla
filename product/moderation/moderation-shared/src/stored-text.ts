import type { Written } from '@platform/text-safety-shared/written';
import type { ContentKind } from './policy';

export type UserWritten<K extends ContentKind = ContentKind> = Written<K>;

export function isWritten<K extends ContentKind>(
  value: unknown
): value is UserWritten<K> {
  return typeof value === 'string';
}

export function writtenText<K extends ContentKind>(
  _kind: K,
  value: unknown
): UserWritten<K> | null {
  return value !== '' && isWritten<K>(value) ? value : null;
}

export function storedText(value: UserWritten | string): string;
export function storedText(
  value: UserWritten | string | null | undefined
): string | null;
export function storedText(
  value: UserWritten | string | null | undefined
): string | null {
  const stored: unknown = value;
  return typeof stored === 'string' ? stored : null;
}
