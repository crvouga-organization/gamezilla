const MAX_CONTEXT_KEYS = 32;
const MAX_CONTEXT_DEPTH = 3;
const MAX_ARRAY_ITEMS = 16;
const MAX_STRING_CHARS = 512;
const MAX_WORK_ITEMS = 512;

type Frame = {
  readonly source: object;
  readonly target: Record<string, unknown> | unknown[];
  readonly depth: number;
};

function sanitizeString(value: string): string {
  return value.length <= MAX_STRING_CHARS
    ? value
    : `${value.slice(0, MAX_STRING_CHARS)}...(${String(value.length)} chars)`;
}

function sanitizeLeaf(
  value: unknown,
  depth: number,
  seen: WeakSet<object>,
  stack: Frame[]
): unknown {
  if (typeof value === 'string') return sanitizeString(value);
  if (value === null || typeof value !== 'object') return value;
  if (value instanceof Error) {
    return { name: value.name, message: sanitizeString(value.message) };
  }
  if (seen.has(value)) return '[Circular]';
  if (depth >= MAX_CONTEXT_DEPTH) return '[MaxDepth]';
  seen.add(value);
  if (Array.isArray(value)) {
    const out: unknown[] = [];
    stack.push({ source: value, target: out, depth: depth + 1 });
    return out;
  }
  const out: Record<string, unknown> = {};
  stack.push({ source: value, target: out, depth: depth + 1 });
  return out;
}

function expandFrame(
  frame: Frame,
  seen: WeakSet<object>,
  stack: Frame[]
): void {
  if (Array.isArray(frame.source) && Array.isArray(frame.target)) {
    const limit = Math.min(frame.source.length, MAX_ARRAY_ITEMS);
    for (let i = 0; i < limit; i++) {
      frame.target.push(
        sanitizeLeaf(frame.source[i], frame.depth, seen, stack)
      );
    }
    if (frame.source.length > MAX_ARRAY_ITEMS) {
      frame.target.push(
        `...(${String(frame.source.length - MAX_ARRAY_ITEMS)} more items)`
      );
    }
    return;
  }
  if (Array.isArray(frame.target)) return;
  const keys = Object.keys(frame.source);
  const limit = Math.min(keys.length, MAX_CONTEXT_KEYS);
  for (let i = 0; i < limit; i++) {
    const key = keys[i];
    if (key === undefined) continue;
    frame.target[key] = sanitizeLeaf(
      Reflect.get(frame.source, key),
      frame.depth,
      seen,
      stack
    );
  }
  if (keys.length > MAX_CONTEXT_KEYS) {
    frame.target['__truncatedKeys'] = keys.length - MAX_CONTEXT_KEYS;
  }
}

export function sanitizeContext(
  context: Record<string, unknown> | undefined
): Record<string, unknown> | undefined {
  if (context === undefined) return undefined;
  const seen = new WeakSet<object>();
  seen.add(context);
  const root: Record<string, unknown> = {};
  const stack: Frame[] = [{ source: context, target: root, depth: 0 }];
  for (let step = 0; step < MAX_WORK_ITEMS; step++) {
    const frame = stack.pop();
    if (frame === undefined) break;
    expandFrame(frame, seen, stack);
  }
  return root;
}
