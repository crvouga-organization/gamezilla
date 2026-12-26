import { expect, mock, spyOn, test } from 'bun:test';
import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import { createSignal, flush } from 'solid-js';
import { replayHost } from './replay-host';
import { fixtureRules, mountReview, turns } from './review-fixture';

test('refreshing the registry with the same rules keeps one pending replay', async () => {
  const [registry, refresh] = createSignal(turns);
  const host = replayHost(turns);
  const warn = spyOn(console, 'warn');
  try {
    const mounted = mountReview('abc', {
      ...turns,
      turnsForPosition: (fen) => registry().turnsForPosition(fen),
    });
    try {
      refresh({ ...turns });
      flush();
      await host.drain();
      expect(host.sent).toHaveLength(1);
      expect(mounted.review.recordedMoves()).toEqual([]);
      expect(warn.mock.calls.flat().join(' ')).not.toContain(
        'STRICT_READ_UNTRACKED'
      );
    } finally {
      mounted.dispose();
    }
  } finally {
    warn.mockRestore();
    host.uninstall();
  }
});

function remoteReview(publicLog: boolean) {
  const replay = mock(fixtureRules.replay);
  const moves = mock(fixtureRules.moves);
  const tracked: GameRules = { ...fixtureRules, replay, moves };
  const rules = createTurnGames([{ rules: tracked, capabilities: {} }]);
  const worker: GameRules = {
    ...fixtureRules,
    moves: (_fen, _history, actions) =>
      publicLog
        ? actions.map((action, index) => ({
            action,
            label: action,
            before: fixtureRules.replay(actions, index),
            after: fixtureRules.replay(actions, index + 1),
          }))
        : [],
  };
  const host = replayHost(
    createTurnGames([{ rules: worker, capabilities: {} }])
  );
  const actions = 'abcdef'.repeat(40);
  const mounted = mountReview(actions, rules);
  const seek = (ply: number) => {
    mounted.review.seek(ply);
    flush();
  };
  return { ...mounted, host, moves, replay, seek, actions };
}

test('a long scrub selects the exact verified checkpoint without replaying on the UI', async () => {
  const { review, host, moves, replay, seek, actions, dispose } =
    remoteReview(true);
  try {
    expect(review.fen()).toBe('fixture:' + actions);
    expect(review.recordedMoves()).toBeUndefined();
    for (let i = 0; i < 500; i++) seek(i % 240);
    expect(review.displayedPly()).toBe(19);
    expect(review.live()).toBe(false);
    expect(host.sent).toHaveLength(1);
    await host.drain();
    expect(review.fen()).toBe('fixture:' + actions.slice(0, 19));
    expect(review.playedMoves()).toHaveLength(19);
    for (let i = 0; i < 500; i++) seek((i * 73) % 240);
    const final = (499 * 73) % 240;
    expect(review.fen()).toBe('fixture:' + actions.slice(0, final));
    expect(review.boardPly()).toBe(final);
    expect(review.lastAction()).toBe(actions[final - 1] ?? null);
    expect(host.sent).toHaveLength(1);
    expect(host.closed()).toBe(1);
    expect(moves).not.toHaveBeenCalled();
    expect(replay).not.toHaveBeenCalled();
    seek(-1);
    expect(review.error()).toBe('no such move');
    expect(review.displayedPly()).toBe(final);
    seek(0);
    expect(review.fen()).toBe('fixture:0');
  } finally {
    dispose();
    host.uninstall();
  }
});

test('without public checkpoints only the running and final seek execute, and navigation cancels work', async () => {
  const { review, host, moves, replay, seek, actions, update, dispose } =
    remoteReview(false);
  try {
    await host.drain();
    seek(100);
    await host.deliver();
    for (let i = 0; i < 500; i++) seek(i % 240);
    expect(review.displayedPly()).toBe(19);
    expect(review.fen()).toBe('fixture:' + actions);
    expect(host.sent).toHaveLength(2);
    await host.deliver();
    expect(review.fen()).toBe('fixture:' + actions);
    await host.drain();
    expect(host.sent).toHaveLength(3);
    expect(review.fen()).toBe('fixture:' + actions.slice(0, 19));
    expect(review.lastAction()).toBe(actions[18] ?? null);
    expect(review.playedMoves()).toEqual([]);
    seek(41);
    await host.deliver();
    review.returnLive();
    flush();
    await host.drain();
    expect(review.fen()).toBe('fixture:' + actions);
    seek(62);
    await host.deliver();
    update('abcd');
    expect(review.fen()).toBe('fixture:abcd');
    await host.drain();
    expect(review.fen()).toBe('fixture:abcd');
    seek(3);
    await host.deliver();
    dispose();
    await host.drain();
    expect(host.closed()).toBe(host.sent.length);
    expect(moves).not.toHaveBeenCalled();
    expect(replay).not.toHaveBeenCalled();
  } finally {
    host.uninstall();
  }
});

test('losing the actor mid-seek reconstructs the final choice locally', async () => {
  const { review, host, replay, seek, actions, dispose } = remoteReview(false);
  try {
    await host.drain();
    seek(12);
    seek(203);
    host.fail();
    await host.drain();
    expect(review.fen()).toBe('fixture:' + actions.slice(0, 203));
    expect(replay).toHaveBeenCalled();
    seek(6);
    expect(review.fen()).toBe('fixture:abcdef');
    expect(host.sent).toHaveLength(2);
  } finally {
    dispose();
    host.uninstall();
  }
});

test('a later live move never displaces a reviewed position while its new log loads', async () => {
  const { review, host, seek, actions, update, dispose } = remoteReview(true);
  try {
    await host.drain();
    seek(10);
    const position = review.fen();
    const log = review.playedMoves();
    update(actions + 'g');
    expect(review.displayedPly()).toBe(10);
    expect(review.fen()).toBe(position);
    expect(review.playedMoves()).toEqual(log);
    expect(review.currentMoves()).toBeUndefined();
    await host.drain();
    expect(review.fen()).toBe(position);
    expect(review.currentMoves()).toHaveLength(241);
  } finally {
    dispose();
    host.uninstall();
  }
});
