import ts from 'typescript';
import { isFixtureSqlPath } from './sql-boundary';
import { evalExpr, evalSqlTemplate } from './sql-resolve-eval';
import { SQL_REHYDRATE } from './sql-resolve-kinds';
import type { Session } from './sql-resolve-session';
import { makeIssue } from './sql-resolve-session';
import type { Binding, Kind } from './sql-resolve-types';
import {
  EMPTY_LOOPS,
  EXEC_METHODS,
  STATEMENT,
  STEP_LIMIT,
} from './sql-resolve-types';
import {
  executableSqlText,
  literalValues,
  looksLikeSql,
  tagKind,
} from './sql-resolve-value';
import type { WalkFrame } from './sql-resolve-walk-frame';
import { scopeOf } from './sql-resolve-walk-frame';

export function notePropertyIssues(
  frame: WalkFrame,
  session: Session,
  name: string
): void {
  const node = frame.node;
  if (!ts.isCallExpression(node)) return;
  noteUntracked(frame, session, name, node.arguments[0]);
  if (!frame.engine && name === 'unsafe') {
    session.issues.push(
      makeIssue(
        { path: frame.path, source: frame.source, node },
        'sql-unsafe',
        'calls unsafe SQL. Use the sql tag, or move this driver call into an engine-boundary file.'
      )
    );
  }
}

function noteUntracked(
  frame: WalkFrame,
  session: Session,
  name: string,
  argument: ts.Expression | undefined
): void {
  if (frame.engine || !EXEC_METHODS.has(name) || argument === undefined) return;
  const resolved = evalExpr(session, argument, scopeOf(frame));
  const text = executableSqlText(argument, resolved);
  if (text === null || !looksLikeSql(text)) return;
  session.issues.push(
    makeIssue(
      { path: frame.path, source: frame.source, node: argument },
      'sql-untracked-exec',
      `${name}() received a string. Pass a sql tagged template so the statement is parameterized and checked.`
    )
  );
}

export function noteTail(frame: WalkFrame, session: Session): void {
  noteConstructor(frame, session);
  noteTemplate(frame, session);
  noteRawCall(frame, session);
  noteSqlCall(frame, session);
}

function noteSqlCall(frame: WalkFrame, session: Session): void {
  if (!ts.isCallExpression(frame.node)) return;
  if (tagKind(frame.node.expression, frame.env) !== 'sql') return;
  if (isFixtureSqlPath(frame.path)) return;
  session.issues.push(
    makeIssue(
      { path: frame.path, source: frame.source, node: frame.node },
      'sql-call',
      'calls sql() instead of a tagged template. Use the sql tag so the statement is checked.'
    )
  );
}

function noteConstructor(frame: WalkFrame, session: Session): void {
  const node = frame.node;
  if (!ts.isNewExpression(node) || !ts.isIdentifier(node.expression)) return;
  if (node.expression.text !== 'Sql' || SQL_REHYDRATE.has(frame.path)) return;
  session.issues.push(
    makeIssue(
      { path: frame.path, source: frame.source, node },
      'sql-constructor',
      'constructs Sql directly. Use the sql tag so interpolation stays parameterized.'
    )
  );
}

function noteTemplate(frame: WalkFrame, session: Session): void {
  if (!ts.isTaggedTemplateExpression(frame.node)) return;
  const kind = tagKind(frame.node.tag, frame.env);
  if (kind === 'sql') {
    recordSqlTag(frame, session);
    return;
  }
  noteUnresolved(frame, session, kind);
}

function recordSqlTag(frame: WalkFrame, session: Session): void {
  if (!ts.isTaggedTemplateExpression(frame.node)) return;
  if (nestedSqlTemplate(frame.node, frame.env)) return;
  const resolved = evalSqlTemplate(
    session,
    frame.node.template,
    scopeOf(frame)
  );
  if (resolved === null || resolved.kind === 'bad') {
    noteTemplateBad(frame, session, resolved);
    return;
  }
  if (resolved.kind === 'sqls') pushStatements(frame, session, resolved.sqls);
}

