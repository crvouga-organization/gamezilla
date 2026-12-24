#!/usr/bin/env bun
// @io-wall-ok filesystem process
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import ts from 'typescript';
import { isRecord, isString } from './json-narrow';
import { P10_EXCEPTIONS } from './p10-policy';
import {
  isPureInitializer,
  pruneDeadLocalsAndImports,
} from './refactor-prune-locals';
import {
  applyEdits,
  buildRepoReferenceIndex,
  collectLocalIdentifiers,
  isReferencedExternally,
  listWorkspacePackages,
  normalizeSlash,
  type PackageExportsMap,
  type RepoReferenceIndex,
  type SourceEntry,
  type SpanEdit,
} from './refactor-shared';
import { isRestrictedGovernancePath } from './verify-agent-pr-scope';

export { buildRepoReferenceIndex };

type UnusedExportFinding = {
  readonly file: string;
  readonly kind: 'exports' | 'types';
  readonly name: string;
};

export type UnusedExportResult = {
  readonly changed: boolean;
  readonly text: string;
  readonly unexported: readonly string[];
  readonly deleted: readonly string[];
  readonly skipped: readonly string[];
};

type TransformContext = {
  readonly file: string;
  readonly text: string;
  readonly sf: ts.SourceFile;
  readonly unused: ReadonlySet<string>;
  readonly localRefs: ReadonlySet<string>;
  readonly index: RepoReferenceIndex;
  readonly unexported: string[];
  readonly deleted: string[];
  readonly skipped: string[];
};

const SOURCE_FILE_RE = /\.[cm]?[jt]sx?$/;
const SKIP_PATH_RE =
  /(?:\.stories\.|\.example\.|\.steps\.ts$|\.binding\.ts$|\.d\.ts$|\.generated\.|(?:^|\/)generated\/|(?:^|\/)macro\.[cm]?[jt]sx?$)/;
const EXCEPTION_PATHS: ReadonlySet<string> = new Set(
  P10_EXCEPTIONS.map((entry) => entry.path)
);

function exportModifierOf(node: ts.Node): ts.Modifier | undefined {
  if (!ts.canHaveModifiers(node)) return undefined;
  return ts
    .getModifiers(node)
    ?.find((mod) => mod.kind === ts.SyntaxKind.ExportKeyword);
}

function statementDeleteEnd(text: string, end: number): number {
  let cursor = end;
  if (text[cursor] === '\r') cursor += 1;
  if (text[cursor] === '\n') cursor += 1;
  return cursor;
}

function modifierDeleteEdit(
  text: string,
  sf: ts.SourceFile,
  mod: ts.Modifier
): SpanEdit {
  const start = mod.getStart(sf);
  let end = mod.getEnd();
  if (text[end] === ' ') end += 1;
  return { start, end, replacement: '' };
}

function formatExportClause(
  stmt: ts.ExportDeclaration,
  sf: ts.SourceFile,
  keep: readonly ts.ExportSpecifier[]
): string {
  const prefix = stmt.isTypeOnly ? 'export type { ' : 'export { ';
  const specifiers = keep.map((el) => el.getText(sf)).join(', ');
  const from =
    stmt.moduleSpecifier === undefined
      ? ''
      : ` from ${stmt.moduleSpecifier.getText(sf)}`;
  return `${prefix}${specifiers} }${from};`;
}

function handleExportDeclaration(
  stmt: ts.ExportDeclaration,
  ctx: TransformContext
): SpanEdit | undefined {
  if (
    stmt.exportClause === undefined ||
    !ts.isNamedExports(stmt.exportClause)
  ) {
    return undefined;
  }
  const keep: ts.ExportSpecifier[] = [];
  let changed = false;
  for (const el of stmt.exportClause.elements) {
    const exportedName = el.name.text;
    const unused = ctx.unused.has(exportedName);
    if (unused && !isReferencedExternally(ctx.index, ctx.file, exportedName)) {
      changed = true;
      ctx.deleted.push(exportedName);
    } else {
      if (unused) ctx.skipped.push(exportedName);
      keep.push(el);
    }
  }
  if (!changed) return undefined;
  if (keep.length === 0) {
    return {
      start: stmt.getStart(ctx.sf),
      end: statementDeleteEnd(ctx.text, stmt.getEnd()),
      replacement: '',
    };
  }
  return {
    start: stmt.getStart(ctx.sf),
    end: stmt.getEnd(),
    replacement: formatExportClause(stmt, ctx.sf, keep),
  };
}

