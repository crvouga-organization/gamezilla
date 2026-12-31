import { schema as coreSchema } from '@dicebear/core';
import { filterApprovedChoices } from './avatar-style-choices';
import type { AvatarStyle } from './dicebear-styles';

type ScalarSchemaFields = {
  type?: string;
  minimum?: number;
  maximum?: number;
  enum?: unknown[];
  pattern?: string;
};

type JsonSchemaProp = ScalarSchemaFields & {
  default?: unknown;
  items?: ScalarSchemaFields;
};

const SKIP_KEYS = new Set(['seed', 'size']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number';
}

function isOptional(
  value: unknown,
  check: (value: unknown) => boolean
): boolean {
  return value === undefined || check(value);
}

function strings(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const items: string[] = [];
  for (const item of value) {
    if (!isString(item)) return null;
    items.push(item);
  }
  return items;
}

function hasScalarSchemaFields(value: Record<string, unknown>): boolean {
  return (
    isOptional(value['type'], isString) &&
    isOptional(value['minimum'], isNumber) &&
    isOptional(value['maximum'], isNumber) &&
    isOptional(value['pattern'], isString) &&
    isOptional(value['enum'], Array.isArray)
  );
}

function isSchemaProp(value: unknown): value is JsonSchemaProp {
  if (!isRecord(value) || !hasScalarSchemaFields(value)) return false;
  const items = value['items'];
  return (
    items === undefined || (isRecord(items) && hasScalarSchemaFields(items))
  );
}

function schemaPropsFrom(properties: unknown): Record<string, JsonSchemaProp> {
  if (!isRecord(properties)) return {};
  const props: Record<string, JsonSchemaProp> = {};
  for (const [key, def] of Object.entries(properties)) {
    if (isSchemaProp(def)) props[key] = def;
  }
  return props;
}

function getMergedSchemaProperties(
  style: AvatarStyle
): Record<string, JsonSchemaProp> {
  return {
    ...schemaPropsFrom(coreSchema.properties),
    ...schemaPropsFrom(style.schema?.properties),
  };
}

function choicesForField(key: string, def: JsonSchemaProp): string[] | null {
  const items = def.items;
  if (!items || items.type === 'integer') return null;
  const values = strings(items.enum);
  if (!items.pattern?.includes('a-fA-F0-9')) return values;
  if (key !== 'backgroundColor') return null;
  const defaults = strings(def.default);
  if (!values) return items.type === 'string' ? (defaults ?? ['000000']) : null;
  const colors = defaults ?? values;
  return colors.length > 0 ? colors : ['000000'];
}

export function allowedChoicesForLoadedStyle(
  style: AvatarStyle
): Record<string, readonly string[]> {
  const allowed: Record<string, readonly string[]> = {};
  const properties = getMergedSchemaProperties(style);
  for (const key of Object.keys(properties).sort()) {
    const def = properties[key];
    if (def?.type !== 'array' || SKIP_KEYS.has(key)) continue;
    const choices = choicesForField(key, def);
    if (choices) allowed[key] = choices;
  }
  return allowed;
}

export function approvedChoices(
  style: AvatarStyle,
  options: Record<string, unknown>
) {
  return filterApprovedChoices(allowedChoicesForLoadedStyle(style), options);
}
