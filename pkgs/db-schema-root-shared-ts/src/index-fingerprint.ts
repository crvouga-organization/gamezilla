import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { assertSnakeCaseIdent } from './snake-case';
import type {
  IndexDef,
  PackagePrefixedIndexName,
  PartialIndexDef,
  PhysicalIdent,
  SchemaIdent,
} from './types';

const INDEX_NAME_RE = /^(?:ix|ux)_[a-z][a-z0-9_]{0,39}_[0-9a-f]{16}$/;
const FINGERPRINT_NAME_SHAPE = /^(?:ix|ux)_[\s\S]*_[0-9a-f]{16}$/;
const PHYSICAL_IDENT_RE = /^[a-z_][a-z0-9_]*$/i;
const MAX_PHYSICAL_IDENT_LENGTH = 63;
const MAX_TABLE_PART_LENGTH = 40;
const HASH_PART_LENGTH = 16;

function isFingerprintName(name: string): name is PackagePrefixedIndexName {
  return FINGERPRINT_NAME_SHAPE.test(name);
}

function isPhysicalIdentName(name: string): name is PhysicalIdent {
  return (
    PHYSICAL_IDENT_RE.test(name) && name.length <= MAX_PHYSICAL_IDENT_LENGTH
  );
}

export function indexNameFits(table: string): boolean {
  const tablePart = Math.min(table.length, MAX_TABLE_PART_LENGTH);
  const length = 'ix_'.length + tablePart + '_'.length + HASH_PART_LENGTH;
  return length <= MAX_PHYSICAL_IDENT_LENGTH;
}

export function indexFingerprintName(
  table: string,
  columns: readonly string[],
  unique = false,
  whereNull?: readonly string[]
): PackagePrefixedIndexName {
  const prefix = unique ? 'ux' : 'ix';
  const wherePart =
    whereNull !== undefined && whereNull.length > 0
      ? `\0whereNull\0${[...whereNull].sort().join('\0')}`
      : '';
  const canonical = `${prefix}\0${table}\0${columns.join('\0')}${wherePart}`;
  const hex16 = bytesToHex(sha256(utf8ToBytes(canonical))).slice(
    0,
    HASH_PART_LENGTH
  );
  const tablePart = table.slice(0, MAX_TABLE_PART_LENGTH);
  const name = `${prefix}_${tablePart}_${hex16}`;
  if (!isFingerprintName(name)) {
    throw new Error(`index fingerprint '${name}' is malformed`);
  }
  return name;
}

function isPackageIndexName(name: string): name is PackagePrefixedIndexName {
  return INDEX_NAME_RE.test(name);
}

export function asPackageIndexName(
  name: string
): PackagePrefixedIndexName | null {
  return isPackageIndexName(name) ? name : null;
}

export function indexKey(def: IndexDef, unique = false): string {
  return `${unique ? 'u' : 'i'}\0${def[0]}\0${def.slice(1).join('\0')}`;
}

export function fingerprintForIndexDef(
  def: IndexDef,
  unique = false
): PackagePrefixedIndexName {
  const [table, ...columns] = def;
  return indexFingerprintName(table, columns, unique);
}

export function partialIndexKey(def: PartialIndexDef): string {
  const where = [...def.whereNull].sort().join('\0');
  return `p\0${def.table}\0${def.columns.join('\0')}\0whereNull\0${where}`;
}

export function fingerprintForPartialIndexDef(
  def: PartialIndexDef
): PackagePrefixedIndexName {
  return indexFingerprintName(def.table, def.columns, false, def.whereNull);
}

export function asSchemaIdent(name: string, path = 'ident'): SchemaIdent {
  assertSnakeCaseIdent(name, path);
  return name;
}

export function asPhysicalIdent(name: string): PhysicalIdent {
  if (isPhysicalIdentName(name)) return name;
  if (!PHYSICAL_IDENT_RE.test(name)) {
    throw new Error(`unsafe physical identifier: ${name}`);
  }
  throw new Error(`physical identifier exceeds 63 bytes: ${name}`);
}
