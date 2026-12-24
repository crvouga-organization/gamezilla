export type YamlLocation = {
  readonly line: number;
  readonly column: number;
};

type YamlDiagnostic = {
  readonly code:
    | 'YAML_SYNTAX_ERROR'
    | 'YAML_TAG_FORBIDDEN'
    | 'YAML_ALIAS_FORBIDDEN'
    | 'YAML_DUPLICATE_KEY'
    | 'YAML_UNSAFE_KEY';
  readonly path: string;
  readonly fieldPath: string;
  readonly line: number;
  readonly column: number;
  readonly reason: string;
  readonly next: string;
};

export type ParsedStrictYaml =
  | {
      readonly ok: true;
      readonly value: unknown;
      readonly locations: ReadonlyMap<string, YamlLocation>;
    }
  | {
      readonly ok: false;
      readonly diagnostics: readonly YamlDiagnostic[];
    };

const UNSAFE_KEYS: ReadonlySet<string> = new Set([
  '__proto__',
  'constructor',
  'prototype',
]);

const CUSTOM_TAG_PATTERN = /(?:^|\s)(![A-Za-z0-9_!/-]+)/;
const ANCHOR_OR_ALIAS_PATTERN = /(?:^|:\s+|\s)([&*][A-Za-z0-9_-]+)/;
const MERGE_KEY_PATTERN = /^\s*<<\s*:/;
const KEY_LINE_PATTERN =
  /^(\s*)(?:'([^']+)'|"([^"]+)"|([^:\s][^:]*?))\s*:(.*)$/;

type QuoteState = { inSingle: boolean; inDouble: boolean; escaped: boolean };

function advanceQuoteState(state: QuoteState, ch: string): boolean {
  if (state.escaped) {
    state.escaped = false;
    return false;
  }
  if (state.inDouble && ch === '\\') {
    state.escaped = true;
    return false;
  }
  if (!state.inDouble && ch === "'") {
    state.inSingle = !state.inSingle;
    return false;
  }
  if (!state.inSingle && ch === '"') {
    state.inDouble = !state.inDouble;
    return false;
  }
  return !state.inSingle && !state.inDouble;
}

function stripQuoted(raw: string): string {
  const state: QuoteState = {
    inSingle: false,
    inDouble: false,
    escaped: false,
  };
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i] ?? '';
    if (advanceQuoteState(state, ch)) out += ch;
  }
  return out;
}

function stripLineComment(raw: string): string {
  const state: QuoteState = {
    inSingle: false,
    inDouble: false,
    escaped: false,
  };
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i] ?? '';
    const unquoted = advanceQuoteState(state, ch);
    if (unquoted && ch === '#' && (i === 0 || /\s/.test(raw[i - 1] ?? ''))) {
      return raw.slice(0, i);
    }
  }
  return raw;
}

function checkForbiddenTokens(
  line: string,
  lineNumber: number,
  filePath: string
): YamlDiagnostic[] {
  const diagnostics: YamlDiagnostic[] = [];
  const unquoted = stripQuoted(line);
  if (/^\t/.test(line) || /^ +\t/.test(line)) {
    diagnostics.push({
      code: 'YAML_SYNTAX_ERROR',
      path: filePath,
      fieldPath: '',
      line: lineNumber,
      column: line.indexOf('\t') + 1,
      reason: 'Tabs are not allowed for YAML indentation.',
      next: `Replace tabs with two spaces at ${filePath}:${String(lineNumber)}.`,
    });
  }
  const tagMatch = CUSTOM_TAG_PATTERN.exec(unquoted);
  if (tagMatch !== null) {
    diagnostics.push({
      code: 'YAML_TAG_FORBIDDEN',
      path: filePath,
      fieldPath: '',
      line: lineNumber,
      column: tagMatch.index + 1,
      reason: `Custom YAML tag "${tagMatch[1] ?? '!'}" is forbidden.`,
      next: `Use plain JSON-compatible YAML values at ${filePath}:${String(lineNumber)}.`,
    });
  }
  if (MERGE_KEY_PATTERN.test(unquoted)) {
    diagnostics.push({
      code: 'YAML_ALIAS_FORBIDDEN',
      path: filePath,
      fieldPath: '',
      line: lineNumber,
      column: line.indexOf('<<') + 1,
      reason: 'YAML merge keys (<<) are forbidden.',
      next: `Declare keys explicitly without merge aliases at ${filePath}:${String(lineNumber)}.`,
    });
  }
  const aliasMatch = ANCHOR_OR_ALIAS_PATTERN.exec(unquoted);
  if (aliasMatch !== null) {
    diagnostics.push({
      code: 'YAML_ALIAS_FORBIDDEN',
      path: filePath,
      fieldPath: '',
      line: lineNumber,
      column: aliasMatch.index + 1,
      reason: `YAML anchor or alias "${aliasMatch[1] ?? ''}" is forbidden.`,
      next: `Reference shared sounds by their sound ID instead of YAML aliases at ${filePath}:${String(lineNumber)}.`,
    });
  }
  return diagnostics;
}