function handleNamedDeclaration(
  stmt:
    | ts.FunctionDeclaration
    | ts.ClassDeclaration
    | ts.TypeAliasDeclaration
    | ts.InterfaceDeclaration,
  exportMod: ts.Modifier,
  ctx: TransformContext
): SpanEdit | undefined {
  const name = stmt.name?.text;
  if (name === undefined || !ctx.unused.has(name)) return undefined;
  if (isReferencedExternally(ctx.index, ctx.file, name)) {
    ctx.skipped.push(name);
    return undefined;
  }
  if (ctx.localRefs.has(name)) {
    ctx.unexported.push(name);
    return modifierDeleteEdit(ctx.text, ctx.sf, exportMod);
  }
  ctx.deleted.push(name);
  return {
    start: stmt.getStart(ctx.sf),
    end: statementDeleteEnd(ctx.text, stmt.getEnd()),
    replacement: '',
  };
}

function handleSingleVariableDecl(
  stmt: ts.VariableStatement,
  decl: ts.VariableDeclaration,
  exportMod: ts.Modifier,
  ctx: TransformContext
): SpanEdit | undefined {
  if (!ts.isIdentifier(decl.name)) return undefined;
  const name = decl.name.text;
  if (!ctx.unused.has(name)) return undefined;
  if (isReferencedExternally(ctx.index, ctx.file, name)) {
    ctx.skipped.push(name);
    return undefined;
  }
  if (ctx.localRefs.has(name)) {
    ctx.unexported.push(name);
    return modifierDeleteEdit(ctx.text, ctx.sf, exportMod);
  }
  if (decl.initializer !== undefined && isPureInitializer(decl.initializer)) {
    ctx.deleted.push(name);
    return {
      start: stmt.getStart(ctx.sf),
      end: statementDeleteEnd(ctx.text, stmt.getEnd()),
      replacement: '',
    };
  }
  ctx.skipped.push(name);
  return undefined;
}

function formatSplitVariableLine(
  keyword: string,
  decl: ts.VariableDeclaration,
  ctx: TransformContext
): string | undefined {
  const declText = decl.getText(ctx.sf);
  if (!ts.isIdentifier(decl.name)) return `export ${keyword} ${declText};`;
  const name = decl.name.text;
  if (
    !ctx.unused.has(name) ||
    isReferencedExternally(ctx.index, ctx.file, name)
  ) {
    if (ctx.unused.has(name)) ctx.skipped.push(name);
    return `export ${keyword} ${declText};`;
  }
  if (ctx.localRefs.has(name)) {
    ctx.unexported.push(name);
    return `${keyword} ${declText};`;
  }
  if (decl.initializer !== undefined && isPureInitializer(decl.initializer)) {
    ctx.deleted.push(name);
    return undefined;
  }
  ctx.skipped.push(name);
  return `export ${keyword} ${declText};`;
}

function handleVariableStatement(
  stmt: ts.VariableStatement,
  exportMod: ts.Modifier,
  ctx: TransformContext
): SpanEdit | undefined {
  const decls = stmt.declarationList.declarations;
  if (decls.length === 1 && decls[0] !== undefined) {
    return handleSingleVariableDecl(stmt, decls[0], exportMod, ctx);
  }
  const touchesUnused = decls.some(
    (d) => ts.isIdentifier(d.name) && ctx.unused.has(d.name.text)
  );
  if (!touchesUnused) return undefined;
  const keyword =
    (stmt.declarationList.flags & ts.NodeFlags.Const) !== 0 ? 'const' : 'let';
  const lines: string[] = [];
  for (const decl of decls) {
    const line = formatSplitVariableLine(keyword, decl, ctx);
    if (line !== undefined) lines.push(line);
  }
  return {
    start: stmt.getStart(ctx.sf),
    end: stmt.getEnd(),
    replacement: lines.join('\n'),
  };
}

