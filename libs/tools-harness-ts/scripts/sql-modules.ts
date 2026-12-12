import ts from 'typescript';
import { isPrimitiveArrayType } from './sql-lexical';
import { type Binding, type Builtin, SCALAR, type Value } from './sql-value';

export const SQL_SPEC = '@pkgs/sql-root-shared-ts/sql';
export const SQL_FILE = 'pkgs/sql-root-shared-ts/src/sql.ts';

const BUILTINS: readonly Builtin[] = [
  'sql',
  'ident',
  'idents',
  'raw',
  'unsafe',
  'join',
  'bulk',
  'empty',
];
const SUFFIXES = ['.ts', '.tsx', '/index.ts', '/index.tsx'];
const LOAD_LIMIT = 200_000;

export type FunctionNode =
  | ts.FunctionDeclaration
  | ts.ArrowFunction
  | ts.FunctionExpression;

export type NamedFunction = {
  readonly fn: FunctionNode;
  readonly path: string;
};

export type ModuleFacts = {
  readonly path: string;
  readonly source: ts.SourceFile;
  readonly env: ReadonlyMap<string, Binding>;
  readonly exports: ReadonlyMap<string, Binding>;
  readonly dependencies: readonly string[];
};

export type ModuleEvaluator = (
  node: ts.Expression,
  path: string,
  env: Map<string, Binding>
) => Value | null;

type Parsed = {
  readonly source: ts.SourceFile;
  readonly functions: ReadonlyMap<string, FunctionNode>;
};

export type ModuleInput = {
  readonly texts: ReadonlyMap<string, string>;
  readonly read: (path: string) => string | null;
};

function normalize(path: string): string {
  const parts: string[] = [];
  for (const part of path.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return parts.join('/');
}

function relativeCandidates(from: string, spec: string): readonly string[] {
  const slash = from.lastIndexOf('/');
  const base = normalize(`${slash < 0 ? '' : from.slice(0, slash)}/${spec}`);
  return ['', ...SUFFIXES].map((suffix) => `${base}${suffix}`);
}

function packageCandidates(spec: string): readonly string[] {
  const slash = spec.indexOf('/');
  if (!spec.startsWith('@') || slash < 0) return [];
  const name = spec.slice(slash + 1);
  const sub = name.indexOf('/');
  const pkg = sub < 0 ? name : name.slice(0, sub);
  const rest = sub < 0 ? 'index' : name.slice(sub + 1);
  return ['pkgs', 'libs', 'apps'].flatMap((root) =>
    SUFFIXES.map((suffix) => `${root}/${pkg}/src/${rest}${suffix}`)
  );
}

function functionsOf(statement: ts.Statement): [string, FunctionNode][] {
  if (ts.isFunctionDeclaration(statement))
    return statement.name === undefined
      ? []
      : [[statement.name.text, statement]];
  if (!ts.isVariableStatement(statement)) return [];
  return statement.declarationList.declarations.flatMap(
    (declaration): [string, FunctionNode][] => {
      const { name, initializer } = declaration;
      if (!ts.isIdentifier(name) || initializer === undefined) return [];
      if (
        !ts.isArrowFunction(initializer) &&
        !ts.isFunctionExpression(initializer)
      )
        return [];
      return [[name.text, initializer]];
    }
  );
}

function specifierOf(statement: ts.Statement): string | null {
  if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement))
    return null;
  const spec = statement.moduleSpecifier;
  return spec !== undefined && ts.isStringLiteral(spec) ? spec.text : null;
}

export function importedNames(
  statement: ts.ImportDeclaration
): readonly { local: string; imported: string; node: ts.Node }[] {
  const clause = statement.importClause;
  if (clause === undefined) return [];
  const found =
    clause.name === undefined
      ? []
      : [{ local: clause.name.text, imported: 'default', node: clause.name }];
  const named = clause.namedBindings;
  if (named === undefined || !ts.isNamedImports(named)) return found;
  const elements = named.elements
    .filter((element) => !element.isTypeOnly)
    .map((element) => ({
      local: element.name.text,
      imported: element.propertyName?.text ?? element.name.text,
      node: element,
    }));
  return [...found, ...elements];
}

export class SqlModules {
  private readonly parsed = new Map<string, Parsed | null>();
  private readonly loaded = new Map<string, ModuleFacts>();
  private readonly globals = new Map<string, NamedFunction[]>();

  constructor(private readonly input: ModuleInput) {}

  text(path: string): string | null {
    return this.input.texts.get(path) ?? this.input.read(path);
  }

  resolve(from: string, spec: string): string | null {
    if (spec === SQL_SPEC) return SQL_FILE;
    const candidates = spec.startsWith('.')
      ? relativeCandidates(from, spec)
      : packageCandidates(spec);
    return candidates.find((path) => this.text(path) !== null) ?? null;
  }

  facts(path: string): ModuleFacts | null {
    return this.loaded.get(path) ?? null;
  }

  load(root: string, evaluate: ModuleEvaluator): ModuleFacts | null {
    const pending = [{ path: root, ready: false }];
    const visiting = new Set<string>();
    for (let step = 0; step < LOAD_LIMIT; step++) {
      const next = pending.pop();
      if (next === undefined) return this.facts(root);
      if (this.loaded.has(next.path)) continue;
      if (next.ready) {
        this.build(next.path, evaluate);
        continue;
      }
      if (visiting.has(next.path)) continue;
      visiting.add(next.path);
      pending.push({ path: next.path, ready: true });
      for (const path of [...this.dependencies(next.path)].reverse())
        pending.push({ path, ready: false });
    }
    throw new RangeError(`module graph of ${root} exceeds the load limit`);
  }

