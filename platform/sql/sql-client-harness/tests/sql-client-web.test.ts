import { describe, expect, test } from 'bun:test';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import { exploreWithinBounds } from '@platform/exploratory-testing-shared/bounded-exploration';
import {
  get,
  ownerId,
  ownerRows,
  tabIdList,
  wipeCount,
} from '@platform/sql-client-harness/client-state';
import {
  bumpEpoch,
  connect,
  corruptStore,
  fillPool,
  freePool,
  killTabAction,
  put,
  SQL_CLIENT_WEB_TARGET,
} from '@platform/sql-client-harness/system';
import { requireStore } from '@platform/sql-client-harness/types';

const setup = {
  fidelity: 'in-process',
  input: null,
  network: null,
  decisions: null,
} as const;

test('web SQL explores tabs, pool exhaustion, corruption and epochs', async () => {
  const { problems, tally } = await exploreWithinBounds(SQL_CLIENT_WEB_TARGET, {
    seed: '1',
    batches: 5,
    scenariosPerBatch: 8,
    strategies: ['rare', 'faults'],
  });
  expect(problems).toEqual([]);
  expect(tally.strategies['rare']).toBeGreaterThan(0);
  expect(tally.sweptSteps).toBeGreaterThan(0);
  expect(tally.applied).toBeGreaterThanOrEqual(40);
  expect(tally.checks['sql-client.in-sync']).toBe(
    tally.applied + tally.sweptSteps
  );
  expect(tally.virtualMs).toBeGreaterThan(0);
}, 180_000);

describe('SQL cache recovery', () => {
  test('losing the image during a full pool outage cannot erase the expectation for the next owner', async () => {
    await using s = await SQL_CLIENT_WEB_TARGET.open({ ...setup, seed: 1 });
    await s.apply(put, { tabId: 't0', key: 'a', value: '1' });
    await s.apply(connect, 't1');
    await s.apply(put, { tabId: 't1', key: 'a', value: '' });
    await s.apply(fillPool);
    await s.apply(killTabAction, 't0');
    expect(await s.read(ownerId)).toBe('t1');
    expect(await s.read(ownerRows)).toEqual({});
    const store = await s.read(({ board }) => requireStore(board));
    store.image = null;
    const { failure, scenario } = await s.finish();
    expect(failure).toMatchObject({
      kind: 'invariant',
      phase: 'settle',
      invariant: 'sql-client.writes-survive-failover',
    });
    expect(failure?.message).toContain('a=undefined, expected ""');
    const corrected = await replayScenario(
      SQL_CLIENT_WEB_TARGET,
      scenario,
      null
    );
    expect(corrected.failure).toBeNull();
    expect(corrected.checks['sql-client.owner-recovers']).toBe(1);
    expect(corrected.checks['sql-client.writes-survive-failover']).toBe(1);
  });

  test('a lone memory-backed tab keeps its writes across OPFS faults and reopening', async () => {
    await using s = await SQL_CLIENT_WEB_TARGET.open({
      ...setup,
      seed: 1,
      input: {
        backend: 'emulates-sqlite',
        tabCount: 1,
        poolCapacity: 2,
        schemaEpoch: 1,
      },
    });
    await s.apply(put, { tabId: 't0', key: 'recovery', value: 'kept' });
    await s.apply(corruptStore);
    await s.apply(fillPool);
    await s.apply(killTabAction, 't0');
    await s.apply(connect, 't0');
    expect(await s.read(ownerRows)).toEqual({ recovery: 'kept' });
    expect(await s.read(wipeCount)).toBe(0);
  });
});

describe('sql-client web multi-tab system PBT', () => {
  test('named fault pins recover to a usable cache', async () => {
    await using s1 = await SQL_CLIENT_WEB_TARGET.open({ ...setup, seed: 1 });
    await s1.apply(connect, 't0');
    await s1.apply(put, { tabId: 't0', key: 'a', value: '1' });
    await s1.apply(fillPool);
    await s1.apply(killTabAction, 't0');
    expect(await s1.read(ownerRows)).toEqual({});
    expect(await s1.read(wipeCount)).toBe(0);
    await s1.apply(freePool);
    await s1.apply(connect, 't0');
    expect(await s1.read(get, 't0', 'a')).toBe('1');
    expect(await s1.read(wipeCount)).toBe(0);

    await using s2 = await SQL_CLIENT_WEB_TARGET.open({ ...setup, seed: 1 });
    await s2.apply(put, { tabId: 't1', key: 'old', value: '1' });
    await s2.apply(connect, 't0');
    await s2.apply(corruptStore);
    await s2.apply(killTabAction, 't1');
    expect(await s2.read(ownerRows)).toEqual({});
    expect(await s2.read(wipeCount)).toBe(1);
    await s2.apply(put, { tabId: 't0', key: 'a', value: '1' });
    await s2.apply(connect, 't1');
    await s2.apply(killTabAction, 't0');
    expect(await s2.read(ownerId)).toBe('t1');
    expect(await s2.read(ownerRows)).toEqual({ a: '1' });
    expect(await s2.read(wipeCount)).toBe(1);

    await using s3 = await SQL_CLIENT_WEB_TARGET.open({ ...setup, seed: 1 });
    await s3.apply(connect, 't0');
    await s3.apply(put, { tabId: 't0', key: 'a', value: '1' });
    await s3.apply(bumpEpoch);
    await s3.apply(killTabAction, 't0');
    await s3.apply(connect, 't0');
    expect(await s3.read(get, 't0', 'a')).toBeNull();
    expect(await s3.read(ownerRows)).toEqual({});

    await using s4 = await SQL_CLIENT_WEB_TARGET.open({ ...setup, seed: 1 });
    await s4.apply(connect, 't0');
    await s4.apply(connect, 't1');
    await s4.apply(put, { tabId: 't0', key: 'a', value: '1' });
    await s4.apply(killTabAction, 't0');
    expect(await s4.read(get, 't1', 'a')).toBe('1');
  }, 120_000);

  test('start boots a store plus tabs and elects one owner', async () => {
    await using s = await SQL_CLIENT_WEB_TARGET.open({ ...setup, seed: 7 });
    expect(await s.read(tabIdList)).toEqual(['t0', 't1']);
    expect(await s.read(ownerId)).toBeNull();

    await s.apply(connect, 't0');
    await s.apply(connect, 't1');

    expect(await s.read(ownerId)).toBe('t0');
    expect(await s.read(ownerRows)).toEqual({});
  });
});
