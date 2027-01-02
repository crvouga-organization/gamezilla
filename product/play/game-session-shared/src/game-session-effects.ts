import {
  CancelScheduleEffect,
  ScheduleEffect,
} from '@platform/room-shared/builtin';
import type { RoomEffect } from '@platform/room-shared/types';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import {
  EndGameSessionOnTime,
  EndLocalGameSessionOnTime,
  PlayGameSessionBot,
} from './game-session-commands';
import { soloGameSession } from './game-session-local';
import type { GameSession } from './game-session-state';
import {
  gameSessionAwaitingSetup,
  gameSessionBotPlays,
  gameSessionCommitting,
} from './game-session-state';

const BOT_SCHEDULE = 'chess-custom:bot';
const CLOCK_SCHEDULE = 'chess-custom:clock';
export const GAME_SESSION_BOT_DELAY_MS = 1000;

export function gameSessionEffects(
  game: GameSession | null,
  rules: TurnGames
): readonly RoomEffect[] {
  return schedules(game, rules, false);
}

export function localGameSessionEffects(
  game: GameSession | null,
  rules: TurnGames
): readonly RoomEffect[] {
  return schedules(game, rules, true);
}

function botToDecide(game: GameSession): GameSession['turn'] | null {
  if (gameSessionAwaitingSetup(game)) return null;
  if (game.awaiting.length > 0)
    return (
      game.awaiting.find((side) => gameSessionBotPlays(game, side)) ?? null
    );
  return gameSessionBotPlays(game, game.turn) ? game.turn : null;
}

function wakeOf(game: GameSession) {
  return {
    gameId: game.id,
    ply: game.moves.length,
    side: game.turn,
    ...(game.rewound ? { revision: game.revision } : {}),
  };
}

function clockEffects(
  game: GameSession,
  startedAt: number,
  local: boolean,
  solo: boolean
): RoomEffect[] {
  const clockRuns =
    game.minutes > 0 &&
    solo === local &&
    !gameSessionCommitting(game) &&
    !gameSessionAwaitingSetup(game);
  if (!clockRuns) return [];
  const wake = wakeOf(game);
  const at = startedAt + game.remaining[game.turn];
  return [
    ScheduleEffect({
      id: CLOCK_SCHEDULE,
      at,
      payload: local
        ? EndLocalGameSessionOnTime({ ...wake, at })
        : EndGameSessionOnTime(wake),
    }),
  ];
}

function turnSeed(game: GameSession, side: GameSession['turn']): number {
  let hash = 2166136261;
  const key = `${game.id}:${game.moves.length}:${side}:${game.fen}`;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function botDelayMs(
  game: GameSession,
  side: GameSession['turn'],
  gameId: string,
  rules: TurnGames
): number {
  const bots = rules.capability(gameId, 'vs-bot')?.bots;
  if (bots?.thinkTimeMs !== undefined) {
    return Math.max(
      0,
      Math.round(
        bots.thinkTimeMs(game.fen, game.difficulty[side], turnSeed(game, side))
      )
    );
  }
  return bots?.delayMs ?? GAME_SESSION_BOT_DELAY_MS;
}

const CANCEL_ALL_SCHEDULES: readonly RoomEffect[] = [
  CancelScheduleEffect({ id: BOT_SCHEDULE }),
  CancelScheduleEffect({ id: CLOCK_SCHEDULE }),
];

function schedules(
  game: GameSession | null,
  rules: TurnGames,
  local: boolean
): readonly RoomEffect[] {
  if (game?.status !== 'active' || game.turnStartedAt === null)
    return CANCEL_ALL_SCHEDULES;
  const turns = rules.turnsForPosition(game.fen);
  if (turns === undefined) return CANCEL_ALL_SCHEDULES;
  const solo = soloGameSession(game, rules);
  const clock = clockEffects(game, game.turnStartedAt, local, solo);
  const bot = botToDecide(game);
  return [
    ...(clock.length > 0
      ? clock
      : [CancelScheduleEffect({ id: CLOCK_SCHEDULE })]),
    (local || !solo) && bot !== null
      ? ScheduleEffect({
          id: BOT_SCHEDULE,
          at: game.turnStartedAt + botDelayMs(game, bot, turns.id, rules),
          payload: PlayGameSessionBot({ ...wakeOf(game), side: bot }),
        })
      : CancelScheduleEffect({ id: BOT_SCHEDULE }),
  ];
}
