import { present } from '@platform/assert-shared/present';
import { asKeyword } from '@platform/keyword-shared/keyword';
import type { Message } from '@platform/message-shared/message';
import type { HandleResult, RoomState } from '@platform/room-shared/types';
import type {
  GameBots,
  GameRules,
  TurnGames,
} from '@platform/turn-game-shared/game-rules';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import type { TurnGameDefinition } from '@product/game-session-shared/game-definition';
import type {
  GameCommandContext,
  GameDefinition,
} from '@product/spaces-shared/game';
import { mergeGameRouterEntries } from '@product/spaces-shared/game';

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

export function reread(state: RoomState): RoomState {
  const stored = JSON.stringify(state);
  const read: unknown = JSON.parse(stored);
  const next: RoomState = {};
  for (const [key, value] of Object.entries(read ?? {}))
    next[asKeyword(key)] = value;
  return next;
}