type Frame = {
  readonly indent: number;
  readonly pathPrefix: string;
  readonly seenKeys: Map<string, number>;
};

type ScanState = {
  readonly filePath: string;
  readonly stack: Frame[];
  readonly locations: Map<string, YamlLocation>;
  readonly diagnostics: YamlDiagnostic[];
};

function unwindStackToIndent(stack: Frame[], indent: number): void {
  const depth = stack.length;
  for (let step = 0; step < depth; step += 1) {
    if (stack.length <= 1) break;
    const top = stack.at(-1);
    if (top === undefined || top.indent < indent) break;
    stack.pop();
  }
}

function recordKeyChecks(args: {
  readonly state: ScanState;
  readonly parent: Frame;
  readonly key: string;
  readonly fieldPath: string;
  readonly lineNumber: number;
  readonly column: number;
}): void {
  const { state, parent, key, fieldPath, lineNumber, column } = args;
  if (UNSAFE_KEYS.has(key)) {
    state.diagnostics.push({
      code: 'YAML_UNSAFE_KEY',
      path: state.filePath,
      fieldPath,
      line: lineNumber,
      column,
      reason: `Unsafe property key "${key}" is forbidden.`,
      next: `Remove key "${key}" at ${state.filePath}:${String(lineNumber)}:${String(column)}.`,
    });
  }
  const firstSeen = parent.seenKeys.get(key);
  if (firstSeen !== undefined) {
    state.diagnostics.push({
      code: 'YAML_DUPLICATE_KEY',
      path: state.filePath,
      fieldPath,
      line: lineNumber,
      column,
      reason: `Duplicate YAML key "${key}" (first defined at line ${String(firstSeen)}).`,
      next: `Remove or rename duplicate key "${key}" at ${state.filePath}:${String(lineNumber)}:${String(column)}.`,
    });
    return;
  }
  parent.seenKeys.set(key, lineNumber);
  state.locations.set(fieldPath, { line: lineNumber, column });
}

function processMappingLine(
  state: ScanState,
  content: string,
  lineNumber: number
): void {
  const match = KEY_LINE_PATTERN.exec(content);
  if (match === null) return;
  const indent = (match[1] ?? '').length;
  const key = (match[2] ?? match[3] ?? match[4] ?? '').trim();
  const rest = (match[5] ?? '').trim();
  unwindStackToIndent(state.stack, indent);
  const parent = state.stack.at(-1);
  if (parent === undefined) return;
  const fieldPath =
    parent.pathPrefix.length > 0 ? `${parent.pathPrefix}.${key}` : key;
  recordKeyChecks({
    state,
    parent,
    key,
    fieldPath,
    lineNumber,
    column: indent + 1,
  });
  if (rest.length === 0) {
    state.stack.push({ indent, pathPrefix: fieldPath, seenKeys: new Map() });
  }
}

function scanMappings(
  lines: readonly string[],
  filePath: string
): {
  readonly diagnostics: readonly YamlDiagnostic[];
  readonly locations: ReadonlyMap<string, YamlLocation>;
} {
  const state: ScanState = {
    filePath,
    stack: [{ indent: -1, pathPrefix: '', seenKeys: new Map() }],
    locations: new Map(),
    diagnostics: [],
  };
  for (let index = 0; index < lines.length; index += 1) {
    const lineNumber = index + 1;
    const content = stripLineComment(lines[index] ?? '').trimEnd();
    if (content.trim().length === 0) continue;
    state.diagnostics.push(
      ...checkForbiddenTokens(content, lineNumber, filePath)
    );
    processMappingLine(state, content, lineNumber);
  }
  return { diagnostics: state.diagnostics, locations: state.locations };
}

function parseWithBunYaml(
  text: string,
  filePath: string
):
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly diagnostic: YamlDiagnostic } {
  try {
    return { ok: true, value: Bun.YAML.parse(text) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      diagnostic: {
        code: 'YAML_SYNTAX_ERROR',
        path: filePath,
        fieldPath: '',
        line: 1,
        column: 1,
        reason: `Invalid YAML syntax: ${message}`,
        next: `Fix the YAML syntax error in ${filePath}.`,
      },
    };
  }
}

export function parseStrictYaml(
  text: string,
  filePath = 'platform/sounds/sounds-shared/sounds.yaml'
): ParsedStrictYaml {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const scanned = scanMappings(lines, filePath);
  const parsed = parseWithBunYaml(text, filePath);
  if (!parsed.ok) {
    return {
      ok: false,
      diagnostics: [...scanned.diagnostics, parsed.diagnostic],
    };
  }
  if (scanned.diagnostics.length > 0) {
    return { ok: false, diagnostics: scanned.diagnostics };
  }
  return { ok: true, value: parsed.value, locations: scanned.locations };
}
