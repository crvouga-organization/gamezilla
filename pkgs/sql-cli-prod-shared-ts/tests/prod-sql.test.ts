import { describe, expect, test } from 'bun:test';
import { parseProdSqlOptions } from '../src/cli-options';
import { dispatchedRunId } from '../src/client';
import * as envelope from '../src/envelope';
import {
  type ProdSqlResult,
  parseProdSqlRequest,
  parseProdSqlResult,
  prodSqlRequest,
} from '../src/protocol';
import {
  type ReadOnlySession,
  runReadOnly,
  WRITABLE_ROLE,
} from '../src/read-only-run';
import { renderProdSqlResult } from '../src/render';

const webCrypto = globalThis.crypto;
const createEnvelopeKeyPair = () => envelope.createEnvelopeKeyPair(webCrypto);
const exportPrivateKey = (key: CryptoKey) =>
  envelope.exportPrivateKey(webCrypto, key);
const importPrivateKey = (pkcs8: string) =>
  envelope.importPrivateKey(webCrypto, pkcs8);
const seal = (publicKey: string, text: string) =>
  envelope.seal(webCrypto, publicKey, text);
const open = (key: CryptoKey, sealed: string) =>
  envelope.open(webCrypto, key, sealed);

describe('sealed envelope', () => {
  test('only the holder of the private key opens it', async () => {
    const recipient = await createEnvelopeKeyPair();
    const stranger = await createEnvelopeKeyPair();
    const sealed = await seal(
      recipient.publicKey,
      'SELECT username FROM profile'
    );

    expect(sealed).not.toContain('username');
    expect(await open(recipient.privateKey, sealed)).toBe(
      'SELECT username FROM profile'
    );
    await expect(open(stranger.privateKey, sealed)).rejects.toThrow();
  });

  test('a tampered envelope does not open', async () => {
    const recipient = await createEnvelopeKeyPair();
    const parts = (await seal(recipient.publicKey, 'rows')).split('.');
    const body = parts[3] ?? '';
    parts[3] = `${body.slice(0, -2)}${body.endsWith('AA') ? 'BB' : 'AA'}`;

    await expect(open(recipient.privateKey, parts.join('.'))).rejects.toThrow();
  });

  test('an exported private key still opens what was sealed to it', async () => {
    const recipient = await createEnvelopeKeyPair();
    const sealed = await seal(recipient.publicKey, 'result');
    const restored = await importPrivateKey(
      await exportPrivateKey(recipient.privateKey)
    );

    expect(await open(restored, sealed)).toBe('result');
  });
});

describe('request', () => {
  test('survives the trip to the runner', () => {
    const request = prodSqlRequest({ sql: ' SELECT 1 ', reply: 'key' });

    expect(parseProdSqlRequest(JSON.stringify(request))).toEqual({
      v: 1,
      sql: 'SELECT 1',
      maxRows: 1_000,
      reply: 'key',
    });
  });

  test.each([
    [{ sql: '   ', reply: 'key' }],
    [{ sql: 'x'.repeat(32_001), reply: 'key' }],
    [{ sql: 'SELECT 1', maxRows: 0, reply: 'key' }],
    [{ sql: 'SELECT 1', maxRows: 20_001, reply: 'key' }],
  ])('rejects %o', (input) => {
    expect(() => prodSqlRequest(input)).toThrow();
  });
});

type Script = Record<string, readonly (readonly unknown[])[]>;

function fakeSession(script: Script, log: string[]): ReadOnlySession {
  return {
    query(text, options) {
      return new Promise((resolve) => {
        log.push(options?.singleStatement === true ? `single:${text}` : text);
        const rows = Object.entries(script).find(([key]) =>
          text.includes(key)
        )?.[1];
        if (rows === undefined) {
          resolve({ columns: [], rows: [] });
          return;
        }
        resolve({ columns: ['value'], rows });
      });
    },
  };
}

const READ_ONLY_ROLE: Script = {
  'AS can_write': [[false]],
  transaction_read_only: [['on']],
  'FROM profile': [['a'], ['b'], ['c']],
};

function insertErrorSession(): ReadOnlySession {
  return {
    query(text, options) {
      if (options?.singleStatement === true) {
        return Promise.reject(
          new Error('cannot execute INSERT in a read-only transaction')
        );
      }
      return fakeSession(READ_ONLY_ROLE, []).query(text);
    },
  };
}

