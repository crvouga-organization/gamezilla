import ts from 'typescript';
import { evalExpr } from './sql-resolve-eval';
import { registerFns } from './sql-resolve-fn';
import type { Session } from './sql-resolve-session';
import { normalize, readFile } from './sql-resolve-session';
import type { Binding, FileFacts } from './sql-resolve-types';
import {
  EMPTY_LOOPS,
  SQL_FILE,
  SQL_SPEC,
  STEP_LIMIT,
  STEP_LIMIT_DETAIL,
} from './sql-resolve-types';
import { storedBinding } from './sql-resolve-value';
import { moduleOwner } from './workspace-model';

type FactBox = { value: FileFacts | null | undefined };

type LoadPhase =
  | 'start'
  | 'stmt'
  | 'after-import'
  | 'var'
  | 'after-var'
  | 'export'
  | 'after-export';

type LoadJob = {
  path: string;
  box: FactBox;
  phase: LoadPhase;
  previousPath: string;
  source: ts.SourceFile | null;
  exports: Map<string, Binding>;
  local: Map<string, Binding>;
  exportStatements: ts.Statement[];
  index: number;
  varIndex: number;
  decls: readonly ts.VariableDeclaration[];
  declName: string;
  child: FactBox;
  importNode: ts.ImportDeclaration | null;
  exportNode: ts.Statement | null;
};

export function loadModule(session: Session, path: string): FileFacts | null {
  const box: FactBox = { value: undefined };
  const stack: LoadJob[] = [loadStart(path, box)];
  for (let steps = 0; steps < STEP_LIMIT; steps += 1) {
    if (stack.length === 0) return box.value === undefined ? null : box.value;
    const job = stack.pop();
    if (job === undefined) return null;
    stepLoad(job, stack, session);
  }
  session.loading.clear();
  session.inlinePath = '';
  session.issues.push({
    path,
    line: 1,
    rule: 'sql-unsupported',
    detail: STEP_LIMIT_DETAIL,
  });
  return null;
}

function loadStart(path: string, box: FactBox): LoadJob {
  return {
    path,
    box,
    phase: 'start',
    previousPath: '',
    source: null,
    exports: new Map(),
    local: new Map(),
    exportStatements: [],
    index: 0,
    varIndex: 0,
    decls: [],
    declName: '',
    child: { value: undefined },
    importNode: null,
    exportNode: null,
  };
}

function stepLoad(job: LoadJob, stack: LoadJob[], session: Session): void {
  if (stepLoadEarly(job, stack, session)) return;
  stepLoadLate(job, stack, session);
}

function stepLoadEarly(
  job: LoadJob,
  stack: LoadJob[],
  session: Session
): boolean {
  if (job.phase === 'start') {
    beginLoad(job, stack, session);
    return true;
  }
  if (job.phase === 'stmt') {
    stepStmt(job, stack, session);
    return true;
  }
  if (job.phase === 'after-import') {
    stepAfterImport(job, stack);
    return true;
  }
  if (job.phase === 'var') {
    stepVar(job, stack, session);
    return true;
  }
  return false;
}

function stepLoadLate(job: LoadJob, stack: LoadJob[], session: Session): void {
  if (job.phase === 'export') {
    stepExport(job, stack, session);
    return;
  }
  if (job.phase === 'after-export') takeExport(job, stack);
}

function beginLoad(job: LoadJob, stack: LoadJob[], session: Session): void {
  const cached = session.facts.get(job.path);
  if (cached !== undefined) {
    job.box.value = cached;
    return;
  }
  if (session.loading.has(job.path)) {
    job.box.value = null;
    return;
  }
  const text = readFile(session, job.path);
  if (text === null) {
    job.box.value = null;
    return;
  }
  session.loading.add(job.path);
  job.previousPath = session.inlinePath;
  session.inlinePath = job.path;
  job.source = parseSource(job.path, text);
  registerFns(session, job.path, job.source);
  job.phase = 'stmt';
  stack.push(job);
}

