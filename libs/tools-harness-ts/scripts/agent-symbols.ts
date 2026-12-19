// @io-wall-ok filesystem
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { inPath, isSource } from './agent-files';
import type { Options } from './agent-output';
import { walkSyntaxTree } from './source-imports';

export function source(path: string, text = readFileSync(path, 'utf8')) {
  return ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
}
export function location(file: ts.SourceFile, start: number) {
  const { line, character } = file.getLineAndCharacterOfPosition(start);
  return `${file.fileName}:${line + 1}:${character + 1}`;
}

function declarationName(node: ts.Node) {
  if (
    ts.isFunctionDeclaration(node) ||
    ts.isClassDeclaration(node) ||
    ts.isTypeAliasDeclaration(node) ||
    ts.isInterfaceDeclaration(node) ||
    ts.isEnumDeclaration(node) ||
    ts.isModuleDeclaration(node)
  )
    return node.name;
  return memberName(node);
}
function memberName(node: ts.Node) {
  if (
    ts.isMethodDeclaration(node) ||
    ts.isMethodSignature(node) ||
    ts.isPropertyDeclaration(node) ||
    ts.isPropertySignature(node) ||
    ts.isVariableDeclaration(node)
  )
    return node.name;
  return undefined;
}

export function qualified(node: ts.Node) {
  const parts: string[] = [];
  let current = node;
  for (let i = 0; i < 1024; i++) {
    if (ts.isSourceFile(current)) return parts.join('.');
    const name = declarationName(current);
    if (name) parts.unshift(name.getText());
    current = current.parent;
  }
  throw new Error('Declaration nesting exceeds 1024');
}

export type Hit = {
  path: string;
  name: string;
  position: number;
  line: string;
  body: string;
};
export function definitions(files: string[], o: Options) {
  const hits: Hit[] = [];
  const name = o.query.split('.').at(-1);
  if (!name) throw new Error('Expected Name or Class.member');
  for (const path of files) {
    if (!isSource(path) || !inPath(path, o.path)) continue;
    const text = readFileSync(path, 'utf8');
    if (!text.includes(name)) continue;
    const file = source(path, text);
    walkSyntaxTree(file, (node) => {
      const id = declarationName(node);
      if (!id || id.getText() !== name) return;
      const full = qualified(node);
      if (full !== o.query && name !== o.query) return;
      const statement =
        ts.isVariableDeclaration(node) &&
        ts.isVariableStatement(node.parent.parent)
          ? node.parent.parent
          : node;
      const start =
        ts.getJSDocCommentsAndTags(statement)[0]?.getStart() ??
        statement.getStart();
      hits.push({
        path,
        name: full,
        position: id.getStart(),
        line: location(file, id.getStart()),
        body: text.slice(start, statement.end),
      });
    });
  }
  return hits;
}

function exported(statement: ts.Statement) {
  if (ts.isExportAssignment(statement)) return ['default'];
  if (ts.isExportDeclaration(statement))
    return [statement.getText().replace(/\s+/g, ' ')];
  if (
    !ts.canHaveModifiers(statement) ||
    !ts
      .getModifiers(statement)
      ?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
  )
    return [];
  if (ts.isVariableStatement(statement))
    return statement.declarationList.declarations.map((d) => d.name.getText());
  return exportedName(statement);
}
function exportedName(statement: ts.Statement) {
  const name = declarationName(statement)?.getText() ?? 'default';
  const prefix = ts.isInterfaceDeclaration(statement)
    ? 'interface '
    : ts.isTypeAliasDeclaration(statement)
      ? 'type '
      : ts.isClassDeclaration(statement)
        ? 'class '
        : '';
  const heritage =
    ts.isClassDeclaration(statement) || ts.isInterfaceDeclaration(statement)
      ? statement.heritageClauses?.map((h) => h.getText()).join(' ')
      : '';
  return [prefix + name + (heritage ? ' ' + heritage : '')];
}

export function api(path: string) {
  const file = source(path);
  return file.statements.flatMap((s) =>
    exported(s).map((name) => ({ name, line: location(file, s.getStart()) }))
  );
}
