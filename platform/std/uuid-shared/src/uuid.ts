import { assert } from '@platform/assert-shared/singleton';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value);
}

export function assertUuid(
  value: unknown,
  message: string
): asserts value is string {
  assert.string(value, message);
  assert.ok(UUID_REGEX.test(value), message, { value });
}

export function compactGeneratedId(uuid: string): string {
  if (!isUuid(uuid) || uuid !== uuid.toLowerCase()) return uuid;
  const hex = uuid.replaceAll('-', '');
  let binary = '';
  for (let i = 0; i < hex.length; i += 2) {
    binary += String.fromCharCode(Number.parseInt(hex.slice(i, i + 2), 16));
  }
  return btoa(binary)
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}