function parseSource(path: string, text: string): ts.SourceFile {
  return ts.createSourceFile(
    path,
    text,
    ts.ScriptTarget.Latest,
    true,
    path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
}

function stepStmt(job: LoadJob, stack: LoadJob[], session: Session): void {
  const statement = job.source?.statements[job.index];
  if (statement === undefined) {
    job.phase = 'export';
    job.index = 0;
    stack.push(job);
    return;
  }
  if (isExportCandidate(statement)) job.exportStatements.push(statement);
  if (queueImport(job, statement, stack, session)) return;
  if (queueVars(job, statement, stack)) return;
  job.index += 1;
  stack.push(job);
}

function isExportCandidate(statement: ts.Statement): boolean {
  if (ts.isExportDeclaration(statement)) return true;
  if (ts.isVariableStatement(statement))
    return hasModifier(statement, ts.SyntaxKind.ExportKeyword);
  return (
    ts.isFunctionDeclaration(statement) &&
    hasModifier(statement, ts.SyntaxKind.DefaultKeyword)
  );
}

function queueImport(
  job: LoadJob,
  statement: ts.Statement,
  stack: LoadJob[],
  session: Session
): boolean {
  if (!ts.isImportDeclaration(statement)) return false;
  if (!ts.isStringLiteral(statement.moduleSpecifier)) return false;
  const clause = statement.importClause;
  if (clause === undefined || clause.isTypeOnly) return false;
  job.index += 1;
  const resolved = resolveSpecifier(
    session,
    job.path,
    statement.moduleSpecifier.text
  );
  if (resolved === null) {
    stack.push(job);
    return true;
  }
  job.importNode = statement;
  job.phase = 'after-import';
  job.child = { value: undefined };
  stack.push(job);
  stack.push(loadStart(resolved, job.child));
  return true;
}

function stepAfterImport(job: LoadJob, stack: LoadJob[]): void {
  if (job.importNode !== null)
    bindImportClause(job.importNode, job.child.value ?? null, job.local);
  job.importNode = null;
  job.phase = 'stmt';
  stack.push(job);
}

function bindImportClause(
  statement: ts.ImportDeclaration,
  imported: FileFacts | null,
  local: Map<string, Binding>
): void {
  const clause = statement.importClause;
  if (clause === undefined || imported === null) return;
  bindDefaultImport(clause, imported, local);
  bindNamedImport(clause, imported, local);
}

function bindDefaultImport(
  clause: ts.ImportClause,
  imported: FileFacts,
  local: Map<string, Binding>
): void {
  if (clause.name === undefined) return;
  const binding = imported.exports.get('default');
  if (binding !== undefined) local.set(clause.name.text, binding);
}

function bindNamedImport(
  clause: ts.ImportClause,
  imported: FileFacts,
  local: Map<string, Binding>
): void {
  const named = clause.namedBindings;
  if (named === undefined || !ts.isNamedImports(named)) return;
  for (const element of named.elements) {
    const binding = imported.exports.get(
      element.propertyName?.text ?? element.name.text
    );
    if (binding !== undefined) local.set(element.name.text, binding);
  }
}

function queueVars(
  job: LoadJob,
  statement: ts.Statement,
  stack: LoadJob[]
): boolean {
  if (!ts.isVariableStatement(statement)) return false;
  job.decls = statement.declarationList.declarations;
  job.varIndex = 0;
  job.phase = 'var';
  stack.push(job);
  return true;
}

function stepVar(job: LoadJob, stack: LoadJob[], session: Session): void {
  const decl = job.decls[job.varIndex];
  if (decl === undefined) {
    job.index += 1;
    job.phase = 'stmt';
    stack.push(job);
    return;
  }
  job.varIndex += 1;
  rememberInit(session, job, decl);
  stack.push(job);
}

function rememberInit(
  session: Session,
  job: LoadJob,
  decl: ts.VariableDeclaration
): void {
  if (!ts.isIdentifier(decl.name) || decl.initializer === undefined) return;
  const resolved = evalExpr(session, decl.initializer, {
    env: job.local,
    loops: EMPTY_LOOPS,
    engine: false,
  });
  if (resolved === null || resolved.kind === 'value') return;
  const stored = storedBinding(resolved);
  if (stored !== null) job.local.set(decl.name.text, stored);
}

function stepExport(job: LoadJob, stack: LoadJob[], session: Session): void {
  const statement = job.exportStatements[job.index];
  if (statement === undefined) {
    finishLoad(job, session);
    return;
  }
  const resolved = exportSource(session, job, statement);
  job.index += 1;
  if (resolved === undefined) {
    applyExport(statement, null, job);
    stack.push(job);
    return;
  }
  job.exportNode = statement;
  job.phase = 'after-export';
  job.child = { value: undefined };
  stack.push(job);
  stack.push(loadStart(resolved, job.child));
}

function takeExport(job: LoadJob, stack: LoadJob[]): void {
  if (job.exportNode !== null)
    applyExport(job.exportNode, job.child.value ?? null, job);
  job.exportNode = null;
  job.phase = 'export';
  stack.push(job);
}

function exportSource(
  session: Session,
  job: LoadJob,
  statement: ts.Statement
): string | undefined {
  if (!ts.isExportDeclaration(statement) || statement.isTypeOnly)
    return undefined;
  const from = statement.moduleSpecifier;
  if (from === undefined || !ts.isStringLiteral(from)) return undefined;
  return resolveSpecifier(session, job.path, from.text) ?? undefined;
}

function applyExport(
  statement: ts.Statement,
  imported: FileFacts | null,
  job: LoadJob
): void {
  bindNamedExports(statement, imported, job);
  noteDefaultFn(statement, job);
  noteExportedVars(statement, job);
}

function bindNamedExports(
  statement: ts.Statement,
  imported: FileFacts | null,
  job: LoadJob
): void {
  if (
    !ts.isExportDeclaration(statement) ||
    statement.exportClause === undefined
  )
    return;
  if (!ts.isNamedExports(statement.exportClause)) return;
  for (const element of statement.exportClause.elements) {
    const localName = element.propertyName?.text ?? element.name.text;
    const binding =
      imported?.exports.get(localName) ?? job.local.get(localName);
    if (binding !== undefined) job.exports.set(element.name.text, binding);
  }
}

function noteDefaultFn(statement: ts.Statement, job: LoadJob): void {
  if (!ts.isFunctionDeclaration(statement) || statement.name === undefined)
    return;
  if (statement.name.text === 'sql' && job.path === SQL_FILE)
    job.exports.set('default', { kind: 'sql' });
}

function noteExportedVars(statement: ts.Statement, job: LoadJob): void {
  if (!ts.isVariableStatement(statement)) return;
  for (const declaration of statement.declarationList.declarations)
    copyExport(declaration, job);
}

function copyExport(declaration: ts.VariableDeclaration, job: LoadJob): void {
  if (!ts.isIdentifier(declaration.name)) return;
  const binding = job.local.get(declaration.name.text);
  if (binding !== undefined) job.exports.set(declaration.name.text, binding);
}

function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
  if (!ts.canHaveModifiers(node)) return false;
  const modifiers = ts.getModifiers(node);
  if (modifiers === undefined) return false;
  for (const modifier of modifiers) {
    if (modifier.kind === kind) return true;
  }
  return false;
}