  functionByName(from: string, name: string): NamedFunction | null {
    const local = this.parsed.get(from)?.functions.get(name);
    if (local !== undefined) return { fn: local, path: from };
    const imported = this.importedFunction(from, name);
    if (imported !== null) return imported;
    const hits = this.globals.get(name);
    return hits?.length === 1 ? (hits[0] ?? null) : null;
  }

  private importedFunction(from: string, name: string): NamedFunction | null {
    for (const statement of this.parsed.get(from)?.source.statements ?? []) {
      const spec = specifierOf(statement);
      if (spec === null || !ts.isImportDeclaration(statement)) continue;
      const match = importedNames(statement).find(
        (item) => item.local === name
      );
      if (match === undefined) continue;
      const path = this.resolve(from, spec) ?? '';
      const fn = this.parsed.get(path)?.functions.get(match.imported);
      return fn === undefined ? null : { fn, path };
    }
    return null;
  }

  private parse(path: string): Parsed | null {
    const cached = this.parsed.get(path);
    if (cached !== undefined) return cached;
    const text = this.text(path);
    const parsed = text === null ? null : this.register(path, text);
    this.parsed.set(path, parsed);
    return parsed;
  }

  private register(path: string, text: string): Parsed {
    const source = ts.createSourceFile(
      path,
      text,
      ts.ScriptTarget.Latest,
      true,
      path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    );
    const functions = new Map(source.statements.flatMap(functionsOf));
    for (const [name, fn] of functions) {
      const found = this.globals.get(name) ?? [];
      this.globals.set(name, [...found, { fn, path }]);
    }
    return { source, functions };
  }

  private dependencies(path: string): readonly string[] {
    const statements = this.parse(path)?.source.statements ?? [];
    return statements.flatMap((statement) => {
      const spec = specifierOf(statement);
      const resolved = spec === null ? null : this.resolve(path, spec);
      return resolved === null ? [] : [resolved];
    });
  }

  private imports(path: string, source: ts.SourceFile): Map<string, Binding> {
    const env = new Map<string, Binding>();
    for (const statement of source.statements) {
      const spec = specifierOf(statement);
      if (spec === null || !ts.isImportDeclaration(statement)) continue;
      const resolved = this.resolve(path, spec) ?? '';
      const exports = this.loaded.get(resolved)?.exports;
      for (const item of importedNames(statement)) {
        const binding = exports?.get(item.imported);
        if (binding !== undefined) env.set(item.local, binding);
      }
    }
    return env;
  }

  private declare(
    path: string,
    statement: ts.Statement,
    env: Map<string, Binding>,
    evaluate: ModuleEvaluator
  ): void {
    if (!ts.isVariableStatement(statement)) return;
    for (const declaration of statement.declarationList.declarations) {
      const { name, initializer, type } = declaration;
      if (!ts.isIdentifier(name) || initializer === undefined) continue;
      const value =
        evaluate(initializer, path, env) ??
        (isPrimitiveArrayType(type) ? SCALAR : null);
      if (value !== null) env.set(name.text, value);
    }
  }

  private reexports(
    path: string,
    statement: ts.Statement,
    env: ReadonlyMap<string, Binding>
  ): [string, Binding][] {
    if (!ts.isExportDeclaration(statement)) return [];
    const clause = statement.exportClause;
    if (clause === undefined || !ts.isNamedExports(clause)) return [];
    const spec = specifierOf(statement);
    const from =
      spec === null
        ? null
        : this.loaded.get(this.resolve(path, spec) ?? '')?.exports;
    return clause.elements.flatMap((element): [string, Binding][] => {
      const name = element.propertyName?.text ?? element.name.text;
      const binding = from?.get(name) ?? env.get(name);
      return binding === undefined ? [] : [[element.name.text, binding]];
    });
  }

  private exportsOf(
    path: string,
    source: ts.SourceFile,
    env: ReadonlyMap<string, Binding>
  ): Map<string, Binding> {
    const exports = new Map(
      source.statements.flatMap((statement) =>
        this.reexports(path, statement, env)
      )
    );
    for (const statement of source.statements) {
      if (!ts.isVariableStatement(statement)) continue;
      const exported = statement.modifiers?.some(
        (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword
      );
      if (exported !== true) continue;
      for (const declaration of statement.declarationList.declarations) {
        const name = declaration.name.getText();
        const binding = env.get(name);
        if (binding !== undefined) exports.set(name, binding);
      }
    }
    if (path !== SQL_FILE) return exports;
    for (const name of BUILTINS) exports.set(name, { kind: 'builtin', name });
    exports.set('default', { kind: 'builtin', name: 'sql' });
    return exports;
  }

  private build(path: string, evaluate: ModuleEvaluator): void {
    const source = this.parse(path)?.source;
    if (source === undefined) return;
    const env = this.imports(path, source);
    for (const statement of source.statements)
      this.declare(path, statement, env, evaluate);
    this.loaded.set(path, {
      path,
      source,
      env,
      exports: this.exportsOf(path, source, env),
      dependencies: this.dependencies(path),
    });
  }
}
