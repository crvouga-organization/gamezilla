import type { GameSessionInput } from '@libs/game-session-shared-ts/game-session-choice';
import { configuredGameSession } from '@libs/game-session-shared-ts/game-session-options';
import {
  gameSessionPersonSide,
  newGameSession,
  type PlayMode,
} from '@libs/game-session-shared-ts/game-session-state';
import { useTurnGames } from '@pkgs/turn-game-client-ts/turn-games-context';
import { createMemo, createSignal } from 'solid-js';
import type { GameSessionScreenModel } from './use-game-session-screen';

// A side swap changes which seat subsequent strength edits refer to.
function updateDraft(
  previous: readonly GameSessionInput[],
  input: GameSessionInput
) {
  if (input.operation === 'clock' || input.operation === 'untimed') {
    const rest = previous.filter(
      (change) => change.operation !== 'clock' && change.operation !== 'untimed'
    );
    return input.operation === 'untimed' ? rest : [...rest, input];
  }
  if (input.operation === 'difficulty') {
    const swap = previous.findLastIndex(
      (change) => change.operation === 'swap'
    );
    return [
      ...previous.filter(
        (change, index) =>
          index < swap ||
          change.operation !== 'difficulty' ||
          change.side !== input.side
      ),
      input,
    ];
  }
  return [...previous, input];
}

/** Project edits into the same seats and settings as a live table. Only Start publishes them. */
export function useBotDraft(model: GameSessionScreenModel, mode: PlayMode) {
  const rules = useTurnGames();
  const [changes, setChanges] = createSignal<readonly GameSessionInput[]>([]);
  const editing = () =>
    mode === 'vs-bot' && model.canCreate() && !model.current();
  const current = createMemo(() => {
    if (!editing()) return model.current();
    const creator = model.myId();
    const initial = newGameSession({
      id: 'preview',
      creator,
      mode,
      position: model.initialPosition(),
      sides: model.sides(),
    });
    return changes().reduce(
      (game, input) =>
        configuredGameSession(
          game,
          {
            ...input,
            gameId: game.id,
            revision: game.revision,
          },
          creator,
          rules
        ).game,
      initial
    );
  });
  return {
    model: {
      ...model,
      current,
      mySide: createMemo(() => {
        const game = current();
        return game ? gameSessionPersonSide(game, model.myId()) : null;
      }),
      canConfigure: () => editing() || model.canConfigure(),
      canBot: () => editing() || model.canBot(),
    },
    choose: async (input: GameSessionInput) => {
      if (!editing()) return model.choose(input);
      setChanges((previous) => updateDraft(previous, input));
    },
    start: async (level?: Parameters<typeof model.startBots>[0]) => {
      await model.startBots(level, editing() ? changes() : undefined);
      if (model.current()) setChanges([]);
    },
  };
}