function noteTemplateBad(
  frame: WalkFrame,
  session: Session,
  resolved: {
    readonly kind: string;
    readonly rule?: string;
    readonly detail?: string;
  } | null
): void {
  if (resolved === null || resolved.kind !== 'bad') return;
  if (resolved.rule === undefined || resolved.detail === undefined) return;
  if (skipTemplateBad(frame.engine, resolved.rule)) return;
  session.issues.push(
    makeIssue(
      { path: frame.path, source: frame.source, node: frame.node },
      resolved.rule,
      resolved.detail
    )
  );
}

function skipTemplateBad(engine: boolean, rule: string): boolean {
  if (rule === 'sql-raw' || rule === 'sql-unsafe') return true;
  return (
    engine && (rule === 'sql-opaque-fragment' || rule === 'sql-dynamic-ident')
  );
}

function pushStatements(
  frame: WalkFrame,
  session: Session,
  sqls: readonly string[]
): void {
  for (const sql of sqls) {
    if (!STATEMENT.test(sql.trim())) continue;
    session.statements.push({
      path: frame.path,
      line:
        frame.source.getLineAndCharacterOfPosition(
          frame.node.getStart(frame.source)
        ).line + 1,
      sql: sql.trim(),
      engine: frame.engine,
    });
  }
}

function noteUnresolved(
  frame: WalkFrame,
  session: Session,
  kind: Kind | null
): void {
  if (!ts.isTaggedTemplateExpression(frame.node)) return;
  if (!ts.isIdentifier(frame.node.tag) || frame.node.tag.text !== 'sql') return;
  if (kind === 'sql') return;
  session.issues.push(
    makeIssue(
      { path: frame.path, source: frame.source, node: frame.node.tag },
      'sql-unresolved-tag',
      'sql tag does not resolve to @pkgs/sql-root-shared-ts/sql. Import that symbol so the statement is checked.'
    )
  );
}

function nestedSqlTemplate(
  node: ts.Node,
  env: ReadonlyMap<string, Binding>
): boolean {
  let parent = node.parent;
  for (let steps = 0; steps < STEP_LIMIT; steps += 1) {
    if (parent === undefined) return false;
    if (isOuterSql(parent, env)) return true;
    parent = parent.parent;
  }
  return true;
}

function isOuterSql(node: ts.Node, env: ReadonlyMap<string, Binding>): boolean {
  return (
    ts.isTaggedTemplateExpression(node) && tagKind(node.tag, env) === 'sql'
  );
}

function noteRawCall(frame: WalkFrame, session: Session): void {
  if (frame.engine || !ts.isCallExpression(frame.node)) return;
  const kind = tagKind(frame.node.expression, frame.env);
  if (kind !== 'raw' && kind !== 'unsafe') return;
  if (
    kind === 'raw' &&
    isFixtureSqlPath(frame.path) &&
    isFixtureDdl(session, frame)
  )
    return;
  session.issues.push(
    makeIssue(
      { path: frame.path, source: frame.source, node: frame.node },
      kind === 'raw' ? 'sql-raw' : 'sql-unsafe',
      `${kind}() is engine-only. Use ident() or idents() for names and the sql tag for statements.`
    )
  );
}

export function isFixtureDdl(session: Session, frame: WalkFrame): boolean {
  if (!ts.isCallExpression(frame.node)) return false;
  const argument = frame.node.arguments[0];
  if (argument === undefined) return false;
  const resolved = evalExpr(session, argument, {
    env: frame.env,
    loops: EMPTY_LOOPS,
    engine: false,
  });
  const literals = resolved === null ? null : literalValues(resolved);
  const text = literals?.length === 1 ? literals[0]?.trim() : undefined;
  if (text === undefined) return false;
  return /^(?:create|drop|alter|pragma|begin|commit|rollback|savepoint|release|vacuum)\b/i.test(
    text
  );
}
