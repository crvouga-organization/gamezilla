import { expect, test } from 'bun:test';
import { readGameSessionScreen } from '@product/game-session-harness/game-session-screen';
import { attemptGameSession } from '@product/game-session-harness/game-session-ui';
import {
  establishLightCyclesGame,
  startLightCyclesGame,
} from '@product/light-cycles-harness/light-cycles-lineup';
import { openHarness } from './open-light-cycles-harness';

test('two devices carry the agreed course and overtime into the live match', async () => {
  await using room = await openHarness();
  await room.apply(establishLightCyclesGame, {
    count: 2,
    riders: { Comet: 'alice', Ember: 'bob' },
  });
  for (const choice of ['circuit', 'gates', 'overtime'])
    await room.apply(attemptGameSession, 'alice', {
      operation: 'rules',
      choice,
    });
  await room.apply(startLightCyclesGame);
  for (const person of ['alice', 'bob']) {
    const screen = await room.read(readGameSessionScreen, person);
    expect(screen?.current?.status).toBe('active');
    expect(screen?.position).toStartWith('light-cycles:L2BO;');
  }
}, 120_000);
test('two devices carry Grand Tour and custom settings into the live match', async () => {
  await using room = await openHarness();
  await room.apply(establishLightCyclesGame, {
    count: 2,
    riders: { Comet: 'alice', Ember: 'bob' },
  });
  for (const choice of ['tour', 'torus', 'finite', 'hyper', 'compact'])
    await room.apply(attemptGameSession, 'alice', {
      operation: 'rules',
      choice,
    });
  await room.apply(startLightCyclesGame);
  for (const person of ['alice', 'bob']) {
    const screen = await room.read(readGameSessionScreen, person);
    expect(screen?.current?.status).toBe('active');
    expect(screen?.position).toStartWith('light-cycles:L3AtWShT24;28;20;');
  }
}, 120_000);
