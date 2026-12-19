import { expect, test } from 'bun:test';
import { openGameSessions } from '@libs/game-session-harness-ts/game-navigation';
import { readGameSessionSeconds } from '@libs/game-session-harness-ts/game-session-clocks';
import { returnToGameSessions } from '@libs/game-session-harness-ts/game-session-lineup';
import { makeGameSessionMove } from '@libs/game-session-harness-ts/game-session-moves';
import { gameSessionView } from '@libs/game-session-harness-ts/game-session-probe';
import { restartApp, restoreNetwork } from '@libs/harness-ts/actions';
import { actorUi } from '@libs/harness-ts/actor-ui';
import { signInWithGoogle } from '@libs/harness-ts/auth-actions';
import { cutConnection } from '@libs/harness-ts/platform';
import { startSpace } from '@libs/spaces-harness-ts/space-actions';
import { readSpaceLink } from '@libs/spaces-harness-ts/spaces-ui-reads';
import { openConformanceHarness } from './conformance-world';
import { present } from './present-value';

test('one-device Chess rejoins on local Black’s turn with the clock still running after an offline restart', async () => {
  await using s = await openConformanceHarness();
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  const link = present(await s.read(readSpaceLink, 'alice'), 'space link');
  await s.apply(openGameSessions, 'alice', 'chess');
  const ui = await s.read(actorUi, 'alice');
  await ui.get('friend-device-local').tap();
  await ui.get('friend-time-3+2').tap();
  await ui.get('game-session-create').tap();
  await ui.get('game-session-board').expect.visible();

  const view = () => s.read(gameSessionView, 'alice');
  const play = async (move: string) => {
    // Only play through the board, since disabled input falls back to a command.
    const ready = await view();
    expect(ready.gates['move']).toBe(true);
    await s.apply(makeGameSessionMove, 'alice', 'chess', move);
    const played = await view();
    expect(played.settled).toBe(ready.settled + 1);
    expect(played.error).toBe('');
    return present(played.current, 'game after ' + move);
  };
  await s.advanceTime(5_000);
  const before = await play('e2e4');
  expect(before).toMatchObject({
    status: 'active',
    white: { kind: 'person', person: before.creator },
    black: { kind: 'local', person: '' },
    turn: 'black',
    minutes: 3,
    increment: 2,
  });

  await cutConnection({ s }, 'alice');
  expect((await view()).connected).toBe(false);
  await s.advanceTime(7_000);
  await s.apply(restartApp, 'alice');
  await s.apply(restoreNetwork);
  await s.apply(returnToGameSessions, 'chess', 'alice', link);
  const resumed = await s.until((world) => gameSessionView(world, 'alice'), {
    pred: (probe) => probe.connected && probe.gates['move'] === true,
  });
  expect(resumed.myId).toBe(before.creator);
  expect(resumed.mySide).toBe('white');
  expect(resumed.current).toEqual(before);
  expect(resumed.history).toEqual([]);
  expect(await s.read(readGameSessionSeconds, 'alice', 'white')).toBe(177);
  expect(await s.read(readGameSessionSeconds, 'alice', 'black')).toBe(173);

  const reply = await play('c7c5');
  expect(reply.id).toBe(before.id);
  expect(reply.turn).toBe('white');
  expect(await s.read(readGameSessionSeconds, 'alice', 'black')).toBe(175);
  await s.advanceTime(6_000);
  const next = await play('g1f3');
  expect(next.id).toBe(before.id);
  expect(next.turn).toBe('black');
  expect(next.moves.map((move) => move.uci)).toEqual(['e2e4', 'c7c5', 'g1f3']);
  expect(await s.read(readGameSessionSeconds, 'alice', 'white')).toBe(173);
  expect(await s.read(readGameSessionSeconds, 'alice', 'black')).toBe(175);
}, 120_000);
