// @io-wall-ok filesystem
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import ts from 'typescript';
import { walkAst } from './p10-walk';
import { tcProject } from './tc-scope';

export type SourceEntry = {
  readonly path: string;
  readonly text: string;
};

export type RepoReferenceIndex = {
  readonly namedByTarget: ReadonlyMap<string, ReadonlySet<string>>;
  readonly opaqueTargets: ReadonlySet<string>;
  readonly protectedNames?: ReadonlySet<string>;
};

export type PackageExportsMap = ReadonlyMap<
  string,
  {
    readonly dir: string;
    readonly entries: ReadonlyMap<string, readonly string[]>;
  }
>;

type RefContext = {
  readonly named: Map<string, Set<string>>;
  readonly opaque: Set<string>;
  readonly exportsMap?: PackageExportsMap | undefined;
};

export type SpanEdit = {
  readonly start: number;
  readonly end: number;
  readonly replacement: string;
};

export function normalizeSlash(path: string): string {
  return path.replaceAll('\\', '/');
}

function stripSourceExt(path: string): string {
  return normalizeSlash(path).replace(/\.[cm]?[jt]sx?$/, '');
}

function withIndexKeys(key: string): string[] {
  return key.endsWith('/index') ? [key, key.slice(0, -6)] : [key];
}

function matchExportPattern(
  dir: string,
  subpath: string,
  entries: ReadonlyMap<string, readonly string[]>
): string[] {
  const exact = entries.get(subpath);
  if (exact !== undefined) {
    return exact.map((target) => stripSourceExt(posix.join(dir, target)));
  }
  const out: string[] = [];
  for (const [pattern, targets] of entries) {
    const star = pattern.indexOf('*');
    if (star < 0) continue;
    const prefix = pattern.slice(0, star);
    const suffix = pattern.slice(star + 1);
    if (!subpath.startsWith(prefix) || !subpath.endsWith(suffix)) continue;
    const mid = subpath.slice(prefix.length, subpath.length - suffix.length);
    for (const target of targets) {
      out.push(stripSourceExt(posix.join(dir, target.replaceAll('*', mid))));
    }
  }
  return out;
}

function resolveSpecifierKeys(
  fromFile: string,
  specifier: string,
  exportsMap?: PackageExportsMap
): string[] {
  if (specifier.startsWith('.')) {
    return withIndexKeys(
      stripSourceExt(
        posix.normalize(posix.join(posix.dirname(fromFile), specifier))
      )
    );
  }
  const match = /^(@(?:apps|libs|pkgs)\/[^/]+)(?:\/(.+))?$/.exec(specifier);
  if (match === null) return [];
  const pkgName = match[1] ?? '';
  const rest = match[2];
  const entry = exportsMap?.get(pkgName);
  const raw =
    entry !== undefined
      ? matchExportPattern(
          entry.dir,
          rest === undefined ? '.' : `./${rest}`,
          entry.entries
        )
      : rest === undefined
        ? []
        : [`${pkgName.slice(1)}/src/${stripSourceExt(rest)}`];
  return raw.flatMap(withIndexKeys);
}

function recordNamedRef(
  map: Map<string, Set<string>>,
  target: string,
  symbol: string
): void {
  const existing = map.get(target) ?? new Set<string>();
  existing.add(symbol);
  map.set(target, existing);
}

function collectImportRefs(
  stmt: ts.ImportDeclaration,
  fromFile: string,
  ctx: RefContext
): void {
  if (!ts.isStringLiteralLike(stmt.moduleSpecifier)) return;
  const targets = resolveSpecifierKeys(
    fromFile,
    stmt.moduleSpecifier.text,
    ctx.exportsMap
  );
  const clause = stmt.importClause;
  if (clause === undefined) return;
  for (const target of targets) {
    if (clause.name !== undefined) recordNamedRef(ctx.named, target, 'default');
    const bindings = clause.namedBindings;
    if (bindings === undefined) continue;
    if (ts.isNamespaceImport(bindings)) {
      ctx.opaque.add(target);
      continue;
    }
    for (const el of bindings.elements) {
      recordNamedRef(ctx.named, target, (el.propertyName ?? el.name).text);
    }
  }
}

