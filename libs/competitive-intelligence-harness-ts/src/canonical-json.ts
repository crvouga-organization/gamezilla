const LINE_WIDTH = 80;
const MAX_DEPTH = 16;

type Frame = {
  readonly depth: number;
  readonly prefix: number;
};

function isScalar(value: unknown): boolean {
  return value === null || typeof value !== 'object';
}

function inlineArray(value: readonly unknown[], frame: Frame): string | null {
  if (!value.every(isScalar)) return null;
  const text = `[${value.map((entry) => JSON.stringify(entry)).join(', ')}]`;
  return frame.depth * 2 + frame.prefix + Bun.stringWidth(text) + 1 <=
    LINE_WIDTH
    ? text
    : null;
}

function open(value: unknown): string {
  return Array.isArray(value) ? '[' : '{';
}

function close(value: unknown): string {
  return Array.isArray(value) ? ']' : '}';
}

type Task =
  | { readonly text: string }
  | {
      readonly value: unknown;
      readonly depth: number;
      readonly prefix: number;
    };

function childTasks(value: object, depth: number): Task[] {
  const pad = '  '.repeat(depth + 1);
  const entries: (readonly [string, unknown])[] = Array.isArray(value)
    ? value.map((entry: unknown) => ['', entry])
    : Object.entries(value)
        .filter(([, entry]) => entry !== undefined)
        .map(([key, entry]) => [`${JSON.stringify(key)}: `, entry]);
  return entries.flatMap(([key, entry], index): Task[] => [
    { text: `\n${pad}${key}` },
    {
      value: entry,
      depth: depth + 1,
      prefix: key.length + (index < entries.length - 1 ? 0 : -1),
    },
    { text: index < entries.length - 1 ? ',' : '' },
  ]);
}

function render(task: Task, stack: Task[]): string {
  if ('text' in task) return task.text;
  const { value, depth, prefix } = task;
  if (depth > MAX_DEPTH) throw new Error('canonical JSON nests too deeply');
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Object.keys(value).length === 0) return `${open(value)}${close(value)}`;
  const inline = Array.isArray(value)
    ? inlineArray(value, { depth, prefix })
    : null;
  if (inline !== null) return inline;
  stack.push({ text: `\n${'  '.repeat(depth)}${close(value)}` });
  for (const child of childTasks(value, depth).reverse()) stack.push(child);
  return open(value);
}

const MAX_TASKS = 2_000_000;

export function canonicalJson(value: unknown): string {
  const stack: Task[] = [{ value, depth: 0, prefix: 0 }];
  let output = '';
  for (let count = 0; count < MAX_TASKS; count += 1) {
    const task = stack.pop();
    if (task === undefined) return `${output}\n`;
    output += render(task, stack);
  }
  throw new Error('canonical JSON is too large');
}
