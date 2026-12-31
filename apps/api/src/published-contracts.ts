import { assert } from '@platform/assert-shared/singleton';
import {
  canonicalJson,
  sha256Hex,
} from '@platform/sync-engine-shared/canonical';
import {
  isServerMutation,
  type MutationRegistry,
} from '@platform/sync-engine-shared/mutations-types';
import {
  isResultQuery,
  type QueryRegistry,
} from '@platform/sync-engine-shared/queries-types';
import {
  SYNC_PROTOCOL_VERSION,
  versionedContract,
} from '@platform/sync-engine-shared/v2';
import { positionReaders } from '@platform/turn-game-shared/game-capabilities';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import { toJSONSchema } from 'zod/mini';
import { $ZodType } from 'zod/v4/core';

export type ContractManifest = {
  readonly protocol: number;
  readonly mutations: readonly string[];
  readonly queries: readonly string[];
  readonly fingerprints: Readonly<Record<string, string>>;
};

type Schema = { readonly '~standard': { readonly vendor: string } };

function shape(schema: Schema | undefined, direction: 'input' | 'output') {
  if (!schema) return null;
  if (schema instanceof $ZodType)
    return toJSONSchema(schema, {
      io: direction,
      target: 'draft-2020-12',
      unrepresentable: 'any',
    });
  const standard = schema['~standard'];
  const json = 'jsonSchema' in standard ? standard.jsonSchema : undefined;
  if (typeof json !== 'object' || !json || !(direction in json))
    return { vendor: standard.vendor };
  const convert: unknown = Reflect.get(json, direction);
  assert.ok(typeof convert === 'function', 'contract must expose JSON schema');
  return convert({
    target: 'draft-2020-12',
    libraryOptions: { unrepresentable: 'any' },
  }) as unknown;
}

function fingerprint(definition: unknown) {
  return sha256Hex(canonicalJson(definition));
}

export function publishedContracts(
  mutations: MutationRegistry,
  queries: QueryRegistry
): ContractManifest {
  const fingerprints: Record<string, string> = {};
  for (const m of Object.values(mutations)) {
    fingerprints['mutations:' + m.name] = fingerprint({
      input: shape(m.args, 'input'),
      execution: m.execution ?? 'replicated',
      ...(isServerMutation(m)
        ? { output: shape(m.result, 'output'), action: m.action ?? null }
        : {}),
    });
  }
  for (const q of Object.values(queries)) {
    fingerprints['queries:' + q.name] = fingerprint({
      input: shape(q.params, 'input'),
      storage: q.storage,
      ...(isResultQuery(q)
        ? { version: q.version, output: shape(q.result, 'output') }
        : { tables: [...q.hydrates].sort() }),
    });
  }
  return {
    protocol: SYNC_PROTOCOL_VERSION,
    mutations: Object.keys(mutations).sort(),
    queries: Object.keys(queries).sort(),
    fingerprints: Object.fromEntries(
      Object.entries(fingerprints).sort(([a], [b]) => (a < b ? -1 : 1))
    ),
  };
}

export function assertRetainedContracts(
  published: ContractManifest,
  current: ContractManifest,
  mode: 'serve' | 'publish' = 'serve'
): void {
  assert.equals(
    current.protocol,
    published.protocol,
    'published sync protocol'
  );
  for (const kind of ['queries', 'mutations'] as const) {
    const retained = new Set(published[kind]);
    for (const name of retained) {
      const key = kind + ':' + name;
      assert.ok(
        typeof published.fingerprints[key] === 'string' &&
          current.fingerprints[key] === published.fingerprints[key],
        'Retain the published contract and add a new version for ' + key
      );
    }
    for (const name of current[kind])
      assert.ok(
        retained.has(name) ||
          (mode === 'publish' &&
            versionedContract(name) &&
            !retained.has(name.replace(/@v1$/, ''))),
        'Publish new contracts under a distinct @vN name: ' + name
      );
  }
}

export function readerInventory(rules: TurnGames) {
  return positionReaders(rules.games)
    .map(({ id, edition }) => id + '@' + (edition ?? '0_legacy'))
    .sort();
}

export function requireEditions(
  required: readonly string[],
  available: readonly string[],
  mode: 'serve' | 'publish' = 'serve'
) {
  for (const edition of required)
    assert.ok(
      available.includes(edition),
      'Retain the published game reader for ' + edition
    );
  if (mode === 'serve')
    for (const edition of available)
      assert.ok(
        required.includes(edition),
        'Publish the game reader for ' + edition
      );
}
