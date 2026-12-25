import type { RoomState } from '@platform/room-shared/types';
import type { GameSessionInput } from '@product/game-session-shared/game-session-choice';
import { ChangeGameSession } from '@product/game-session-shared/game-session-commands';
import type { GameSession } from '@product/game-session-shared/game-session-state';
import {
  GameSessionsAttr,
  gameSessionTerminal,
} from '@product/game-session-shared/game-session-state';
import { SPACE_GAME } from '@product/space-realtime-scenarios-harness/space-game';
import { roomState } from './space-look';
import { HOST } from './space-people';
import type { SpaceWorld } from './space-world';

export type StartedGame = {
  readonly id: string;
  readonly players: readonly {
    readonly person: string;
    readonly departures: number;
  }[];
};

export function gameIn(state: RoomState): GameSession | null {
  return GameSessionsAttr.from(state).current;
}

export function isPlaying(world: SpaceWorld): boolean {
  const game = gameIn(roomState(world));
  return game !== null && !gameSessionTerminal(game);
}

function preparations(
  guest: string
): readonly (readonly [string, GameSessionInput])[] {
  return [
    [HOST, { operation: 'create', mode: 'vs-human', game: SPACE_GAME }],
    [guest, { operation: 'claim', side: 'black' }],
    [guest, { operation: 'ready' }],
    [HOST, { operation: 'ready' }],
    [HOST, { operation: 'start' }],
  ];
}

export async function playTogether(
  world: SpaceWorld,
  guest: string
): Promise<void> {
  const { phones, record, games } = world;
  for (const [person, input] of preparations(guest)) {
    const game = gameIn(roomState(world));
    const answer = await phones.send(
      person,
      ChangeGameSession({
        ...input,
        gameId: game?.id ?? null,
        revision: game?.revision ?? 0,
      })
    );
    if (answer !== 'committed') return;
  }
  const game = gameIn(roomState(world));
  const players = [HOST, guest];
  if (game?.status !== 'active' || !players.every(record.isMember)) return;
  games.push({
    id: game.id,
    players: players.map((person) => ({
      person,
      departures: record.departuresOf(person),
    })),
  });
}
