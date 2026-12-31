import { expect, test } from 'bun:test';
import { ScheduleEffect } from '@platform/room-shared/builtin';
import { BOT_DIFFICULTIES } from '@platform/turn-game-shared/game-capabilities';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { PlayGameSessionBot } from '@product/game-session-shared/game-session-commands';
import {
  GAME_SESSION_BOT_DELAY_MS,
  gameSessionEffects,
  localGameSessionEffects,
} from '@product/game-session-shared/game-session-effects';
import { newGameSession } from '@product/game-session-shared/game-session-state';
import { rules } from './reference-game';

function scheduledBotAt(
  effects: ReturnType<typeof gameSessionEffects>
): number | undefined {
  const wake = effects.find(
    (effect) =>
      ScheduleEffect.is(effect) && PlayGameSessionBot.is(effect.payload.payload)
  );
  return wake && ScheduleEffect.is(wake) ? wake.payload.at : undefined;
}

function activeBotGame(mode: 'vs-bot' | 'vs-human') {
  const game = newGameSession({
    id: `bot-delay-${mode}`,
    creator: 'alice',
    position: 'race:1',
    mode,
  });
  game.status = 'active';
  game.turn = 'black';
  game.startedAt = 1000;
  game.turnStartedAt = 5000;
  game.black = { kind: 'bot', person: '' };
  return game;
}

const privateSetupRules = {
  ...rules,
  setup: {
    accept: (setup: string) => setup,
    random: () => 'setup',
    resolve: (_position: string, proposal: string) => proposal,
  },
};

test('bot scheduling defaults to GAME_SESSION_BOT_DELAY_MS when a game declares no custom delay', () => {
  const localGames = createTurnGames([
    {
      rules,
      capabilities: {
        'vs-human': {},
        'vs-bot': {
          bots: {
            difficulties: BOT_DIFFICULTIES,
            choose: () => 'advance',
          },
        },
      },
    },
  ]);
  const roomGames = createTurnGames([
    {
      rules: privateSetupRules,
      capabilities: {
        'vs-human': {},
        'vs-bot': {
          bots: {
            difficulties: BOT_DIFFICULTIES,
            choose: () => 'advance',
          },
        },
      },
    },
  ]);
  expect(
    scheduledBotAt(localGameSessionEffects(activeBotGame('vs-bot'), localGames))
  ).toBe(5000 + GAME_SESSION_BOT_DELAY_MS);
  expect(
    scheduledBotAt(gameSessionEffects(activeBotGame('vs-bot'), roomGames))
  ).toBe(5000 + GAME_SESSION_BOT_DELAY_MS);
});

test('bot scheduling honours a game’s declared vs-bot delayMs', () => {
  const localGames = createTurnGames([
    {
      rules,
      capabilities: {
        'vs-human': {},
        'vs-bot': {
          bots: {
            difficulties: BOT_DIFFICULTIES,
            delayMs: 2000,
            choose: () => 'advance',
          },
        },
      },
    },
  ]);
  const roomGames = createTurnGames([
    {
      rules: privateSetupRules,
      capabilities: {
        'vs-human': {},
        'vs-bot': {
          bots: {
            difficulties: BOT_DIFFICULTIES,
            delayMs: 2000,
            choose: () => 'advance',
          },
        },
      },
    },
  ]);
  expect(
    scheduledBotAt(localGameSessionEffects(activeBotGame('vs-bot'), localGames))
  ).toBe(7000);
  expect(
    scheduledBotAt(gameSessionEffects(activeBotGame('vs-bot'), roomGames))
  ).toBe(7000);
});
