import type { TurnGameDefinition } from '@libs/game-session-shared-ts/game-definition';
import type {
  GameCommandContext,
  GameDefinition,
} from '@libs/spaces-shared-ts/game';
import { mergeGameRouterEntries } from '@libs/spaces-shared-ts/game';
import { present } from '@pkgs/assert-root-shared-ts/present';
import type { Message } from '@pkgs/message-shared-ts/message';
import type { HandleResult, RoomState } from '@pkgs/room-root-shared-ts/types';
import type {
  GameBots,
  GameRules,
  TurnGames,
} from '@pkgs/turn-game-shared-ts/game-rules';
import { createTurnGames } from '@pkgs/turn-game-shared-ts/game-rules';

type Decide = (
  state: RoomState,
  context: GameCommandContext,
  command: Message
) => HandleResult;

export type TableFault = {
  readonly rules?: (rules: GameRules) => GameRules;
  readonly audience?: (event: Message) => readonly string[] | null;
  readonly decide?: (decide: Decide) => Decide;
  readonly botChooses?: NonNullable<GameBots['choose']>;
};

export type TableRoom = {
  readonly rules: GameRules;
  readonly games: TurnGames;
  readonly initial: () => RoomState;
  readonly decide: Decide;
  readonly reduce: (state: RoomState, event: Message) => RoomState;
  readonly audience: (event: Message) => readonly string[] | null;
};

function sessionModule(
  shared: TurnGameDefinition,
  games: TurnGames
): GameDefinition {
  return present(
    shared.sharedModules.find(({ id }) => id === 'game-session'),
    'every registered game brings the shared game session module'
  ).bind(games);
}

export function openRoom(
  shared: TurnGameDefinition,
  fault: TableFault
): TableRoom {
  const rules: GameRules = {
    ...(fault.rules?.(shared.turnGame.rules) ?? shared.turnGame.rules),
  };
  const games = createTurnGames([{ ...shared.registration, rules }]);
  const module = sessionModule(shared, games);
  const commands = mergeGameRouterEntries(module.commandRouters);
  const events = mergeGameRouterEntries(module.eventRouters);
  const routed: Decide = (state, context, command) =>
    present(
      commands.find(({ router }) => router.has(command)),
      `the game session handles ${command.type}`
    ).router.dispatch(state, context, command, () => {
      throw new Error(`${command.type} has no handler`);
    });
  return {
    rules,
    games,
    initial: () => module.initialState?.() ?? {},
    decide: fault.decide?.(routed) ?? routed,
    reduce: (state, event) =>
      events
        .find(({ router }) => router.has(event))
        ?.router.dispatch(state, undefined, event, (unchanged) => unchanged) ??
      state,
    audience: (event) => (fault.audience ?? module.audience)?.(event) ?? null,
  };
}
