import { afterEach, expect, mock, test } from 'bun:test';
import { createMultiplayerRefusals } from '@product/game-matchmaking-client/multiplayer-refusals';
import {
  runOptimisticBegin,
  runOptimisticStop,
} from '@product/game-matchmaking-client/optimistic-commands';
import type { MultiplayerSearchRow } from '@product/game-matchmaking-client/use-multiplayer-data';
import type { PlayStakes } from '@product/game-matchmaking-shared/match-choice';
import { games } from '@product/game-ui-client/fixtures/game-ids';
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
    const refresh = mock(async () => {
      setRaw(searchRow('other', 'waiting'));
      flush();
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
  const gate = Promise.withResolvers<void>();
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
    gate.resolve();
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

test.each([undefined, 'casual', 'rated'] as const)(
  'a duplicate search refreshes the queue and checks the requested stakes (%s)',
  async (stakes) => {
    const f = feedback();
    const refused = () =>
      f.state.accept({
        ok: false,
        failures: [
          {
            rule: 'search',
            code: 'CHESS_ALREADY_LOOKING',
            message: 'Already looking',
          },
        ],
      });
    try {
      flush();
      await expect(
        f.state.search('begin', refused, 'fixture/5+0', stakes)
      ).rejects.toThrow('Already looking');
      expect(f.refresh).toHaveBeenCalledTimes(1);
      expect(f.rawSearch()?.standing).toBe('waiting');
      if (stakes === 'rated')
        expect(f.state.error()).toContain('still looking for a casual game');
      else expect(f.state.error()).toBeNull();
    } finally {
      f.dispose();
    }
  }
);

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
          send: async () => {
            throw new Error('Network');
          },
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
  const onFind = mock(async (_clock: string | undefined) => {});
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

test.each([false, true])(
  'a permission decision is never a retry prompt (already waiting=%s)',
  async (waiting) => {
    const f = feedback(waiting ? searchRow('previous', 'waiting') : null);
    const decision = { allowed: false, policyVersion: 'test' };
    const denied = () =>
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
      });
    try {
      await expect(
        f.state.search('begin', denied, 'fixture/5+0', 'rated')
      ).rejects.toThrow('Sign in');
      flush();
      expect(f.state.error()).toBeNull();
      expect(f.state.denial()).toEqual(decision);
    } finally {
      f.dispose();
    }
  }
);

test('an offline retry waits for reconnection and another explicit click', () => {
  const onFind = mock(async (_clock: string | undefined) => {});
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

function interruptedChange(row: MultiplayerSearchRow) {
  const h = createRaceHarness({ initialSearch: row });
  const f = feedback(row, h.search);
  flush();
  const attempt = (timeControl: string, stakes: PlayStakes) =>
    f.state.search(
      'begin',
      () =>
        runOptimisticBegin(
          h.reads,
          {
            ...h.commands,
            send: async () => {
              throw new Error('Disconnected');
            },
          },
          { timeControl, requestId: 'switch', stakes }
        ),
      timeControl,
      stakes
    );
  return { h, f, attempt };
}

test('a failed clock switch keeps the previous queue visible with a recovery prompt', async () => {
  const row = searchRow('previous', 'waiting', 'fixture/5+0');
  const { h, f, attempt } = interruptedChange(row);
  try {
    await expect(attempt('fixture/3+0', 'casual')).rejects.toThrow(
      'Disconnected'
    );
    flush();
    expect(h.search()?.time_control).toBe('fixture/5+0');
    expect(f.state.error()).toContain('connection');
    mountScreen({ stage: 'searching', props: { error: f.state.error() } });
    const alert = screen.getByTestId('multiplayer-error');
    expect(alert).toHaveTextContent('5+0');
    expect(alert).not.toHaveTextContent('Press Back');
    await f.state.search('stop', () => runOptimisticStop(h.reads, h.commands));
    expect(f.state.error()).toBeNull();
    expect(h.search()?.standing).not.toBe('waiting');
  } finally {
    f.dispose();
    h.dispose();
  }
});

test.each([
  ['rated', 'fixture/5+0'],
  ['casual', 'fixture/play'],
] as const)(
  'a failed switch keeps the %s search at %s until the player retries',
  async (stakes, timeControl) => {
    const row = { ...searchRow('previous', 'waiting', timeControl), stakes };
    const target = stakes === 'rated' ? 'casual' : 'rated';
    const { h, f, attempt } = interruptedChange(row);
    try {
      await expect(attempt(timeControl, target)).rejects.toThrow(
        'Disconnected'
      );
      flush();
      expect(h.search()).toEqual(row);
      const choose = mock(() =>
        f.state.search(
          'begin',
          () => h.begin('retry', timeControl, target),
          timeControl,
          target
        )
      );
      const timed = timeControl === 'fixture/5+0';
      const view = mountScreen({
        stage: 'searching',
        props: {
          search: {
            players: timed ? 2 : 4,
            gameName: timed ? 'Connect Four' : 'Hearts',
            gameId: timed ? games.connectFour : games.hearts,
            timeControl: timed ? '5+0' : null,
            stakes,
            seconds: 31,
          },
          error: f.state.error(),
          waitingHelp: {
            otherStakes: { stakes: target, searching: 1, choose },
          },
        },
      });
      const alert = screen.getByTestId('multiplayer-error');
      expect(alert).toHaveTextContent(`still looking for a ${stakes} game`);
      expect(alert).not.toHaveTextContent('Press Back');
      screen.getByTestId('multiplayer-while-waiting').click();
      flush();
      expect(choose).not.toHaveBeenCalled();
      screen.getByTestId('multiplayer-other-stakes').click();
      expect(choose).toHaveBeenCalledTimes(1);
      await choose.mock.results[0]?.value;
      expect(h.search()?.stakes).toBe(target);
      view.set({ error: f.state.error() });
      expect(screen.queryByTestId('multiplayer-error')).toBeNull();
    } finally {
      f.dispose();
      h.dispose();
    }
  }
);

test.each([false, true])(
  'a refused withdrawal keeps Stop and its warning after losing Find acknowledgement (synced=%s)',
  async (syncOnFind) => {
    const committed = Promise.withResolvers<void>();
    let control = false;
    const h = createRaceHarness({
      syncOnFind,
      lostResponse: {
        committed: committed.resolve,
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
        runOptimisticStop(h.reads, { ...h.commands, refresh: async () => {} })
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
        props: { error: f.state.error() },
      });
      expect(screen.getByTestId('multiplayer-error').textContent).toContain(
        'Press Back to try again'
      );
      expect(screen.getByTestId('multiplayer-waiting')).toBeVisible();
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
