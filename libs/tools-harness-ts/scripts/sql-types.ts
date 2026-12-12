import { join, relative } from 'node:path';
import { slashPath } from '@pkgs/os-shared-ts/slash-path';
import ts from 'typescript';
import { unwindBounded } from './bounded-walk';
import { REPO_ROOT } from './lint-package-inputs';

export type TypeOracle = {
  isScalarList(node: ts.Expression): boolean;
  tupleArity(node: ts.Expression): number | null;
  rowArity(node: ts.Expression): number | null;
};

type Typed = {
  readonly program: ts.Program;
  readonly checker: ts.TypeChecker;
};

const OPTIONS: ts.CompilerOptions = {
  noEmit: true,
  skipLibCheck: true,
  strict: true,
  target: ts.ScriptTarget.ESNext,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  allowImportingTsExtensions: true,
  jsx: ts.JsxEmit.Preserve,
  lib: ['lib.esnext.d.ts', 'lib.dom.d.ts'],
  types: [],
};

const SCALAR_FLAGS =
  ts.TypeFlags.StringLike |
  ts.TypeFlags.NumberLike |
  ts.TypeFlags.BooleanLike |
  ts.TypeFlags.BigIntLike |
  ts.TypeFlags.Null |
  ts.TypeFlags.Undefined;

function compile(texts: ReadonlyMap<string, string>): Typed {
  const host = ts.createCompilerHost(OPTIONS, true);
  const readDisk = host.readFile.bind(host);
  const existsOnDisk = host.fileExists.bind(host);
  const virtual = (file: string) =>
    texts.get(slashPath(relative(REPO_ROOT, file)));
  host.readFile = (file) => virtual(file) ?? readDisk(file);
  host.fileExists = (file) => virtual(file) !== undefined || existsOnDisk(file);
  const roots = [...texts]
    .filter(([, text]) => text.includes('join(') || text.includes('bulk('))
    .map(([path]) => join(REPO_ROOT, path));
  const program = ts.createProgram(roots, OPTIONS, host);
  return { program, checker: program.getTypeChecker() };
}

function sameSpan(left: ts.Node, right: ts.Node): boolean {
  return (
    left.pos === right.pos && left.end === right.end && left.kind === right.kind
  );
}

function located(typed: Typed, node: ts.Expression): ts.Node | null {
  const path = join(REPO_ROOT, node.getSourceFile().fileName);
  const file = typed.program.getSourceFile(path);
  if (file === undefined) return null;
  const found = unwindBounded<ts.Node>(file, (current) => {
    if (sameSpan(current, node)) return undefined;
    return ts.forEachChild(current, (child) =>
      child.pos <= node.pos && child.end >= node.end ? child : undefined
    );
  });
  return sameSpan(found, node) ? found : null;
}

function members(type: ts.Type): readonly ts.Type[] {
  return type.isUnion() ? type.types : [type];
}

function isScalarType(type: ts.Type): boolean {
  return members(type).every((member) => {
    const parts = member.isIntersection() ? member.types : [member];
    return parts.some((part) => (part.flags & SCALAR_FLAGS) !== 0);
  });
}

function elementOf(
  checker: ts.TypeChecker,
  type: ts.Type
): ts.Type | undefined {
  if (checker.isArrayType(type) || checker.isTupleType(type))
    return type.getNumberIndexType();
  return setElement(checker, type);
}

function isReference(type: ts.Type): type is ts.TypeReference {
  return 'target' in type;
}

function setElement(
  checker: ts.TypeChecker,
  type: ts.Type
): ts.Type | undefined {
  const name = type.getSymbol()?.getName();
  if (name !== 'Set' && name !== 'ReadonlySet') return undefined;
  if (!isReference(type)) return undefined;
  const [element] = checker.getTypeArguments(type);
  return element;
}

function scalarList(checker: ts.TypeChecker, type: ts.Type): boolean {
  return members(type).every((member) => {
    const element = elementOf(checker, member);
    return element !== undefined && isScalarType(element);
  });
}

function arity(checker: ts.TypeChecker, type: ts.Type): number | null {
  if (!checker.isTupleType(type)) return null;
  const element = type.getNumberIndexType();
  const length = type.getProperty('length');
  if (element === undefined || length === undefined) return null;
  if (!isScalarType(element)) return null;
  const count = checker.getTypeOfSymbol(length);
  return count.isNumberLiteral() ? count.value : null;
}

export function createTypeOracle(
  texts: ReadonlyMap<string, string>
): TypeOracle {
  const compiled = new Map<string, Typed>();
  const typeAt = (node: ts.Expression) => {
    const typed = compiled.get('program') ?? compile(texts);
    compiled.set('program', typed);
    const found = located(typed, node);
    if (found === null) return null;
    const type = typed.checker.getTypeAtLocation(found);
    return { checker: typed.checker, type };
  };
  return {
    isScalarList: (node) => {
      const at = typeAt(node);
      return at !== null && scalarList(at.checker, at.type);
    },
    tupleArity: (node) => {
      const at = typeAt(node);
      return at === null ? null : arity(at.checker, at.type);
    },
    rowArity: (node) => {
      const at = typeAt(node);
      if (at === null) return null;
      const row = elementOf(at.checker, at.type);
      return row === undefined ? null : arity(at.checker, row);
    },
  };
}
