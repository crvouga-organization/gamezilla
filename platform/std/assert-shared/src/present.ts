import { crash } from './crash';

export function present<T>(
  value: T | null | undefined,
  what: string
): NonNullable<T> {
  if (value !== null && value !== undefined) return value;
  crash(false, `expected ${what} to be present`, { what });
}
