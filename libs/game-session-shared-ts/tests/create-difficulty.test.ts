import { expect, test } from 'bun:test';
import { defineGame } from '@libs/game-session-shared-ts/game-definition';
import { ChangeGameSession } from '@libs/game-session-shared-ts/game-session-commands';
import { GameSessionsAttr } from '@libs/game-session-shared-ts/game-session-state';
import { GamesRoomAttr } from '@libs/spaces-shared-ts/games';
import { SpaceMembersRoomAttr } from '@libs/spaces-shared-ts/space-members-messages';
import { createSpaceModule } from '@libs/spaces-shared-ts/space-module';
import { assertRoomModuleName } from '@pkgs/room-root-shared-ts/types';
import { bots, rules } from './reference-game';

function createRaceState(payload: ReturnType<typeof ChangeGameSession>) {
  const definition = defineGame({
    rules,
    capabilities: { 'vs-bot': { bots }, 'vs-human': {} },
    turnAutomation: {
      choose: () => null,
      perform: () => Promise.resolve(undefined),
    },
  });
  const module = createSpaceModule(
    assertRoomModuleName('create-difficulty-room'),
    [definition],
    { now: () => 0, random: () => 0, authority: true }
  );
  let state = {
    ...module.initial(),
    ...GamesRoomAttr.selected(rules.id),
    ...SpaceMembersRoomAttr.seats({ alice: { joinedAt: '2026-10-15' } }),
  };
  const result = module.decide(
    state,
    { id: 'create-1', ts: 0, payload },
    'alice'
  );
  expect(result.ok).toBe(true);
  if (result.ok) {
    for (const event of result.events) {
      state = module.reduce(state, event);
    }
  }
  return GameSessionsAttr.from(state).current;
}

test('create preserves requested bot difficulty and defaults to medium when omitted', () => {
  const hard = createRaceState(
    ChangeGameSession({
      gameId: null,
      revision: 0,
      operation: 'create',
      mode: 'vs-bot',
      difficulty: 'hard',
    })
  );
  expect(hard?.difficulty.black).toBe('hard');

  const easy = createRaceState(
    ChangeGameSession({
      gameId: null,
      revision: 0,
      operation: 'create',
      mode: 'vs-bot',
      difficulty: 'easy',
    })
  );
  expect(easy?.difficulty.black).toBe('easy');

  const fallback = createRaceState(
    ChangeGameSession({
      gameId: null,
      revision: 0,
      operation: 'create',
      mode: 'vs-bot',
    })
  );
  expect(fallback?.difficulty.black).toBe('medium');
});
