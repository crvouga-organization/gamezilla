import {
  type Decode,
  expectBoolean,
  expectLiteral,
  expectNumber,
  expectString,
  listOf,
  shapeError,
} from './json-shape';

export function fieldOf(record: object, key: string, path: string): unknown {
  if (key in record) return Reflect.get(record, key);
  throw shapeError(`${path}.${key}`, 'present');
}

export function optionalFieldOf(record: object, key: string): unknown {
  return key in record ? Reflect.get(record, key) : undefined;
}

export function numberField(record: object, key: string, path: string): number {
  return expectNumber(fieldOf(record, key, path), `${path}.${key}`);
}

export function stringField(record: object, key: string, path: string): string {
  return expectString(fieldOf(record, key, path), `${path}.${key}`);
}

export function booleanField(
  record: object,
  key: string,
  path: string
): boolean {
  return expectBoolean(fieldOf(record, key, path), `${path}.${key}`);
}

export function literalField<T extends string>(
  record: object,
  key: string,
  path: string,
  options: readonly T[]
): T {
  return expectLiteral(fieldOf(record, key, path), `${path}.${key}`, options);
}

export function listField<T>(
  record: object,
  key: string,
  path: string,
  decode: Decode<T>
): readonly T[] {
  return listOf(fieldOf(record, key, path), `${path}.${key}`, decode);
}