describe('running a query', () => {
  test('runs one statement in a read-only transaction and rolls it back', async () => {
    const log: string[] = [];
    const result = await runReadOnly(
      fakeSession(READ_ONLY_ROLE, log),
      prodSqlRequest({ sql: 'SELECT * FROM profile', maxRows: 2, reply: 'k' }),
      () => 0
    );

    expect(result).toEqual({
      ok: true,
      columns: ['value'],
      rows: [['a'], ['b']],
      truncated: true,
      elapsedMs: 0,
    });
    expect(log[0]).toBe('BEGIN TRANSACTION READ ONLY');
    expect(log).toContain('single:SELECT * FROM profile');
    expect(log.at(-1)).toBe('ROLLBACK');
  });

  test('refuses before running anything when the role can write', async () => {
    const log: string[] = [];
    const result = await runReadOnly(
      fakeSession({ ...READ_ONLY_ROLE, 'AS can_write': [[true]] }, log),
      prodSqlRequest({ sql: 'SELECT * FROM profile', reply: 'k' }),
      () => 0
    );

    expect(result).toEqual({ ok: false, error: WRITABLE_ROLE, refused: true });
    expect(log.some((line) => line.startsWith('single:'))).toBe(false);
    expect(log.at(-1)).toBe('ROLLBACK');
  });

  test('refuses when the transaction is not read-only', async () => {
    const result = await runReadOnly(
      fakeSession({ ...READ_ONLY_ROLE, transaction_read_only: [['off']] }, []),
      prodSqlRequest({ sql: 'SELECT * FROM profile', reply: 'k' }),
      () => 0
    );

    expect(result.ok).toBe(false);
  });

  test('returns a database error to the requester instead of throwing', async () => {
    expect(
      await runReadOnly(
        insertErrorSession(),
        prodSqlRequest({ sql: 'INSERT INTO profile VALUES (1)', reply: 'k' }),
        () => 0
      )
    ).toEqual({
      ok: false,
      error: 'cannot execute INSERT in a read-only transaction',
      refused: false,
    });
  });
});

describe('failing closed', () => {
  test('refuses when the role check itself fails, without running the query', async () => {
    const log: string[] = [];
    const session: ReadOnlySession = {
      query(text, options) {
        return new Promise((resolve) => {
          log.push(options?.singleStatement === true ? `single:${text}` : text);
          if (text.includes('AS can_write'))
            throw new Error('permission denied for pg_roles');
          resolve({ columns: [], rows: [] });
        });
      },
    };
    const result = await runReadOnly(
      session,
      prodSqlRequest({ sql: 'SELECT 1', reply: 'k' }),
      () => 0
    );

    expect(!result.ok && result.refused).toBe(true);
    expect(log.some((line) => line.startsWith('single:'))).toBe(false);
  });

  test('a refusal is loud and survives the trip back', () => {
    const refused: ProdSqlResult = {
      ok: false,
      error: WRITABLE_ROLE,
      refused: true,
    };

    expect(parseProdSqlResult(JSON.stringify(refused))).toEqual(refused);
    expect(renderProdSqlResult(refused, 'table')).toStartWith(
      '!!! PROD SQL REFUSED'
    );
  });
});

describe('result', () => {
  const result: ProdSqlResult = {
    ok: true,
    columns: ['username', 'created_at'],
    rows: [
      ['PregnantApe381', '2026-12-16T00:00:00.000Z'],
      [null, '2026-12-15T00:00:00.000Z'],
    ],
    truncated: false,
    elapsedMs: 12,
  };

  test('survives the trip back to the requester', () => {
    expect(parseProdSqlResult(JSON.stringify(result))).toEqual(result);
  });

  test('renders as a table', () => {
    expect(renderProdSqlResult(result, 'table')).toBe(
      [
        'username       | created_at',
        '---------------+-------------------------',
        'PregnantApe381 | 2026-12-16T00:00:00.000Z',
        '∅              | 2026-12-15T00:00:00.000Z',
        '(2 rows, 12 ms)',
      ].join('\n')
    );
  });
});

describe('options', () => {
  test('reads SQL words, max rows and flags', () => {
    expect(
      parseProdSqlOptions(['--max-rows', '5', '--json', 'SELECT', '1'])
    ).toEqual({
      sql: 'SELECT 1',
      maxRows: 5,
      json: true,
      rotate: false,
      help: false,
    });
    expect(parseProdSqlOptions(['--max-rows=7']).maxRows).toBe(7);
  });

  test('rejects an unknown option', () => {
    expect(() => parseProdSqlOptions(['--write'])).toThrow('Unknown option');
  });
});

describe('dispatch', () => {
  test('finds the run gh created', () => {
    expect(
      dispatchedRunId(
        '✓ Created workflow_dispatch event for prod-sql.yml at main\nhttps://github.com/o/r/actions/runs/49894238779\n'
      )
    ).toBe('49894238779');
  });

  test('explains when gh reports no run', () => {
    expect(() => dispatchedRunId('✓ Created workflow_dispatch event')).toThrow(
      'Update gh'
    );
  });
});
