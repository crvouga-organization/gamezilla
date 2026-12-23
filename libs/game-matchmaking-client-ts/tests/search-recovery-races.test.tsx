import { expect, test } from 'bun:test';
import { createMultiplayerRefusals } from '@libs/game-matchmaking-client-ts/multiplayer-refusals';
import {
  runOptimisticBegin,
  runOptimisticStop,
} from '@libs/game-matchmaking-client-ts/optimistic-commands';
import { createRoot, createSignal, flush } from 'solid-js';
import { createRaceHarness } from './optimistic-search-fixture';

function pendingFind(transport = false) {
  const gate = Promise.withResolvers<undefined>();
  const started = Promise.withResolvers<undefined>();
  const h = createRaceHarness({});
  return createRoot((dispose) => {
    const [gameId, select] = createSignal('fixture');
    const state = createMultiplayerRefusals(
      { gameId, game: h.game, rawSearch: h.reads.rawSearch, search: h.search },
      h.commands.refresh,
      () => true
    );
    const commands = {
      ...h.commands,
      clearError: () => {
        state.clearError();
        state.clearDenial();
      },
      send: async () => {
        const origin = gameId();
        started.resolve(undefined);
        await gate.promise;
        if (transport) throw new Error('Disconnected');
        await state.accept(
          {
            ok: false,
            failures: [
              { rule: 'search', code: 'BUSY', message: 'Fixture pool paused' },
            ],
          },
          origin
        );
      },
    };
    flush();
    return {
      ...h,
      state,
      select,
      started: started.promise,
      release: () => gate.resolve(undefined),
      begin: () =>
        state.search('begin', () =>
          runOptimisticBegin(h.reads, commands, {
            timeControl: 'fixture/5+0',
            requestId: commands.requestId(),
          })
        ),
      stop: () =>
        state.search('stop', () => runOptimisticStop(h.reads, commands)),
      dispose: () => {
        dispose();
        h.dispose();
      },
    };
  });
}

test.each(['refusal', 'disconnect'])(
  'a late %s for the previous game does not offer Retry in a different game',
  async (failure) => {
    const h = pendingFind(failure === 'disconnect');
    try {
      const pending = h.begin();
      await h.started;
      h.select('another-game');
      flush();
      h.release();
      await expect(pending).rejects.toThrow(
        failure === 'disconnect' ? 'Disconnected' : 'Fixture pool paused'
      );
      flush();
      expect(h.search()).toBeNull();
      expect(h.state.error()).toBeNull();
    } finally {
      h.dispose();
    }
  }
);

test('Stop while Find is pending cancels a late refusal without leaving a retry prompt', async () => {
  const h = pendingFind();
  try {
    const pending = h.begin();
    await h.started;
    const stop = h.stop();
    flush();
    expect(h.search()).toBeNull();
    h.release();
    await Promise.all([pending, stop]);
    flush();
    expect(h.search()).toBeNull();
    expect(h.state.error()).toBeNull();
  } finally {
    h.dispose();
  }
});

test('a second Find during a pending search shares the same request and Stop cancels it once', async () => {
  const started = Promise.withResolvers<undefined>();
  const gate = Promise.withResolvers<undefined>();
  const h = createRaceHarness({
    gates: [gate],
    onSend: () => started.resolve(undefined),
  });
  try {
    const first = h.begin('req-1', 'fixture/5+0');
    await started.promise;
    const second = h.begin('req-2', 'fixture/5+0');
    gate.resolve(undefined);
    await Promise.all([first, second]);
    expect(h.calls).toEqual(['findChessOpponent']);
    expect(h.search()?.standing).toBe('waiting');
    await runOptimisticStop(h.reads, h.commands);
    flush();
    expect(h.calls).toEqual(['findChessOpponent', 'stopFindingChessOpponent']);
    expect(h.search()?.standing).not.toBe('waiting');
  } finally {
    h.dispose();
  }
});
