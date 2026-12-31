import { expect, test } from 'bun:test';
import type { Message } from '@platform/message-shared/message';
import { assertRoomModuleName } from '@platform/room-shared/types';
import type { GameRules } from '@platform/turn-game-shared/game-rules';
import { defineGame } from '@product/game-session-shared/game-definition';
import { ChangeGameSession } from '@product/game-session-shared/game-session-commands';
import { GameSessionsAttr } from '@product/game-session-shared/game-session-state';
import {
  GAME_HOME_SCREEN,
  GamesRoomAttr,
  SelectGame,
} from '@product/spaces-shared/games';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import { createSpaceModule } from '@product/spaces-shared/space-module';
import { bots, rules } from './reference-game';

const laps: GameRules = {
  ...rules,
  id: 'counting-laps',
  recognizes: (position) => position === 'laps:0',
  initial: () => 'laps:0',
};

const moduleOf = (...games: readonly GameRules[]) =>
  createSpaceModule(
    assertRoomModuleName('held-space'),
    games.map((each) =>
      defineGame({
        rules: each,
        capabilities: { 'vs-bot': { bots } },
        turnAutomation: { choose: () => null, perform: async () => undefined },
      })
    ),
    { now: () => 0, random: () => 0, authority: true }
  );

const bothGames = moduleOf(rules, laps);

function spaceWhereNothingIsChosen() {
  let state = {
    ...bothGames.initial(),
    ...SpaceMembersRoomAttr.hostMemberId('alice'),
    ...SpaceMembersRoomAttr.seats({ alice: { joinedAt: '2026-12-30' } }),
  };
  let asked = 0;
  const ask = (payload: Message): boolean => {
    asked += 1;
    const command = { id: `ask-${asked}`, ts: 0, payload };
    const result = bothGames.decide(state, command, 'alice');
    if (result.ok) state = result.events.reduce(bothGames.reduce, state);
    return result.ok;
  };
  const change = (input: Record<string, unknown>): boolean => {
    const game = GameSessionsAttr.from(state).current;
    const { id = null, revision = 0 } = game ?? {};
    return ask(ChangeGameSession({ gameId: id, revision, ...input }));
  };
  const startAgainstBot = (game: string): boolean =>
    change({ operation: 'create', game, mode: 'vs-bot' }) &&
    change({ operation: 'ready' }) &&
    change({ operation: 'start' });
  return {
    choose: (game: string | null) => ask(SelectGame({ game })),
    change,
    startAgainstBot,
    state: () => state,
    shown: () => [
      GamesRoomAttr.selected.from(state),
      GamesRoomAttr.screen.from(state),
    ],
  };
}

test('a game started before its space chose one can still be chosen, and nothing else', () => {
  const space = spaceWhereNothingIsChosen();
  expect(space.startAgainstBot(rules.id)).toBe(true);
  expect(space.shown()).toEqual([null, GAME_HOME_SCREEN]);

  expect(space.choose(laps.id)).toBe(false);
  expect(space.choose(rules.id)).toBe(true);
  expect(space.shown()).toEqual([rules.id, 'vs-bot']);

  expect(space.choose(laps.id)).toBe(false);
  expect(space.choose(null)).toBe(false);
  expect(space.shown()).toEqual([rules.id, 'vs-bot']);
});

test('a space is held by the game under way, only until it is over', () => {
  const space = spaceWhereNothingIsChosen();
  space.change({ operation: 'create', game: laps.id, mode: 'vs-bot' });
  expect(bothGames.heldGame(space.state())).toBeNull();
  space.change({ operation: 'ready' });
  space.change({ operation: 'start' });
  expect(bothGames.heldGame(space.state())).toEqual({
    game: laps.id,
    screen: 'vs-bot',
  });
  expect(space.change({ operation: 'resign' })).toBe(true);
  expect(bothGames.heldGame(space.state())).toBeNull();
  expect(space.choose(rules.id)).toBe(true);
});

test('an app that does not know the game under way still says the space is held', () => {
  const space = spaceWhereNothingIsChosen();
  expect(space.startAgainstBot(laps.id)).toBe(true);
  expect(moduleOf(rules).heldGame(space.state())).toEqual({
    game: null,
    screen: 'vs-bot',
  });
});
