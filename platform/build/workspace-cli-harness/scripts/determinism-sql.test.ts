import { expect, test } from 'bun:test';
import { nondeterministicSqlLiterals } from './determinism-sql';

function kinds(text: string): string[] {
  return nondeterministicSqlLiterals('src/a.ts', text).map((use) => use.kind);
}

test('SQL in a string, a template or a tagged template is read for time, ids and randomness', () => {
  expect(kinds('const q = "UPDATE t SET at = now() WHERE id = ?";')).toEqual([
    'now()',
  ]);
  expect(
    kinds('const q = sql`INSERT INTO t (id) VALUES (gen_random_uuid())`;')
  ).toEqual(['database-generated id function']);
  expect(
    kinds('const q = sql`SELECT id FROM t WHERE x = ${v} ORDER BY random()`;')
  ).toEqual(['random()']);
});

test('the line of the literal is reported', () => {
  expect(
    nondeterministicSqlLiterals(
      'src/a.ts',
      'const a = 1;\nconst q = "SELECT current_timestamp FROM t";'
    )[0]
  ).toEqual({
    path: 'src/a.ts',
    line: 2,
    kind: 'CURRENT_TIMESTAMP / CURRENT_DATE / CURRENT_TIME',
  });
});

test('bound values, prose and non-SQL strings are left alone', () => {
  expect(
    kinds('const q = sql`INSERT INTO t (id, at) VALUES (${id}, ${at})`;')
  ).toEqual([]);
  expect(
    kinds('const s = "right now() is a function in other languages";')
  ).toEqual([]);
  expect(kinds('const s = "SELECT a thing from the menu";')).toEqual([]);
});

test('only the exact owner-installed history redaction trigger is deterministic', () => {
  const trigger = `CREATE OR REPLACE TRIGGER delivery_redact BEFORE UPDATE ON public.%I
    FOR EACH ROW EXECUTE FUNCTION delivery_api.redact_history()`;
  const check = (sql: string, pkg = 'product/app-shell/app-shell-server') =>
    nondeterministicSqlLiterals(
      'src/history-privileges.ts',
      'const q=sql`' + sql + '`;',
      pkg
    ).map((item) => item.kind);
  expect(check(trigger)).toEqual([]);
  expect(check(trigger, 'product/other/other-server')).toEqual(['trigger']);
  expect(check(trigger.replace('redact_history', 'other'))).toEqual([
    'trigger',
  ]);
  expect(check(trigger + '; CREATE TRIGGER other')).toEqual(['trigger']);
  expect(check(trigger + '; SELECT now()')).toEqual(['now()']);
});
