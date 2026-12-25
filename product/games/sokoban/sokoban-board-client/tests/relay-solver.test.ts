import { expect, test } from 'bun:test';
import { installActorHost, openActor } from '@platform/actor-shared/actor';
import { localPorts } from '@platform/actor-shared/actor-protocol';
import {
  readDepot,
  shifts,
  solveRelay,
} from '@product/sokoban-shared/relay-rules';
import { relaySolver, requestRelaySolution } from '../src/relay-solver';
import entry from '../src/sokoban-relay.actor';

test('relay actor preserves shortest paths, impossible boards and search limits', async () => {
  const actor = openActor(relaySolver, {
    host: () => {
      const [client, server] = localPorts();
      entry(server);
      return client;
    },
  });
  try {
    for (const rows of shifts) {
      expect(await actor.ask(rows)).toEqual(solveRelay(readDepot(rows)));
    }
    expect(await actor.ask(['#####', '#$1.#', '##2##'])).toBe('impossible');
    expect(
      await actor.ask([
        '##########',
        '#1      2#',
        '#        #',
        '#  $  $  #',
        '#        #',
        '#        #',
        '# .    . #',
        '##########',
      ])
    ).toBe('limit');
    await expect(actor.ask(['bad'])).rejects.toThrow('Invalid actor input');
    expect(relaySolver.output([{}])).toBe(false);
  } finally {
    actor.stop();
  }
});

test('closing a check stops its worker and suppresses stale failures', async () => {
  let closed = 0;
  const statuses: unknown[] = [];
  const uninstall = installActorHost((name) => {
    expect(name).toBe('sokoban-relay');
    return {
      post: () => undefined,
      listen: () => undefined,
      close: () => {
        closed++;
      },
    };
  });
  try {
    const close = requestRelaySolution(shifts[0], (value) =>
      statuses.push(value)
    );
    close();
    await Promise.resolve();
    expect(closed).toBe(1);
    expect(statuses).toEqual([]);
  } finally {
    uninstall();
  }
});

test('invalid requests surface a failure distinct from an impossible layout', async () => {
  const result = await new Promise((resolve) =>
    requestRelaySolution([], resolve)
  );
  expect(result).toBe('failed');
});

test('worker startup errors leave the editor available for recovery', () => {
  const uninstall = installActorHost(() => {
    throw new Error('unavailable');
  });
  try {
    const results: unknown[] = [];
    requestRelaySolution(shifts[0], (value) => results.push(value))();
    expect(results).toEqual(['failed']);
  } finally {
    uninstall();
  }
});