function collectExportRefs(
  stmt: ts.ExportDeclaration,
  fromFile: string,
  ctx: RefContext
): void {
  if (
    stmt.moduleSpecifier === undefined ||
    !ts.isStringLiteralLike(stmt.moduleSpecifier)
  ) {
    return;
  }
  const targets = resolveSpecifierKeys(
    fromFile,
    stmt.moduleSpecifier.text,
    ctx.exportsMap
  );
  for (const target of targets) {
    if (
      stmt.exportClause === undefined ||
      !ts.isNamedExports(stmt.exportClause)
    ) {
      ctx.opaque.add(target);
      continue;
    }
    for (const el of stmt.exportClause.elements) {
      recordNamedRef(ctx.named, target, (el.propertyName ?? el.name).text);
    }
  }
}

function collectDynamicImportRefs(
  sf: ts.SourceFile,
  fromFile: string,
  ctx: RefContext
): void {
  walkAst(sf, {
    enter: (node) => {
      if (
        !ts.isCallExpression(node) ||
        node.expression.kind !== ts.SyntaxKind.ImportKeyword
      ) {
        return;
      }
      const arg0 = node.arguments[0];
      if (arg0 === undefined || !ts.isStringLiteralLike(arg0)) return;
      for (const target of resolveSpecifierKeys(
        fromFile,
        arg0.text,
        ctx.exportsMap
      )) {
        ctx.opaque.add(target);
      }
    },
    exit: () => undefined,
  });
}

const IMPORT_CLAUSE_RE = /\bimport\s+(?:type\s+)?\{([^}]+)\}\s+from\b/g;
const WRANGLER_CLASS_RE = /\bclass_name\s*=\s*"([A-Za-z_$][A-Za-z0-9_$]*)"/g;

function addClauseNames(clause: string, out: Set<string>): void {
  for (const part of clause.split(',')) {
    const cleaned = part.trim().replace(/^type\s+/, '');
    const name = cleaned.split(/\s+as\s+/)[0]?.trim() ?? '';
    if (VALID_IDENT_RE.test(name)) out.add(name);
  }
}

function collectLiteralImports(sf: ts.SourceFile, out: Set<string>): void {
  walkAst(sf, {
    enter: (node) => {
      if (
        !ts.isStringLiteralLike(node) &&
        !ts.isTemplateHead(node) &&
        !ts.isTemplateMiddle(node) &&
        !ts.isTemplateTail(node)
      ) {
        return;
      }
      if (!node.text.includes('import')) return;
      for (const match of node.text.matchAll(IMPORT_CLAUSE_RE)) {
        const clause = match[1];
        if (clause !== undefined) addClauseNames(clause, out);
      }
    },
    exit: () => undefined,
  });
}

function indexSourceFile(
  sf: ts.SourceFile,
  entry: SourceEntry,
  ctx: RefContext,
  protectedNames: Set<string>
): void {
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt)) collectImportRefs(stmt, entry.path, ctx);
    else if (ts.isExportDeclaration(stmt))
      collectExportRefs(stmt, entry.path, ctx);
  }
  if (entry.text.includes('import('))
    collectDynamicImportRefs(sf, entry.path, ctx);
  if (entry.text.includes('import')) collectLiteralImports(sf, protectedNames);
}

function indexSourceEntry(
  entry: SourceEntry,
  ctx: RefContext,
  protectedNames: Set<string>
): void {
  if (entry.path === 'wrangler.toml' || entry.path.endsWith('/wrangler.toml')) {
    for (const match of entry.text.matchAll(WRANGLER_CLASS_RE)) {
      if (match[1] !== undefined) protectedNames.add(match[1]);
    }
    return;
  }
  if (!entry.text.includes('import') && !entry.text.includes('export')) return;
  const kind = entry.path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(
    entry.path,
    entry.text,
    ts.ScriptTarget.Latest,
    false,
    kind
  );
  indexSourceFile(sf, entry, ctx, protectedNames);
}

