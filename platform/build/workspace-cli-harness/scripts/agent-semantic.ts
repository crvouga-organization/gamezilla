// @io-wall-ok process

import { relative, resolve } from 'node:path';
import { slashPath } from '@platform/os-shared/slash-path';
import ts from 'typescript';
import { compilerOptions, graph, traverse } from './agent-graph';
import type { Options, Report } from './agent-output';
import { definitions, type Hit, qualified } from './agent-symbols';

function service(roots: string[]) {
  const opts = compilerOptions();
  const host: ts.LanguageServiceHost = {
    ...ts.sys,
    useCaseSensitiveFileNames: () => ts.sys.useCaseSensitiveFileNames,
    getCompilationSettings: () => opts,
    getScriptFileNames: () => roots.map((r) => resolve(r)),
    getScriptVersion: () => '0',
    getScriptSnapshot: (path) => {
      const text = ts.sys.readFile(path);
      return text === undefined
        ? undefined
        : ts.ScriptSnapshot.fromString(text);
    },
    getCurrentDirectory: () => process.cwd(),
    getDefaultLibFileName: ts.getDefaultLibFilePath,
  };
  return ts.createLanguageService(host);
}

function callSite(file: ts.SourceFile, pos: number) {
  let node: ts.Node = file;
  for (let i = 0; i < 256; i++) {
    const inner = ts.forEachChild(node, (n) =>
      n.getStart() <= pos && n.end > pos ? n : undefined
    );
    if (!inner) break;
    node = inner;
  }
  return enclosingCaller(node);
}

function enclosingCaller(node: ts.Node) {
  const parent = node.parent;
  if (!parent) return;
  const expression =
    ts.isPropertyAccessExpression(parent) && parent.name === node
      ? parent
      : node;
  const call = expression.parent;
  if (
    call &&
    (ts.isCallExpression(call) || ts.isNewExpression(call)) &&
    call.expression === expression
  )
    return qualified(call) || '<module>';
  return;
}

function callerName(cmd: string, file: ts.SourceFile, pos: number) {
  if (cmd === 'inspect') {
    const name = callSite(file, pos);
    return name ? 'call ' + name : 'ref';
  }
  return cmd === 'callers' ? callSite(file, pos) : '';
}
function uses(
  ls: ts.LanguageService,
  hit: Hit,
  o: Options,
  files: Set<string>
) {
  const cmd = o.cmd;
  const path = resolve(hit.path);
  const results =
    cmd === 'implementations'
      ? ls.getImplementationAtPosition(path, hit.position)
      : ls.getReferencesAtPosition(path, hit.position);
  const program = ls.getProgram();
  const rows: string[] = [];
  for (const item of results ?? []) {
    const p = slashPath(relative('.', item.fileName));
    const file = program?.getSourceFile(item.fileName);
    if (!file || !files.has(p)) continue;
    const pos = item.textSpan.start;
    if (p === hit.path && pos === hit.position) continue;
    const caller = callerName(cmd, file, pos);
    if (caller === undefined) continue;
    const { line, character } = file.getLineAndCharacterOfPosition(pos);
    const excerpt = snippet(file, line, o);
    rows.push(`${p}:${line + 1}:${character + 1} ${caller} ${excerpt}`.trim());
  }
  return [...new Set(rows)].sort();
}
function snippet(file: ts.SourceFile, line: number, o: Options) {
  return o.verbose
    ? file.text
        .slice(file.getPositionOfLineAndCharacter(line, 0))
        .split('\n', 1)
        .join('')
        .trim()
    : '';
}
export function semantic(o: Options, files: string[]): Report {
  const hits = definitions(files, o);
  const hit = hits[0];
  if (!hit)
    return {
      rows: [],
      code: 1,
      note: 'Declaration not found. Try search or Serena.',
    };
  if (hits.length > 1)
    return {
      rows: hits.map((h) => h.line + ' ' + h.name),
      code: 2,
      note: 'Ambiguous. Use --path and qualified name.',
    };
  if (o.cmd === 'symbol') return { rows: [hit.line, ...hit.body.split('\n')] };
  const roots =
    o.cmd === 'signature'
      ? [hit.path]
      : [...traverse(graph(files).reverse, hit.path, files.length).keys()];
  const ls = service(roots);
  try {
    if (o.cmd === 'signature') return { rows: signature(ls, hit) };
    const rows = uses(ls, hit, o, new Set(files));
    if (o.cmd === 'inspect') rows.unshift(...signature(ls, hit));
    return { rows, note: hit.line + ' ' + o.cmd + ' in static import closure' };
  } finally {
    ls.dispose();
  }
}

function signature(ls: ts.LanguageService, hit: Hit) {
  const info = ls.getQuickInfoAtPosition(resolve(hit.path), hit.position);
  if (!info) throw new Error('No signature available');
  return [
    hit.line,
    ts.displayPartsToString(info.displayParts),
    ts.displayPartsToString(info.documentation),
  ].filter(Boolean);
}
