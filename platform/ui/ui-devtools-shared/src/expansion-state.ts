import { classifyValue, entriesOf, isContainer } from './json-view-logic';
import { walkPreorder } from './tree-walk';

export type JsonPath = readonly (string | number)[];

export function encodePath(path: JsonPath): string {
  return JSON.stringify(path);
}

export function formatPathLabel(path: JsonPath): string {
  let out = '$';
  for (const segment of path) {
    if (typeof segment === 'number') {
      out += `[${segment.toString()}]`;
    } else if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(segment)) {
      out += `.${segment}`;
    } else {
      out += `[${JSON.stringify(segment)}]`;
    }
  }
  return out;
}

type JsonEntry = {
  readonly value: unknown;
  readonly path: JsonPath;
  readonly depth: number;
};

function jsonEntryChildren(entry: JsonEntry): readonly JsonEntry[] {
  return entriesOf(entry.value, classifyValue(entry.value)).map(
    ([key, value]) => ({
      value,
      path: [...entry.path, key],
      depth: entry.depth + 1,
    })
  );
}

export function collectAllContainerPaths(
  root: unknown,
  options: { maxDepth?: number; formatPath?: (path: JsonPath) => string } = {}
): string[] {
  const maxDepth = options.maxDepth ?? Infinity;
  const formatPath = options.formatPath ?? encodePath;
  const out: string[] = [];
  const seen = new WeakSet<object>();
  walkPreorder(
    [{ value: root, path: [], depth: 0 }],
    jsonEntryChildren,
    (entry) => {
      if (!isContainer(classifyValue(entry.value))) return false;
      if (typeof entry.value === 'object' && entry.value !== null) {
        if (seen.has(entry.value)) return false;
        seen.add(entry.value);
      }
      out.push(formatPath(entry.path));
      return entry.depth < maxDepth;
    }
  );
  return out;
}

type JsonExpansionBaseline = 'depth' | 'all' | 'none';

export type JsonExpansionState = {
  readonly baseline: JsonExpansionBaseline;
  readonly overrides: Readonly<Record<string, boolean>>;
};

export const JSON_EXPANSION_INITIAL: JsonExpansionState = {
  baseline: 'depth',
  overrides: {},
};

export function resolveExpanded(
  state: JsonExpansionState,
  path: JsonPath,
  initialDepth: number
): boolean {
  const override = state.overrides[encodePath(path)];
  if (override !== undefined) return override;
  if (state.baseline === 'all') return true;
  if (state.baseline === 'none') return false;
  return path.length < initialDepth;
}

export function toggleExpansion(
  state: JsonExpansionState,
  path: JsonPath,
  initialDepth: number
): JsonExpansionState {
  const current = resolveExpanded(state, path, initialDepth);
  return {
    baseline: state.baseline,
    overrides: { ...state.overrides, [encodePath(path)]: !current },
  };
}

export function expandAllState(
  value: unknown,
  expandAllMaxDepth: number
): JsonExpansionState {
  const overrides: Record<string, boolean> = {};
  for (const p of collectAllContainerPaths(value, {
    maxDepth: expandAllMaxDepth,
  })) {
    overrides[p] = true;
  }
  return { baseline: 'all', overrides };
}

export function collapseAllState(): JsonExpansionState {
  return { baseline: 'none', overrides: { [encodePath([])]: false } };
}