function finishLoad(job: LoadJob, session: Session): void {
  forceSqlExports(job.path, job.exports);
  const source = job.source;
  if (source === null) {
    job.box.value = null;
    return;
  }
  const file = { path: job.path, source, exports: job.exports };
  session.facts.set(job.path, file);
  session.loading.delete(job.path);
  session.inlinePath = job.previousPath;
  job.box.value = file;
}

function forceSqlExports(path: string, exports: Map<string, Binding>): void {
  if (path !== SQL_FILE) return;
  exports.set('default', { kind: 'sql' });
  exports.set('sql', { kind: 'sql' });
  exports.set('ident', { kind: 'ident' });
  exports.set('idents', { kind: 'idents' });
  exports.set('raw', { kind: 'raw' });
  exports.set('unsafe', { kind: 'unsafe' });
  exports.set('join', { kind: 'join' });
  exports.set('bulk', { kind: 'bulk' });
  exports.set('empty', { kind: 'empty' });
}

export function resolveSpecifier(
  session: Session,
  from: string,
  spec: string
): string | null {
  if (spec === SQL_SPEC) return SQL_FILE;
  if (spec.startsWith('.')) return resolveRelative(session, from, spec);
  if (!spec.startsWith('@')) return null;
  return resolvePackage(session, spec);
}

function resolveRelative(
  session: Session,
  from: string,
  spec: string
): string | null {
  const slash = from.lastIndexOf('/');
  const base = normalize(`${slash < 0 ? '' : from.slice(0, slash)}/${spec}`);
  const exact = base.endsWith('.ts') || base.endsWith('.tsx');
  return firstExisting(
    session,
    base,
    exact ? [''] : ['.ts', '.tsx', '/index.ts', '/index.tsx']
  );
}

function resolvePackage(session: Session, spec: string): string | null {
  const pkg = moduleOwner(spec);
  if (!pkg) return null;
  const rest = spec.slice(pkg.name.length + 1) || 'index';
  return firstExisting(session, pkg.dir + '/src/' + rest, [
    '.ts',
    '.tsx',
    '/index.ts',
    '/index.tsx',
  ]);
}

function firstExisting(
  session: Session,
  base: string,
  suffixes: readonly string[]
): string | null {
  for (const suffix of suffixes) {
    const candidate = `${base}${suffix}`;
    if (readFile(session, candidate) !== null) return candidate;
  }
  return null;
}
