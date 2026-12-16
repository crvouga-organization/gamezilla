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

type CommentScanState =
  | { readonly mode: 'code' }
  | {
      readonly mode: 'quote';
      readonly quote: string;
      readonly escaped: boolean;
    }
  | { readonly mode: 'line' }
  | {
      readonly mode: 'block';
      readonly ignoreNext: boolean;
      readonly prevStar: boolean;
    };

type CommentStep = {
  readonly emit: string;
  readonly nextState: CommentScanState;
};

function stepQuoteState(
  ch: string,
  state: Extract<CommentScanState, { readonly mode: 'quote' }>
): CommentStep {
  if (state.escaped) {
    return {
      emit: ch,
      nextState: { mode: 'quote', quote: state.quote, escaped: false },
    };
  }
  if (ch === '\\') {
    return {
      emit: ch,
      nextState: { mode: 'quote', quote: state.quote, escaped: true },
    };
  }
  if (ch === state.quote) {
    return { emit: ch, nextState: { mode: 'code' } };
  }
  return { emit: ch, nextState: state };
}

function stepBlockState(
  ch: string,
  state: Extract<CommentScanState, { readonly mode: 'block' }>
): CommentStep {
  if (state.ignoreNext) {
    return {
      emit: '',
      nextState: { mode: 'block', ignoreNext: false, prevStar: false },
    };
  }
  if (ch === '/' && state.prevStar) {
    return { emit: ' ', nextState: { mode: 'code' } };
  }
  return {
    emit: '',
    nextState: { mode: 'block', ignoreNext: false, prevStar: ch === '*' },
  };
}

function stepCodeState(ch: string, next: string): CommentStep {
  if (ch === "'" || ch === '"' || ch === '`') {
    return {
      emit: ch,
      nextState: { mode: 'quote', quote: ch, escaped: false },
    };
  }
  if (ch === '/' && next === '/') {
    return { emit: '', nextState: { mode: 'line' } };
  }
  if (ch === '/' && next === '*') {
    return {
      emit: '',
      nextState: { mode: 'block', ignoreNext: true, prevStar: false },
    };
  }
  return { emit: ch, nextState: { mode: 'code' } };
}

export function stripJsComments(code: string): string {
  let out = '';
  let state: CommentScanState = { mode: 'code' };
  for (let i = 0; i < code.length; i += 1) {
    const ch = code[i] ?? '';
    const next = code[i + 1] ?? '';
    let step: CommentStep;
    switch (state.mode) {
      case 'quote':
        step = stepQuoteState(ch, state);
        break;
      case 'line':
        step =
          ch === '\n'
            ? { emit: '\n', nextState: { mode: 'code' } }
            : { emit: '', nextState: state };
        break;
      case 'block':
        step = stepBlockState(ch, state);
        break;
      default:
        step = stepCodeState(ch, next);
        break;
    }
    out += step.emit;
    state = step.nextState;
  }
  return out;
}

function addNamedSpecifier(result: Map<string, string>, raw: string): void {
  const item = raw.trim();
  if (item === '' || item.startsWith('type ')) return;
  const aliased = /^([\w$]+)\s+as\s+([\w$]+)$/.exec(item);
  if (aliased !== null) {
    const source = aliased[1];
    const target = aliased[2];
    if (source !== undefined && target !== undefined)
      result.set(target, source);
    return;
  }
  if (/^[\w$]+$/.test(item)) result.set(item, item);
}

function parseNamedSpecifiers(inner: string): ReadonlyMap<string, string> {
  const result = new Map<string, string>();
  for (const raw of inner.split(',')) {
    addNamedSpecifier(result, raw);
  }
  return result;
}

export function parsePureBarrelReexports(
  code: string
): readonly BarrelReexport[] | null {
  const stripped = stripJsComments(code);
  const reexports: BarrelReexport[] = [];
  let remaining = stripped.replace(/^[\s;]+/, '');
  for (let step = 0; step <= stripped.length; step += 1) {
    if (remaining.length === 0) return reexports;
    const exportType =
      /^export\s+type\s+\{[^}]*\}\s*from\s*(['"])[^'"]+\1/.exec(remaining);
    if (exportType !== null) {
      remaining = remaining.slice(exportType[0].length).replace(/^[\s;]+/, '');
      continue;
    }
    const match = /^export\s+\{([^}]*)\}\s*from\s*(['"])([^'"]+)\2/.exec(
      remaining
    );
    if (match === null) return null;
    reexports.push({
      spec: match[3] ?? '',
      bindings: parseNamedSpecifiers(match[1] ?? ''),
    });
    remaining = remaining.slice(match[0].length).replace(/^[\s;]+/, '');
  }
  return remaining.length === 0 ? reexports : null;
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
    for (const source of parseNamedSpecifiers(inner).values()) {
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

function collectImportDemands(
  stripped: string,
  demands: Map<string, ImportDemand>
): void {
  const importPattern =
    /(?:^|[;\n])\s*import\s+(?:type\s+(?:[^'"\n;]+\s+from\s+)?(['"])([^'"]+)\1|(['"])([^'"]+)\3|(\*\s+as\s+[\w$]+|[\w$]+(?:\s*,\s*(?:\*\s+as\s+[\w$]+|\{[^}]*\}))?|\{[^}]*\})\s+from\s*(['"])([^'"]+)\6)/g;
  for (const match of stripped.matchAll(importPattern)) {
    if (match[2] !== undefined) continue;
    const bareSpec = match[4];
    if (bareSpec !== undefined) {
      addDemand(demands, bareSpec, '*');
      continue;
    }
    addDemand(demands, match[7] ?? '', parseImportClause(match[5] ?? ''));
  }
}

function collectReexportDemands(
  stripped: string,
  demands: Map<string, ImportDemand>
): void {
  const reexportStar =
    /(?:^|[;\n])\s*export\s+\*(?:\s+as\s+[\w$]+)?\s+from\s*(['"])([^'"]+)\1/g;
  for (const match of stripped.matchAll(reexportStar)) {
    addDemand(demands, match[2] ?? '', '*');
  }
  const reexportNamed =
    /(?:^|[;\n])\s*export\s+(?!type\b)\{([^}]*)\}\s*from\s*(['"])([^'"]+)\2/g;
  for (const match of stripped.matchAll(reexportNamed)) {
    const names = new Set(parseNamedSpecifiers(match[1] ?? '').values());
    addDemand(demands, match[3] ?? '', names);
  }
}

export function parseModuleSpecDemands(
  code: string
): ReadonlyMap<string, ImportDemand> {
  const stripped = stripJsComments(code);
  const demands = new Map<string, ImportDemand>();
  collectImportDemands(stripped, demands);
  collectReexportDemands(stripped, demands);
  return demands;
}
