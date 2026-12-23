import { expect, test } from 'bun:test';
import {
  type OptimisticCommandPort,
  runOptimisticBegin,
  runOptimisticStop,
} from '@libs/game-matchmaking-client-ts/optimistic-commands';
import { opponentSearchId } from '@libs/game-matchmaking-search-shared-ts/search-config';
import { flush } from 'solid-js';
import { createRaceHarness, searchRow } from './optimistic-search-fixture';

const first = opponentSearchId('alice', 'first');
const replacement = searchRow(
  opponentSearchId('alice', 'other-device'),
  'waiting'
);

test('a pending withdrawal records the original ticket when the account changes before acknowledgement', async () => {
  const committed = Promise.withResolvers<undefined>();
  let account = 'alice';
  const h = createRaceHarness({
    lostResponse: {
      committed: () => committed.resolve(undefined),
      beforeWithdrawal: () => {
        account = 'bob';
      },
    },
  });
  try {
    const reads = { ...h.reads, myId: () => account };
    const pending = runOptimisticBegin(reads, h.commands, {
      timeControl: 'fixture/5+0',
      requestId: 'first',
    });
    await committed.promise;
    await Promise.all([pending, runOptimisticStop(reads, h.commands)]);
    expect(h.optimistic.searchSession.lastStoppedId).toBe(first);
  } finally {
    h.dispose();
  }
});

function interruptRefresh(port: OptimisticCommandPort) {
  const disconnected = Promise.withResolvers<undefined>();
  const reconnected = Promise.withResolvers<undefined>();
  let online = true;
  const commands: OptimisticCommandPort = {
    ...port,
    online: () => online,
    refresh: async () => {
      online = false;
      disconnected.resolve(undefined);
      await reconnected.promise;
    },
  };
  return {
    commands,
    disconnected: disconnected.promise,
    reconnect() {
      online = true;
      reconnected.resolve(undefined);
    },
  };
}

test('a delayed Stop cannot cancel a replacement ticket on the same clock', async () => {
  const h = createRaceHarness({});
  try {
    await h.begin('first', 'fixture/5+0');
    const link = interruptRefresh(h.commands);
    const stop = runOptimisticStop(h.reads, link.commands);
    await link.disconnected;
    expect(link.commands.online()).toBeFalse();
    expect(h.search()).toBeNull();
    h.receive(replacement);
    link.reconnect();
    await stop;
    flush();
    expect(h.calls).toEqual(['findChessOpponent']);
    expect(h.search()).toEqual(replacement);
    expect(h.optimistic.searchSession.active).toBeNull();

    await runOptimisticStop(h.reads, h.commands);
    expect(h.calls).toEqual(['findChessOpponent', 'stopFindingChessOpponent']);
    expect(h.optimistic.searchSession.lastStoppedId).toBe(
      replacement.search_id
    );
  } finally {
    h.dispose();
  }
});

test.each([
  replacement,
  { ...replacement, standing: 'matched', match_id: 'game-from-other-device' },
])(
  'a clock switch cannot queue again after reconnect returns $standing',
  async (row) => {
    const h = createRaceHarness({ initialSearch: searchRow(first, 'waiting') });
    try {
      const link = interruptRefresh(h.commands);
      const switching = runOptimisticBegin(h.reads, link.commands, {
        requestId: 'switch',
        timeControl: 'fixture/3+0',
      });
      await link.disconnected;
      expect(h.calls).toEqual(['stopFindingChessOpponent']);
      expect(h.optimistic.searchSession.lastStoppedId).toBe(first);
      h.receive(row);
      link.reconnect();
      await switching;
      flush();
      expect(h.calls).toEqual(['stopFindingChessOpponent']);
      expect(h.search()).toEqual(row);
      expect(h.game()?.id).toBe(row.match_id ?? undefined);
      expect(h.optimistic.search()).toBeNull();
    } finally {
      h.dispose();
    }
  }
);

test('an expired ticket clears pending Find on reconnect even if waiting never synced', async () => {
  const h = createRaceHarness({});
  try {
    await h.begin('first', 'fixture/5+0');
    h.receive(searchRow('previous', 'ended'));
    expect(h.search()?.standing).toBe('waiting');
    h.receive(searchRow(first, 'ended'));
    expect(h.search()?.standing).toBe('ended');
    expect(h.optimistic.searchSession.active).toBeNull();
    expect(h.calls).toEqual(['findChessOpponent']);
    await h.begin('fresh', 'fixture/3+0');
    h.syncLocal();
    expect(h.calls).toEqual(['findChessOpponent', 'findChessOpponent']);
    expect(h.search()?.time_control).toBe('fixture/3+0');
  } finally {
    h.dispose();
  }
});

test('Stop queued behind a delayed Find response leaves a replacement search untouched', async () => {
  const ack = Promise.withResolvers<undefined>();
  const sent = Promise.withResolvers<undefined>();
  const h = createRaceHarness({
    gates: [ack],
    onSend: () => sent.resolve(undefined),
  });
  try {
    const find = h.begin('first', 'fixture/5+0');
    await sent.promise;
    const stop = runOptimisticStop(h.reads, h.commands);
    h.receive(replacement);
    ack.resolve(undefined);
    await Promise.all([find, stop]);
    flush();
    expect(h.calls).toEqual(['findChessOpponent']);
    expect(h.search()).toEqual(replacement);
  } finally {
    h.dispose();
  }
});

test('a refresh finishing offline cannot send a queued Stop or retry it on reconnect', async () => {
  const h = createRaceHarness({});
  let online = true;
  try {
    await h.begin('first', 'fixture/5+0');
    const stop = runOptimisticStop(h.reads, {
      ...h.commands,
      online: () => online,
      refresh: () =>
        new Promise<void>((resolve) => {
          online = false;
          h.syncLocal();

          resolve();
        }),
    });
    await expect(stop).rejects.toThrow('Offline');
    flush();
    expect(h.search()?.search_id).toBe(first);
    online = true;
    h.receive(replacement);
    expect(h.calls).toEqual(['findChessOpponent']);
    expect(h.search()).toEqual(replacement);
  } finally {
    h.dispose();
  }
});
