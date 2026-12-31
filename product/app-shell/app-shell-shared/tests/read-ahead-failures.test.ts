import { describe, expect, test } from 'bun:test';
import { attachRequestReadScope } from '@platform/sql-client-shared/statement-cache';
import type {
  Mutation,
  MutationDb,
} from '@platform/sync-engine-shared/mutations-types';
import { parseStandardSchema } from '@platform/sync-engine-shared/standard-schema';
import { loadAppMutations } from '@product/app-shell-shared/app-subs-mutations';

const AUTH = {
  actorId: 'a-member',
  accountId: 'an-account',
  deviceId: 'a-device',
  isAnon: false,
};

const SAMPLES: Readonly<Record<string, unknown>> = {
  array: [],
  boolean: true,
  integer: 1,
  null: null,
  number: 1,
  string: 'a-sample',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sampleOf(_key: string, described: unknown): unknown {
  if (!isRecord(described)) return described;
  if ('const' in described) return described['const'];
  for (const choices of ['enum', 'anyOf', 'oneOf']) {
    const listed: unknown = described[choices];
    if (Array.isArray(listed)) return listed[0];
  }
  if (described['type'] === 'object') return described['properties'] ?? {};
  if (described['type'] === 'array' && Number(described['minItems']) > 0)
    return [described['items']];
  const type = String(described['type']);
  return Object.hasOwn(SAMPLES, type) ? SAMPLES[type] : described;
}

function describeArguments({ name, args }: Mutation<unknown>): unknown {
  const standard: unknown = args['~standard'];
  const written = isRecord(standard) ? standard['jsonSchema'] : null;
  if (!isRecord(written) || typeof written['input'] !== 'function')
    throw new Error(
      `${name}: its argument schema has no JSON form, so no sample can be made`
    );
  return Reflect.apply(written['input'], written, [
    { target: 'draft-2020-12' },
  ]);
}

async function sampleArguments(change: Mutation<unknown>): Promise<unknown> {
  const sample: unknown = JSON.parse(
    JSON.stringify(describeArguments(change)),
    sampleOf
  );
  const parsed = await parseStandardSchema(change.args, sample);
  if (parsed.ok) return parsed.value;
  throw new Error(
    `${change.name}: ${JSON.stringify(sample)} is no valid sample, teach sampleOf this schema: ${JSON.stringify(parsed.issues)}`
  );
}

function abortedTransaction(): {
  readonly tx: MutationDb;
  readonly refused: readonly string[];
} {
  const refused: string[] = [];
  const refuse = (statement: { readonly sql: string }): Promise<never> => {
    refused.push(statement.sql);
    return Promise.reject(
      Object.assign(
        new Error(`current transaction is aborted: ${statement.sql}`),
        { code: '25P02' }
      )
    );
  };
  return {
    tx: attachRequestReadScope<MutationDb>({ query: refuse, run: refuse }),
    refused,
  };
}

function untilTheTestRunnerSawUnhandledErrors(): Promise<void> {
  return new Promise((done) => {
    setImmediate(done);
  });
}

const READING_AHEAD = Object.values(await loadAppMutations()).filter(
  ({ readAhead }) => readAhead !== undefined
);

describe('changes that read ahead in a transaction the database aborts', () => {
  test('are found in the registry', () => {
    expect(READING_AHEAD.length).toBeGreaterThan(0);
  });

  test.each(READING_AHEAD.map((change) => [change.name, change] as const))(
    '%s leaves no failed read without a handler',
    async (name, change) => {
      const args = await sampleArguments(change);
      const { tx, refused } = abortedTransaction();
      change.readAhead?.(tx, args, AUTH);
      await untilTheTestRunnerSawUnhandledErrors();
      expect(
        refused.length,
        `${name} reads nothing ahead with ${JSON.stringify(args)}, so nothing was checked`
      ).toBeGreaterThan(0);
    }
  );
});
