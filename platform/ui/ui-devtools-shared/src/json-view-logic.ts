export type JsonValueKind =
  | 'string'
  | 'number'
  | 'bigint'
  | 'boolean'
  | 'null'
  | 'undefined'
  | 'array'
  | 'object'
  | 'function'
  | 'symbol'
  | 'date'
  | 'error'
  | 'circular'
  | 'unknown';

const SAFE_REPLACEMENT = '[Circular]';

const PRIMITIVE_KIND_BY_TYPEOF: Partial<Record<string, JsonValueKind>> = {
  string: 'string',
  number: 'number',
  bigint: 'bigint',
  boolean: 'boolean',
  function: 'function',
  symbol: 'symbol',
  undefined: 'undefined',
};

function classifyObjectLike(value: object): JsonValueKind {
  if (Array.isArray(value)) return 'array';
  if (value instanceof Date) return 'date';
  if (value instanceof Error) return 'error';
  return 'object';
}

export function classifyValue(value: unknown): JsonValueKind {
  if (value === null) return 'null';
  if (typeof value === 'object') return classifyObjectLike(value);
  return PRIMITIVE_KIND_BY_TYPEOF[typeof value] ?? 'unknown';
}

export function isContainer(kind: JsonValueKind): boolean {
  return kind === 'object' || kind === 'array';
}

export function entriesOf(
  value: unknown,
  kind: JsonValueKind
): [string | number, unknown][] {
  if (kind === 'array' && Array.isArray(value)) {
    return value.map((v, i) => [i, v]);
  }
  if (kind === 'object' && value !== null && typeof value === 'object') {
    return Object.entries(value);
  }
  return [];
}

export function containerCount(value: unknown, kind: JsonValueKind): number {
  if (kind === 'array' && Array.isArray(value)) return value.length;
  if (kind === 'object' && value !== null && typeof value === 'object') {
    return Object.keys(value).length;
  }
  return 0;
}

function formatFunctionPreview(value: unknown): string {
  const name: unknown = typeof value === 'function' ? value.name : undefined;
  const label =
    typeof name === 'string' && name.length > 0 ? name : 'anonymous';
  return `function ${label}() {…}`;
}

function formatDatePreview(value: unknown): string {
  return `Date(${value instanceof Date ? value.toISOString() : String(value)})`;
}

function formatErrorPreview(value: unknown): string {
  return value instanceof Error
    ? `${value.name}: ${value.message}`
    : String(value);
}

const LEAF_FORMATTERS: Partial<
  Record<JsonValueKind, (value: unknown) => string>
> = {
  string: (v) => JSON.stringify(v),
  number: (v) => String(v),
  boolean: (v) => String(v),
  bigint: (v) => `${String(v)}n`,
  null: () => 'null',
  undefined: () => 'undefined',
  symbol: (v) => String(v),
  function: formatFunctionPreview,
  date: formatDatePreview,
  error: formatErrorPreview,
  circular: () => SAFE_REPLACEMENT,
};

export function formatLeafPreview(value: unknown, kind: JsonValueKind): string {
  const formatter = LEAF_FORMATTERS[kind];
  return formatter ? formatter(value) : '';
}

export function formatContainerSummary(
  count: number,
  kind: JsonValueKind
): string {
  if (kind === 'array') return count === 1 ? `${count} item` : `${count} items`;
  return count === 1 ? `${count} key` : `${count} keys`;
}

export function containerBrackets(kind: JsonValueKind): {
  open: string;
  close: string;
} {
  return kind === 'array'
    ? { open: '[', close: ']' }
    : { open: '{', close: '}' };
}

const UNDEFINED_PLACEHOLDER = '__undefined__placeholder__';

function safeStringifyPrimitive(raw: unknown): string | undefined {
  if (raw === undefined) return UNDEFINED_PLACEHOLDER;
  if (typeof raw === 'bigint') return `${raw.toString()}n`;
  if (typeof raw === 'symbol') return raw.toString();
  if (typeof raw === 'function') {
    const name: unknown = raw.name;
    const label = typeof name === 'string' ? name : '';
    return `[Function ${label}]`.trim();
  }
  return undefined;
}

function safeStringifyObjectLike(raw: object): string | undefined {
  if (raw instanceof Error) return `${raw.name}: ${raw.message}`;
  if (raw instanceof Date) return raw.toISOString();
  return undefined;
}

function makeSafeReplacer(): (key: string, value: unknown) => unknown {
  const seen = new WeakSet<object>();
  return (_key, raw) => {
    const primitive = safeStringifyPrimitive(raw);
    if (primitive !== undefined) return primitive;
    if (raw !== null && typeof raw === 'object') {
      const objectLike = safeStringifyObjectLike(raw);
      if (objectLike !== undefined) return objectLike;
      if (seen.has(raw)) return SAFE_REPLACEMENT;
      seen.add(raw);
    }
    return raw;
  };
}

export function safeStringify(value: unknown, indent = 2): string {
  try {
    return JSON.stringify(value, makeSafeReplacer(), indent).replace(
      new RegExp(`"${UNDEFINED_PLACEHOLDER}"`, 'g'),
      'null'
    );
  } catch {
    try {
      return String(value);
    } catch {
      return SAFE_REPLACEMENT;
    }
  }
}

export function stringifyForCopy(value: unknown): string {
  const kind = classifyValue(value);
  if (isContainer(kind)) return safeStringify(value);
  if (kind === 'string' && typeof value === 'string') return value;
  return formatLeafPreview(value, kind);
}
