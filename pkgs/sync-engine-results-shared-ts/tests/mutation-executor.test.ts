import { expect, test } from 'bun:test';
import {
  assertExecutorsMatchContracts,
  hasActionMarker,
  isActionRequired,
  mutationExecutorRegistry,
  requireAction,
} from '@pkgs/sync-engine-results-shared-ts/mutation-executor';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import { mutationRegistry } from '@pkgs/sync-engine-shared-ts/mutations-registry';
import { idParams, numberSchema } from './schema-fixture';

function serverContract(name: string) {
  return defineMutation({
    name,
    execution: 'server',
    args: idParams,
    result: numberSchema,
  });
}

const publish = serverContract('publish');
const archive = serverContract('archive');
const rename = defineMutation({
  name: 'rename',
  args: idParams,
  run: () => Promise.resolve(),
});
const publishExecutor = {
  contract: publish,
  execute: () => Promise.resolve(1),
};
const archiveExecutor = {
  contract: archive,
  execute: () => Promise.resolve(2),
};

test('only server contracts require executors, indexed by mutation name', () => {
  const mutations = mutationRegistry([publish, rename, archive]);
  const executors = mutationExecutorRegistry([
    archiveExecutor,
    publishExecutor,
  ]);
  expect(executors['publish']).toBe(publishExecutor);
  expect(executors['archive']).toBe(archiveExecutor);
  expect(Object.keys(executors).sort()).toEqual(['archive', 'publish']);
  expect(() =>
    assertExecutorsMatchContracts(mutations, executors)
  ).not.toThrow();
});

test('duplicate executors and mismatched contracts fail registration', () => {
  const impostor = { ...publishExecutor, contract: serverContract('publish') };
  expect(() => mutationExecutorRegistry([publishExecutor, impostor])).toThrow(
    'Duplicate mutation executor: publish'
  );
  const mutations = mutationRegistry([publish]);
  expect(() => assertExecutorsMatchContracts(mutations, {})).toThrow(
    'publish has no server implementation'
  );
  expect(() =>
    assertExecutorsMatchContracts(
      mutations,
      mutationExecutorRegistry([impostor])
    )
  ).toThrow('implementation targets a different contract');
});

test('executors cannot target unregistered or replicated mutations', () => {
  const executors = mutationExecutorRegistry([publishExecutor]);
  const replicated = { ...rename, name: 'publish' };
  for (const mutations of [{}, mutationRegistry([replicated])]) {
    expect(() => assertExecutorsMatchContracts(mutations, executors)).toThrow(
      'publish has no registered server mutation'
    );
  }
});

const url = 'https://pay.example/session';

test('action envelopes keep the capability separate from public results', () => {
  for (const result of [
    { provider: 'paddle' },
    { sessionId: 'session' },
    null,
  ]) {
    const output = requireAction(result, { url });
    expect(output).toEqual({ requiresAction: true, result, url });
    expect(isActionRequired(output)).toBe(true);
    expect(hasActionMarker(output)).toBe(true);
    expect(isActionRequired(result)).toBe(false);
  }
});

test('incomplete or mistyped action envelopes cannot direct the worker to open a URL', () => {
  const valid = requireAction({ provider: 'paddle' }, { url });
  const ordinary: unknown[] = [
    'ok',
    null,
    { url, result: valid.result },
    { ...valid, requiresAction: false },
    { ...valid, requiresAction: 'true' },
  ];
  for (const output of ordinary) {
    expect(hasActionMarker(output)).toBe(false);
    expect(isActionRequired(output)).toBe(false);
  }
  const invalid: unknown[] = [
    { requiresAction: true, result: valid.result },
    { requiresAction: true, url },
    { ...valid, url: 7 },
    { ...valid, url: null },
  ];
  for (const output of invalid) {
    expect(hasActionMarker(output)).toBe(true);
    expect(isActionRequired(output)).toBe(false);
  }
});
