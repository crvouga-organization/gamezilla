import { expect, test } from 'bun:test';
import { validateRuntime } from '@pkgs/db-schema-root-shared-ts/define-schema';
import { asSchemaIdent } from '@pkgs/db-schema-root-shared-ts/index-fingerprint';
import { identByteLength } from '@pkgs/db-schema-root-shared-ts/snake-case';

function domainReads(tableCount: number): number {
  let reads = 0;
  const domains = new Proxy(['auth', 'profile', 'game_session'], {
    get(target, key) {
      if (typeof key === 'string' && /^\d+$/.test(key)) {
        reads += 1;
        return target[Number(key)];
      }
      if (key === 'length') return target.length;
      if (key === 'join') return (sep?: string) => target.join(sep);
      if (key === Symbol.iterator) {
        return () => {
          let index = 0;
          return {
            next: () => {
              if (index >= target.length)
                return { done: true as const, value: undefined };
              reads += 1;
              const value = target[index];
              index += 1;
              return { done: false as const, value };
            },
          };
        };
      }
      return undefined;
    },
  });
  const tables = Object.fromEntries(
    Array.from({ length: tableCount }, (_, i) => [`game_session_${i}`, {}])
  );
  validateRuntime({ tables }, { tableNamePolicy: { domains } });
  return reads;
}

test('adding tables does not rescan the domain list', () => {
  const single = domainReads(1);
  expect(single).toBeGreaterThan(0);
  expect(domainReads(64)).toBe(single);
});

test('table names match whole domains or prefixes ending at an underscore', () => {
  const policy = { tableNamePolicy: { domains: ['game_session'] } };
  const tables = { game_session: {}, game_session_player_name: {} };
  expect(validateRuntime({ tables }, policy).tables).toEqual(tables);
  expect(() =>
    validateRuntime({ tables: { game_sessions: {} } }, policy)
  ).toThrow(/tables.game_sessions/);
});

test('nonempty schemas validate every domain before matching tables', () => {
  const tableNamePolicy = { domains: ['auth', 'Bad'] };
  expect(() =>
    validateRuntime({ tables: { auth: {} } }, { tableNamePolicy })
  ).toThrow(/tableNamePolicy.domains.*snake_case/);
  const empty = { tableNamePolicy: { domains: [] } };
  expect(() => validateRuntime({ tables: { auth: {} } }, empty)).toThrow(
    /non-empty array/
  );
  expect(validateRuntime({ tables: {} }, empty).tables).toEqual({});
});

test('schema identifiers are ASCII and fit the SQL byte limit', () => {
  const longest = 'a'.repeat(63);
  expect<string>(asSchemaIdent(longest)).toBe(longest);
  expect(() => asSchemaIdent(`${longest}a`)).toThrow(/63-byte limit/);
  expect(() => asSchemaIdent('café')).toThrow(/snake_case/);
  expect(() => asSchemaIdent('select')).toThrow(/reserved SQL keyword/);
  expect(identByteLength('café')).toBe(5);
});
