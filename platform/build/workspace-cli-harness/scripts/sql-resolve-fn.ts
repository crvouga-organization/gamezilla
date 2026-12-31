import ts from 'typescript';
import type { Session } from './sql-resolve-session';
import type { InlinableFn } from './sql-resolve-types';

export function registerFns(
  session: Session,
  path: string,
  source: ts.SourceFile
): void {
  if (session.fnsByFile.has(path)) return;
  const local = new Map<string, InlinableFn>();
  for (const statement of source.statements)
    noteStatementFn(session, local, statement);
  session.fnsByFile.set(path, local);
}

function noteStatementFn(
  session: Session,
  local: Map<string, InlinableFn>,
  statement: ts.Statement
): void {
  if (ts.isFunctionDeclaration(statement) && statement.name !== undefined)
    rememberFn(session, local, statement.name.text, statement);
  if (!ts.isVariableStatement(statement)) return;
  for (const declaration of statement.declarationList.declarations)
    noteVarFn(session, local, declaration);
}

function noteVarFn(
  session: Session,
  local: Map<string, InlinableFn>,
  declaration: ts.VariableDeclaration
): void {
  if (
    !ts.isIdentifier(declaration.name) ||
    declaration.initializer === undefined
  )
    return;
  const initializer = declaration.initializer;
  if (!ts.isArrowFunction(initializer) && !ts.isFunctionExpression(initializer))
    return;
  rememberFn(session, local, declaration.name.text, initializer);
}

function rememberFn(
  session: Session,
  local: Map<string, InlinableFn>,
  name: string,
  fn: InlinableFn
): void {
  local.set(name, fn);
  const found = session.fnsByName.get(name);
  if (found === undefined) session.fnsByName.set(name, [fn]);
  else found.push(fn);
}

export function functionByName(
  session: Session,
  name: string
): InlinableFn | null {
  const local = session.fnsByFile.get(session.inlinePath)?.get(name);
  if (local !== undefined) return local;
  const hits = session.fnsByName.get(name);
  if (hits === undefined || hits.length !== 1) return null;
  return hits[0] ?? null;
}

export function functionReturnsSql(session: Session, fn: InlinableFn): boolean {
  const cached = session.returnsSql.get(fn);
  if (cached !== undefined) return cached;
  const body = fn.body;
  const text = body === undefined ? '' : body.getText();
  const found =
    /[A-Za-z_$][\w$]*\s*(?:<[^`]*>\s*)?`|\b(?:ident|idents|raw|unsafe|join|bulk|empty)\s*\(/.test(
      text
    );
  session.returnsSql.set(fn, found);
  return found;
}
