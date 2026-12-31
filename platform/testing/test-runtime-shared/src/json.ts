type JsonPrimitive = string | number | boolean | null;

export type JsonValue =
  | JsonPrimitive
  | JsonValue[]
  | { readonly [k: string]: JsonValue };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

const JSON_NODE_LIMIT = 10_000_000;

type JsonFrame = {
  readonly source: unknown;
  readonly path: string;
  readonly place: (json: JsonValue) => void;
};

function expandArray(frame: JsonFrame, items: readonly unknown[]): JsonFrame[] {
  const out: JsonValue[] = [];
  frame.place(out);
  return items.map((item, index) => ({
    source: item,
    path: `${frame.path}[${String(index)}]`,
    place: (json) => {
      out[index] = json;
    },
  }));
}

function expandObject(
  frame: JsonFrame,
  source: Record<string, unknown>
): JsonFrame[] {
  const out: Record<string, JsonValue> = Object.create(null);
  frame.place(out);
  return Object.keys(source)
    .sort()
    .map((key) => ({
      source: source[key],
      path: `${frame.path}.${key}`,
      place: (json) => {
        out[key] = json;
      },
    }));
}

function expandJsonFrame(frame: JsonFrame): JsonFrame[] {
  const { source, path, place } = frame;
  if (
    source === null ||
    typeof source === 'boolean' ||
    typeof source === 'string'
  ) {
    place(source);
    return [];
  }
  if (typeof source === 'number') {
    if (!Number.isFinite(source)) {
      throw new Error(`JsonValue: non-finite number at ${path}`);
    }
    place(source);
    return [];
  }
  if (Array.isArray(source)) return expandArray(frame, source);
  if (isPlainObject(source)) return expandObject(frame, source);
  throw new Error(`JsonValue: unsupported type at ${path}`);
}

function copyJsonTree(root: JsonFrame): void {
  const pending: JsonFrame[] = [root];
  for (let visited = 0; visited < JSON_NODE_LIMIT; visited++) {
    const next = pending.pop();
    if (next === undefined) return;
    for (const child of expandJsonFrame(next).reverse()) pending.push(child);
  }
  if (pending.length > 0) {
    throw new Error(
      `JsonValue: more than ${String(JSON_NODE_LIMIT)} nodes at ${root.path}`
    );
  }
}

export function assertJsonValue(value: unknown, path = 'value'): JsonValue {
  const root: { json?: JsonValue } = {};
  copyJsonTree({
    source: value,
    path,
    place: (json) => {
      root.json = json;
    },
  });
  if (root.json === undefined) {
    throw new Error(`JsonValue: no value produced at ${path}`);
  }
  return root.json;
}

function sortedObjectReplacer(_key: string, value: unknown): unknown {
  if (!isPlainObject(value)) return value;
  const sorted: Record<string, unknown> = Object.create(null);
  for (const key of Object.keys(value).sort()) {
    sorted[key] = value[key];
  }
  return sorted;
}

export function canonicalJsonStringify(value: JsonValue): string {
  return JSON.stringify(value, sortedObjectReplacer);
}

type Key = string | number;

export type JsonLeaf = {
  readonly path: readonly Key[];
  readonly value: JsonValue;
};

const LEAF_LIMIT = 2_000;

function childrenOf({ path, value }: JsonLeaf): readonly JsonLeaf[] {
  if (Array.isArray(value))
    return value.map((item, at) => ({ path: [...path, at], value: item }));
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).map(([key, item]) => ({
    path: [...path, key],
    value: item,
  }));
}

export function jsonLeaves(
  root: JsonValue,
  wanted: (value: JsonValue) => boolean
): readonly JsonLeaf[] {
  const found: JsonLeaf[] = [];
  const pending: JsonLeaf[] = [{ path: [], value: root }];
  for (let visited = 0; visited < LEAF_LIMIT; visited++) {
    const next = pending.pop();
    if (next === undefined) break;
    if (wanted(next.value)) found.push(next);
    pending.push(...childrenOf(next));
  }
  return found.reverse();
}

export function withLeaves(
  root: JsonValue,
  leaves: readonly JsonLeaf[]
): JsonValue {
  const holder: { root: JsonValue } = { root: structuredClone(root) };
  for (const { path, value } of leaves) {
    let owner: object = holder;
    let key: Key = 'root';
    for (const part of path) {
      const child: unknown = Reflect.get(owner, key);
      if (typeof child !== 'object' || child === null) break;
      owner = child;
      key = part;
    }
    Reflect.set(owner, key, structuredClone(value));
  }
  return holder.root;
}

export function isSmallerScalar(value: JsonValue): boolean {
  return (
    value === true || (Number.isSafeInteger(value) && !Object.is(value, 0))
  );
}

export function isShorterList(value: JsonValue): boolean {
  return Array.isArray(value) && value.length > 0;
}