function statementEdit(
  stmt: ts.Statement,
  ctx: TransformContext
): SpanEdit | undefined {
  if (ts.isExportDeclaration(stmt)) {
    return handleExportDeclaration(stmt, ctx);
  }
  const exportMod = exportModifierOf(stmt);
  if (exportMod === undefined) return undefined;
  if (ts.isVariableStatement(stmt)) {
    return handleVariableStatement(stmt, exportMod, ctx);
  }
  if (
    ts.isFunctionDeclaration(stmt) ||
    ts.isClassDeclaration(stmt) ||
    ts.isTypeAliasDeclaration(stmt) ||
    ts.isInterfaceDeclaration(stmt)
  ) {
    return handleNamedDeclaration(stmt, exportMod, ctx);
  }
  return undefined;
}

export function refactorUnusedExportsInText(input: {
  readonly file: string;
  readonly text: string;
  readonly unusedNames: readonly string[];
  readonly index: RepoReferenceIndex;
}): UnusedExportResult {
  const kind = input.file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(
    input.file,
    input.text,
    ts.ScriptTarget.Latest,
    true,
    kind
  );
  const ctx: TransformContext = {
    file: input.file,
    text: input.text,
    sf,
    unused: new Set(input.unusedNames),
    localRefs: collectLocalIdentifiers(sf),
    index: input.index,
    unexported: [],
    deleted: [],
    skipped: [],
  };
  const edits: SpanEdit[] = [];
  for (const stmt of sf.statements) {
    const edit = statementEdit(stmt, ctx);
    if (edit !== undefined) edits.push(edit);
  }
  if (edits.length === 0) {
    return {
      changed: false,
      text: input.text,
      unexported: ctx.unexported,
      deleted: ctx.deleted,
      skipped: ctx.skipped,
    };
  }
  const nextText = applyEdits(input.text, edits);
  const pruned = pruneDeadLocalsAndImports(input.file, nextText);
  if (!pruned.ok) {
    return {
      changed: false,
      text: input.text,
      unexported: [],
      deleted: [],
      skipped: [...input.unusedNames],
    };
  }
  return {
    changed: pruned.text !== input.text,
    text: pruned.text,
    unexported: ctx.unexported,
    deleted: ctx.deleted,
    skipped: ctx.skipped,
  };
}

function extractExportTargets(value: unknown): readonly string[] {
  const out: string[] = [];
  const stack: unknown[] = [value];
  for (let steps = 0; steps < 256 && stack.length > 0; steps += 1) {
    const item = stack.pop();
    if (typeof item === 'string') {
      out.push(item);
    } else if (Array.isArray(item)) {
      stack.push(...item);
    } else if (isRecord(item)) {
      stack.push(...Object.values(item));
    }
  }
  return out;
}

function loadPackageExportsMap(root: string): PackageExportsMap {
  const map = new Map<
    string,
    {
      readonly dir: string;
      readonly entries: ReadonlyMap<string, readonly string[]>;
    }
  >();
  for (const dir of listWorkspacePackages(root)) {
    const raw: unknown = JSON.parse(
      readFileSync(join(root, dir, 'package.json'), 'utf8')
    );
    if (!isRecord(raw) || !isString(raw['name']) || !isRecord(raw['exports']))
      continue;
    const entries = new Map<string, readonly string[]>();
    for (const [key, val] of Object.entries(raw['exports'])) {
      const targets = extractExportTargets(val);
      if (targets.length > 0) entries.set(key, targets);
    }
    map.set(raw['name'], { dir, entries });
  }
  return map;
}

function isEligibleFile(
  file: string,
  includeRestricted: boolean,
  pathFilter?: string
): boolean {
  if (!SOURCE_FILE_RE.test(file) || SKIP_PATH_RE.test(file)) return false;
  if (EXCEPTION_PATHS.has(file)) return false;
  if (!includeRestricted && isRestrictedGovernancePath(file)) return false;
  if (pathFilter !== undefined && !file.startsWith(pathFilter)) return false;
  return true;
}

