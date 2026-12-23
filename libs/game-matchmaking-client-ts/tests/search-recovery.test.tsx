import { afterEach, expect, mock, test } from 'bun:test';
import { createMultiplayerRefusals } from '@libs/game-matchmaking-client-ts/multiplayer-refusals';
import {
  runOptimisticBegin,
  runOptimisticStop,
} from '@libs/game-matchmaking-client-ts/optimistic-commands';
import type { MultiplayerSearchRow } from '@libs/game-matchmaking-client-ts/use-multiplayer-data';
import { cleanup, screen } from '@solidjs/testing-library';
import { createRoot, createSignal, flush } from 'solid-js';
import { mountScreen } from './matchmaking-screen-fixture';
import { createRaceHarness, searchRow } from './optimistic-search-fixture';

afterEach(cleanup);

function feedback(
  initial: MultiplayerSearchRow | null = null,
  search?: () => MultiplayerSearchRow | null
) {
  return createRoot((dispose) => {
    const [rawSearch, setRaw] = createSignal(initial);
    const refresh = mock(() => {
      setRaw(searchRow('other', 'waiting'));
      flush();
      return Promise.resolve();
    });
    const state = createMultiplayerRefusals(
      {
        gameId: () => 'fixture',
        game: () => null,
        rawSearch,
        search: search ?? rawSearch,
      },
      refresh,
      () => true
    );
    return { state, rawSearch, refresh, dispose };
  });
}

test('a rejected Find keeps the reason through rollback and clears it on retry', async () => {
  const h = createRaceHarness({});
  const f = feedback(null, h.search);
  const gate = Promise.withResolvers<undefined>();
  try {
    flush();
    const pending = f.state.search('begin', () =>
      runOptimisticBegin(
        h.reads,
        {
          ...h.commands,
          send: async () => {
            await gate.promise;
            return f.state.accept({
              ok: false,
              failures: [
                { rule: 'search', code: 'BUSY', message: 'Pool paused' },
              ],
            });
          },
        },
        { timeControl: 'fixture/5+0', requestId: 'req-1' }
      )
    );
    flush();
    expect(h.search()?.standing).toBe('waiting');
    gate.resolve(undefined);
    await expect(pending).rejects.toThrow('Pool paused');
    flush();
    expect(h.search()).toBeNull();
    expect(f.state.error()).toBe('Pool paused');
    await f.state.search('begin', () => h.begin('req-2', 'fixture/5+0'));
    expect(f.state.error()).toBeNull();
    expect(h.search()?.standing).toBe('waiting');
  } finally {
    f.dispose();
    h.dispose();
  }
});

test('a duplicate search refreshes the existing queue without reporting a failed Stop', async () => {
  const f = feedback();
  try {
    flush();
    await expect(
      f.state.search('begin', () =>
        f.state.accept({
          ok: false,
          failures: [
            {
              rule: 'search',
              code: 'CHESS_ALREADY_LOOKING',
              message: 'Already looking',
            },
          ],
        })
      )
    ).rejects.toThrow('Already looking');
    expect(f.refresh).toHaveBeenCalledTimes(1);
    expect(f.rawSearch()?.standing).toBe('waiting');
    expect(f.state.error()).toBeNull();
  } finally {
    f.dispose();
  }
});

test('interrupted Stop retains the active search and offers another attempt', async () => {
  const row = searchRow('initial', 'waiting');
  const h = createRaceHarness({ initialSearch: row });
  const f = feedback(row, h.search);
  try {
    flush();
    await expect(
      f.state.search('stop', () =>
        runOptimisticStop(h.reads, {
          ...h.commands,
          send: () => Promise.reject(new Error('Network')),
        })
      )
    ).rejects.toThrow('Network');
    flush();
    expect(h.search()?.standing).toBe('waiting');
    expect(f.state.error()).toContain('connection');
    await f.state.search('stop', () => runOptimisticStop(h.reads, h.commands));
    expect(f.state.error()).toBeNull();
    expect(h.search()?.standing).not.toBe('waiting');
  } finally {
    f.dispose();
    h.dispose();
  }
});

test('Retry search waits for a click and submits the selected clock once', () => {
  const onFind = mock((_clock: string | undefined) => Promise.resolve());
  const view = mountScreen({
    stage: 'idle',
    props: {
      error: 'Pool paused',
      find: { players: 4, timed: true, timeControl: '3d' },
      onFind,
    },
  });
  const button = screen.getByTestId('multiplayer-find');
  expect(button.textContent).toBe('Retry search');
  expect(screen.getByTestId('multiplayer-error').textContent).toContain(
    'Pool paused'
  );
  expect(onFind).not.toHaveBeenCalled();
  button.click();
  expect(onFind).toHaveBeenCalledTimes(1);
  expect(onFind).toHaveBeenCalledWith('3d');
  view.set({ error: null });
  expect(screen.queryByTestId('multiplayer-error')).toBeNull();
});

