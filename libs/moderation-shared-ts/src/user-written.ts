import * as z from 'zod';
import type { ContentKind } from './policy';
import { isWritten, type UserWritten } from './stored-text';

export { storedText, type UserWritten, writtenText } from './stored-text';

export function userWritten<K extends ContentKind>(
  _kind: K
): z.ZodType<UserWritten<K>, UserWritten<K>> {
  return z.custom<UserWritten<K>>((value) => isWritten<K>(value));
}

export function markWritten<K extends ContentKind>(
  _kind: K,
  value: string
): UserWritten<K> {
  const marked: unknown = value;
  if (isWritten<K>(marked)) return marked;
  throw new TypeError('moderation: user text must be a string');
}