function findingsForKind(
  file: string,
  kind: 'exports' | 'types',
  list: unknown
): readonly UnusedExportFinding[] {
  if (!Array.isArray(list)) return [];
  const out: UnusedExportFinding[] = [];
  for (const item of list) {
    if (isRecord(item) && isString(item['name'])) {
      out.push({ file, kind, name: item['name'] });
    }
  }
  return out;
}

function parseKnipFindings(raw: unknown): readonly UnusedExportFinding[] {
  if (!isRecord(raw) || !Array.isArray(raw['issues'])) {
    throw new Error('Invalid Knip report: expected issues array');
  }
  const findings: UnusedExportFinding[] = [];
  for (const issue of raw['issues']) {
    if (!isRecord(issue) || !isString(issue['file'])) continue;
    const file = normalizeSlash(issue['file']);
    findings.push(...findingsForKind(file, 'exports', issue['exports']));
    findings.push(...findingsForKind(file, 'types', issue['types']));
  }
  return findings;
}

function listTrackedSources(root: string): readonly SourceEntry[] {
  const listed = execFileSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
  );
  const entries: SourceEntry[] = [];
  for (const rel of listed.split('\0')) {
    const isWrangler =
      rel === 'wrangler.toml' || rel.endsWith('/wrangler.toml');
    if (!SOURCE_FILE_RE.test(rel) && !isWrangler) continue;
    const abs = join(root, rel);
    if (!existsSync(abs)) continue;
    entries.push({
      path: normalizeSlash(rel),
      text: readFileSync(abs, 'utf8'),
    });
  }
  return entries;
}

export function runUnusedExportsRefactor(options: {
  readonly root: string;
  readonly reportPath: string;
  readonly mode: 'check' | 'write';
  readonly includeRestricted?: boolean;
  readonly pathFilter?: string;
}): {
  readonly filesChanged: number;
  readonly unexported: number;
  readonly deleted: number;
  readonly skipped: number;
} {
  const raw: unknown = JSON.parse(readFileSync(options.reportPath, 'utf8'));
  const byFile = new Map<string, Set<string>>();
  for (const f of parseKnipFindings(raw)) {
    if (
      !isEligibleFile(
        f.file,
        options.includeRestricted === true,
        options.pathFilter
      )
    ) {
      continue;
    }
    const set = byFile.get(f.file) ?? new Set<string>();
    set.add(f.name);
    byFile.set(f.file, set);
  }
  const index = buildRepoReferenceIndex(
    listTrackedSources(options.root),
    loadPackageExportsMap(options.root)
  );
  let filesChanged = 0;
  let unexported = 0;
  let deleted = 0;
  let skipped = 0;
  for (const [file, names] of [...byFile.entries()].sort()) {
    const abs = join(options.root, file);
    if (!existsSync(abs)) continue;
    const res = refactorUnusedExportsInText({
      file,
      text: readFileSync(abs, 'utf8'),
      unusedNames: [...names],
      index,
    });
    unexported += res.unexported.length;
    deleted += res.deleted.length;
    skipped += res.skipped.length;
    if (!res.changed) continue;
    filesChanged += 1;
    if (options.mode === 'write') writeFileSync(abs, res.text, 'utf8');
  }
  return { filesChanged, unexported, deleted, skipped };
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const pathIdx = argv.indexOf('--path');
  const reportIdx = argv.indexOf('--report');
  const pathFilter = pathIdx >= 0 ? argv[pathIdx + 1] : undefined;
  const reportVal = reportIdx >= 0 ? argv[reportIdx + 1] : undefined;
  const mode = argv.includes('--write') ? 'write' : 'check';
  const root = join(dirname(import.meta.dir), '../../../../libs');
  const summary = runUnusedExportsRefactor({
    root,
    reportPath: join(root, reportVal ?? '.cache/architecture/unused.json'),
    mode,
    includeRestricted: argv.includes('--include-restricted'),
    ...(pathFilter === undefined ? {} : { pathFilter }),
  });
  process.stdout.write(
    `refactor-unused-exports (${mode}): files=${String(summary.filesChanged)} unexported=${String(summary.unexported)} deleted=${String(summary.deleted)} skipped=${String(summary.skipped)}\n`
  );
}