test('server permission decisions do not become transport errors or retry prompts', async () => {
  const f = feedback();
  try {
    const decision = { allowed: false, policyVersion: 'test' };
    await expect(
      f.state.search('begin', () =>
        f.state.accept({
          ok: false,
          failures: [
            {
              rule: 'search',
              code: 'DENIED',
              message: 'Sign in',
              meta: { decision },
            },
          ],
        })
      )
    ).rejects.toThrow('Sign in');
    flush();
    expect(f.state.error()).toBeNull();
    expect(f.state.denial()).toEqual(decision);
  } finally {
    f.dispose();
  }
});

test('an offline retry waits for reconnection and another explicit click', () => {
  const onFind = mock((_clock: string | undefined) => Promise.resolve());
  const view = mountScreen({
    stage: 'idle',
    props: { error: 'Connection lost', online: false, onFind },
  });
  screen.getByTestId('multiplayer-find').click();
  view.set({ online: true });
  expect(onFind).not.toHaveBeenCalled();
  screen.getByTestId('multiplayer-find').click();
  expect(onFind).toHaveBeenCalledTimes(1);
  expect(onFind).toHaveBeenCalledWith(undefined);
});

test('a failed clock switch keeps the previous queue visible with a recovery prompt', async () => {
  const row = searchRow('previous', 'waiting', 'fixture/5+0');
  const h = createRaceHarness({ initialSearch: row });
  const f = feedback(row, h.search);
  try {
    flush();
    const timeControl = 'fixture/3+0';
    const attempt = f.state.search(
      'begin',
      () =>
        runOptimisticBegin(
          h.reads,
          {
            ...h.commands,
            send: () => Promise.reject(new Error('Disconnected')),
          },
          { timeControl, requestId: 'switch' }
        ),
      timeControl
    );
    await expect(attempt).rejects.toThrow('Disconnected');
    flush();
    expect(h.search()?.time_control).toBe('fixture/5+0');
    expect(f.state.error()).toContain('connection');
    await f.state.search('stop', () => runOptimisticStop(h.reads, h.commands));
    expect(f.state.error()).toBeNull();
    expect(h.search()?.standing).not.toBe('waiting');
  } finally {
    f.dispose();
    h.dispose();
  }
});

test.each([false, true])(
  'a refused withdrawal keeps Stop and its warning after losing Find acknowledgement (synced=%s)',
  async (syncOnFind) => {
    const committed = Promise.withResolvers<undefined>();
    let control = false;
    const h = createRaceHarness({
      syncOnFind,
      lostResponse: {
        committed: () => committed.resolve(undefined),
        beforeWithdrawal() {
          if (!control) throw new Error('Use this device');
        },
      },
    });
    const f = createRoot((dispose) => {
      const state = createMultiplayerRefusals(
        {
          gameId: () => 'fixture',
          game: h.game,
          rawSearch: h.reads.rawSearch,
          search: h.search,
        },
        h.commands.refresh,
        () => true
      );
      return { state, dispose };
    });
    const stop = () =>
      f.state.search('stop', () =>
        runOptimisticStop(h.reads, {
          ...h.commands,
          refresh: () => Promise.resolve(),
        })
      );
    try {
      const find = h.begin('lost', 'fixture/3+0');
      await committed.promise;
      expect(h.reads.rawSearch() !== null).toBe(syncOnFind);
      await expect(stop()).rejects.toThrow('Use this device');
      await find;
      flush();
      expect(h.search()?.time_control).toBe('fixture/3+0');
      expect(f.state.error()).toBeTruthy();
      mountScreen({
        stage: h.search()?.standing === 'waiting' ? 'searching' : 'idle',
        props: { error: f.state.error(), onStop: stop },
      });
      expect(screen.getByTestId('multiplayer-error').textContent).toContain(
        'Press Stop searching to try again'
      );
      expect(screen.getByTestId('multiplayer-stop')).toBeEnabled();
      expect(screen.queryByTestId('multiplayer-find')).toBeNull();
      control = true;
      await stop();
      h.syncLocal();
      expect(h.search()?.standing).toBe('ended');
      expect(f.state.error()).toBeNull();
    } finally {
      f.dispose();
      h.dispose();
    }
  }
);