export function buildRepoReferenceIndex(
  files: readonly SourceEntry[],
  exportsMap?: PackageExportsMap
): RepoReferenceIndex {
  const ctx: RefContext = {
    named: new Map<string, Set<string>>(),
    opaque: new Set<string>(),
    exportsMap,
  };
  const protectedNames = new Set<string>();
  for (const entry of files) indexSourceEntry(entry, ctx, protectedNames);
  return {
    namedByTarget: ctx.named,
    opaqueTargets: ctx.opaque,
    protectedNames,
  };
}

export function isReferencedExternally(
  index: RepoReferenceIndex,
  file: string,
  name: string
): boolean {
  if (index.protectedNames?.has(name) === true) return true;
  const key = stripSourceExt(file);
  const candidates = key.endsWith('/index') ? [key, key.slice(0, -6)] : [key];
  for (const target of candidates) {
    if (index.opaqueTargets.has(target)) return true;
    if (index.namedByTarget.get(target)?.has(name) === true) return true;
  }
  return false;
}

function isMemberPropertyName(node: ts.Identifier, parent: ts.Node): boolean {
  return (
    (ts.isPropertyAccessExpression(parent) ||
      ts.isPropertyAssignment(parent) ||
      ts.isPropertySignature(parent) ||
      ts.isMethodSignature(parent)) &&
    parent.name === node
  );
}

function isDeclarationName(node: ts.Identifier, parent: ts.Node): boolean {
  return (
    (ts.isFunctionDeclaration(parent) ||
      ts.isClassDeclaration(parent) ||
      ts.isTypeAliasDeclaration(parent) ||
      ts.isInterfaceDeclaration(parent) ||
      ts.isVariableDeclaration(parent)) &&
    parent.name === node
  );
}

function isLocalExcludedIdentifier(node: ts.Identifier): boolean {
  const parent = node.parent;
  return (
    ts.isExportSpecifier(parent) ||
    isMemberPropertyName(node, parent) ||
    isDeclarationName(node, parent)
  );
}

export function collectLocalIdentifiers(
  sf: ts.SourceFile
): ReadonlySet<string> {
  const names = new Set<string>();
  walkAst(sf, {
    enter: (node) => {
      if (ts.isIdentifier(node) && !isLocalExcludedIdentifier(node)) {
        names.add(node.text);
      }
    },
    exit: () => undefined,
  });
  return names;
}

export function applyEdits(text: string, edits: readonly SpanEdit[]): string {
  const ordered = [...edits].sort((a, b) => b.start - a.start);
  let out = text;
  for (const edit of ordered) {
    out = out.slice(0, edit.start) + edit.replacement + out.slice(edit.end);
  }
  return out;
}

export function listWorkspacePackages(
  root: string,
  pathFilter?: string
): string[] {
  const out: string[] = [];
  for (const tier of ['apps', 'libs', 'pkgs']) {
    const tierDir = join(root, tier);
    if (!existsSync(tierDir)) continue;
    for (const name of readdirSync(tierDir).sort()) {
      const pkg = `${tier}/${name}`;
      if (!existsSync(join(root, pkg, 'package.json'))) continue;
      if (
        pathFilter !== undefined &&
        !pkg.startsWith(pathFilter) &&
        !pathFilter.startsWith(`${pkg}/`)
      ) {
        continue;
      }
      out.push(pkg);
    }
  }
  return out;
}

export function resolvePackageTcProject(pkgDir: string): string | null {
  const manifestPath = join(pkgDir, 'package.json');
  if (!existsSync(manifestPath)) return null;
  const manifest: unknown = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const scripts =
    typeof manifest === 'object' && manifest !== null && 'scripts' in manifest
      ? manifest.scripts
      : undefined;
  const tcScript =
    typeof scripts === 'object' &&
    scripts !== null &&
    'tc' in scripts &&
    typeof scripts.tc === 'string'
      ? scripts.tc
      : undefined;
  return tcProject(tcScript);
}

const VALID_IDENT_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

function isNullishType(type: ts.Type): boolean {
  return (type.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)) !== 0;
}

