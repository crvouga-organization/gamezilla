export type ImportDemand = ReadonlySet<string> | '*';

export type BarrelReexport = {
  readonly spec: string;
  readonly bindings: ReadonlyMap<string, string>;
};

export function mergeDemand(
  existing: ImportDemand | undefined,
  incoming: ImportDemand
): ImportDemand {
  if (existing === '*' || incoming === '*') return '*';
  if (existing === undefined) return new Set(incoming);
  const merged = new Set(existing);
  for (const name of incoming) merged.add(name);
  return merged;
}

export function stripJsComments(code: string): string {
  let out = '';
  let quote: string | null = null;
  for (let i = 0; i < code.length; i += 1) {
    const ch = code[i] ?? '';
    const next = code[i + 1] ?? '';
    if (quote !== null) {
      out += ch;
      if (ch === '\\') {
        out += next;
        i += 1;
      } else if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      out += ch;
      continue;
    }
    if (ch === '/' && next === '/') {
      const nl = code.indexOf('\n', i + 2);
      if (nl === -1) break;
      out += '\n';
      i = nl;
      continue;
    }
    if (ch === '/' && next === '*') {
      const end = code.indexOf('*/', i + 2);
      if (end === -1) break;
      out += ' ';
      i = end + 1;
      continue;
    }
    out += ch;
  }
  return out;
}

function parseNamedSpecifiers(
  inner: string,
  kind: 'import' | 'export'
): ReadonlyMap<string, string> {
  const result = new Map<string, string>();
  for (const raw of inner.split(',')) {
    const item = raw.trim();
    if (item === '' || item.startsWith('type ')) continue;
    const aliased = /^([\w$]+)\s+as\s+([\w$]+)$/.exec(item);
    if (aliased !== null) {
      const source = aliased[1];
      const target = aliased[2];
      if (source !== undefined && target !== undefined) {
        if (kind === 'import') result.set(target, source);
        else result.set(target, source);
      }
      continue;
    }
    if (/^[\w$]+$/.test(item)) result.set(item, item);
  }
  return result;
}

export function parsePureBarrelReexports(
  code: string
): readonly BarrelReexport[] | null {
  const stripped = stripJsComments(code);
  const reexports: BarrelReexport[] = [];
  let cursor = 0;
  const skipWsOrSemi = (): void => {
    while (cursor < stripped.length) {
      const ch = stripped[cursor] ?? '';
      if (ch === ';' || /\s/.test(ch)) cursor += 1;
      else break;
    }
  };
  skipWsOrSemi();
  while (cursor < stripped.length) {
    const slice = stripped.slice(cursor);
    const exportType = /^export\s+type\s+\{[^}]*\}\s*from\s*(['"])[^'"]+\1/.exec(
      slice
    );
    if (exportType !== null) {
      cursor += exportType[0].length;
      skipWsOrSemi();
      continue;
    }
    const match = /^export\s+\{([^}]*)\}\s*from\s*(['"])([^'"]+)\2/.exec(
      slice
    );
    if (match === null) return null;
    const inner = match[1] ?? '';
    const spec = match[3] ?? '';
    reexports.push({ spec, bindings: parseNamedSpecifiers(inner, 'export') });
    cursor += match[0].length;
    skipWsOrSemi();
  }
  return reexports;
}

function parseImportClause(clause: string): ImportDemand {
  const trimmed = clause.trim();
  if (trimmed.startsWith('type ')) return new Set();
  if (trimmed.includes('*')) return '*';
  const names = new Set<string>();
  const braceStart = trimmed.indexOf('{');
  const defaultPart =
    braceStart === -1 ? trimmed : trimmed.slice(0, braceStart).replace(',', '');
  const def = defaultPart.trim();
  if (def !== '' && /^[\w$]+$/.test(def)) names.add('default');
  if (braceStart !== -1) {
    const braceEnd = trimmed.lastIndexOf('}');
    const inner =
      braceEnd === -1 ? '' : trimmed.slice(braceStart + 1, braceEnd);
    for (const source of parseNamedSpecifiers(inner, 'import').values()) {
      names.add(source);
    }
  }
  return names;
}

function addDemand(
  demands: Map<string, ImportDemand>,
  spec: string,
  incoming: ImportDemand
): void {
  if (spec === '') return;
  demands.set(spec, mergeDemand(demands.get(spec), incoming));
}

export function parseModuleSpecDemands(
  code: string
): ReadonlyMap<string, ImportDemand> {
  const stripped = stripJsComments(code);
  const demands = new Map<string, ImportDemand>();
  const importPattern =
    /(?:^|[;\n])\s*import\s+(?:type\s+(?:[^'"\n;]+\s+from\s+)?(['"])([^'"]+)\1|(['"])([^'"]+)\3|(\*\s+as\s+[\w$]+|[\w$]+(?:\s*,\s*(?:\*\s+as\s+[\w$]+|\{[^}]*\}))?|\{[^}]*\})\s+from\s*(['"])([^'"]+)\6)/g;
  for (const match of stripped.matchAll(importPattern)) {
    const typeSpec = match[2];
    if (typeSpec !== undefined) continue;
    const bareSpec = match[4];
    if (bareSpec !== undefined) {
      addDemand(demands, bareSpec, '*');
      continue;
    }
    const clause = match[5] ?? '';
    const fromSpec = match[7] ?? '';
    addDemand(demands, fromSpec, parseImportClause(clause));
  }
  const reexportStar =
    /(?:^|[;\n])\s*export\s+\*(?:\s+as\s+[\w$]+)?\s+from\s*(['"])([^'"]+)\1/g;
  for (const match of stripped.matchAll(reexportStar)) {
    addDemand(demands, match[2] ?? '', '*');
  }
  const reexportNamed =
    /(?:^|[;\n])\s*export\s+(?!type\b)\{([^}]*)\}\s*from\s*(['"])([^'"]+)\2/g;
  for (const match of stripped.matchAll(reexportNamed)) {
    const names = new Set(
      parseNamedSpecifiers(match[1] ?? '', 'export').values()
    );
    addDemand(demands, match[3] ?? '', names);
  }
  return demands;
}