function isUnsafeType(type: ts.Type): boolean {
  return (
    (type.flags &
      (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Never)) !==
    0
  );
}

function hasDeclaredProperty(
  type: ts.Type,
  name: string,
  checker: ts.TypeChecker
): boolean {
  const constituents = type.isUnion() ? type.types : [type];
  let checked = 0;
  for (const member of constituents) {
    if (isNullishType(member)) continue;
    if (isUnsafeType(member)) return false;
    if (checker.getPropertyOfType(member, name) === undefined) return false;
    checked += 1;
  }
  return checked > 0;
}

function dotNotationEdit(
  node: ts.ElementAccessExpression,
  checker: ts.TypeChecker
): (SpanEdit & { readonly rule: 'dot-notation' }) | undefined {
  if (!ts.isStringLiteral(node.argumentExpression)) return undefined;
  const name = node.argumentExpression.text;
  if (!VALID_IDENT_RE.test(name)) return undefined;
  if (
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === 'env'
  ) {
    return undefined;
  }
  if (
    !hasDeclaredProperty(
      checker.getTypeAtLocation(node.expression),
      name,
      checker
    )
  ) {
    return undefined;
  }
  if (node.questionDotToken !== undefined) {
    return {
      start: node.questionDotToken.getEnd(),
      end: node.getEnd(),
      replacement: name,
      rule: 'dot-notation',
    };
  }
  return {
    start: node.expression.getEnd(),
    end: node.getEnd(),
    replacement: `.${name}`,
    rule: 'dot-notation',
  };
}

type OperandKind = 'string' | 'number' | 'other' | 'unsafe';

function classifyAtom(type: ts.Type): OperandKind {
  if ((type.flags & ts.TypeFlags.StringLike) !== 0) return 'string';
  if ((type.flags & ts.TypeFlags.NumberLike) !== 0) return 'number';
  return isUnsafeType(type) || isNullishType(type) ? 'unsafe' : 'other';
}

function classifyOperand(type: ts.Type): OperandKind {
  const stack: ts.Type[] = [type];
  const kinds = new Set<OperandKind>();
  for (let steps = 0; steps < 64 && stack.length > 0; steps += 1) {
    const current = stack.pop();
    if (current === undefined) break;
    if (current.isUnion()) {
      for (const member of current.types) stack.push(member);
      continue;
    }
    kinds.add(classifyAtom(current));
  }
  return kinds.size === 1 ? ([...kinds][0] ?? 'unsafe') : 'unsafe';
}

function formatTemplatePart(
  expr: ts.Expression,
  kind: OperandKind,
  sf: ts.SourceFile
): string {
  if (ts.isStringLiteral(expr)) {
    return expr.text
      .replaceAll('\\', '\\\\')
      .replaceAll('`', '\\`')
      .replaceAll('${', '\\${');
  }
  const raw = expr.getText(sf);
  return kind === 'string' || kind === 'number'
    ? `\${${raw}}`
    : `\${String(${raw})}`;
}

export function expressionStrictEdit(
  node: ts.Node,
  sf: ts.SourceFile,
  checker: ts.TypeChecker
):
  | (SpanEdit & { readonly rule: 'dot-notation' | 'restrict-plus-operands' })
  | undefined {
  if (ts.isElementAccessExpression(node)) return dotNotationEdit(node, checker);
  if (
    !ts.isBinaryExpression(node) ||
    node.operatorToken.kind !== ts.SyntaxKind.PlusToken
  ) {
    return undefined;
  }
  const leftKind = classifyOperand(checker.getTypeAtLocation(node.left));
  const rightKind = classifyOperand(checker.getTypeAtLocation(node.right));
  if (leftKind === 'unsafe' || rightKind === 'unsafe') return undefined;
  if (
    (leftKind !== 'string' && rightKind !== 'string') ||
    leftKind === rightKind
  ) {
    return undefined;
  }
  return {
    start: node.getStart(sf),
    end: node.getEnd(),
    replacement: `\`${formatTemplatePart(node.left, leftKind, sf)}${formatTemplatePart(node.right, rightKind, sf)}\``,
    rule: 'restrict-plus-operands',
  };
}
