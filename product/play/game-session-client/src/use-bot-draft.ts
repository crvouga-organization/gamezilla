import type { GameSessionInput } from '@product/game-session-shared/game-session-choice';
import { configuredGameSession } from '@product/game-session-shared/game-session-options';
import {
  gameSessionPersonSide,
  gameSessionTerminal,
  newGameSession,
  type PlayMode,
} from '@product/game-session-shared/game-session-state';
import { useTurnGames } from '@product/turn-game-client/turn-games-context';
import { createMemo, createSignal } from 'solid-js';
import type { FriendSettings } from './use-game-session-choices';
import type { GameSessionScreenModel } from './use-game-session-screen';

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
  if (input.operation === 'difficulty' || input.operation === 'open') {
    const swap = previous.findLastIndex(
      (change) => change.operation === 'swap'
    );
    const rest = previous.filter(
      (change, index) =>
        index < swap ||
        (change.operation !== 'difficulty' && change.operation !== 'open') ||
        change.side !== input.side
    );
    return input.operation === 'open' && swap < 0 ? rest : [...rest, input];
  }
  return [...previous, input];
}

function previewDraftSession(
  model: GameSessionScreenModel,
  mode: PlayMode,
  changes: readonly GameSessionInput[],
  rules: ReturnType<typeof useTurnGames>
) {
  const creator = model.myId();
  const initial = newGameSession({
    id: 'preview',
    creator,
    mode,
    position: model.initialPosition(),
    sides: model.sides(),
  });
  return changes.reduce(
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
}

function dismissFinishedBotGame(
  model: GameSessionScreenModel,
  mode: PlayMode,
  input: GameSessionInput
): boolean {
  if (
    mode !== 'vs-bot' ||
    input.operation !== 'create' ||
    input.mode !== 'vs-bot'
  )
    return false;
  const shown = model.current();
  if (shown === null || !gameSessionTerminal(shown)) return false;
  model.dismiss(shown.id);
  return true;
}

export function useBotDraft(
  model: GameSessionScreenModel,
  mode: PlayMode,
  remember: (settings: readonly GameSessionInput[]) => void = () => undefined
) {
  const rules = useTurnGames();
  const [changes, setChanges] = createSignal<readonly GameSessionInput[]>([]);
  const editing = () => model.canCreate() && !model.current();
  const current = createMemo(() =>
    editing()
      ? previewDraftSession(model, mode, changes(), rules)
      : model.current()
  );
  return {
    model: {
      ...model,
      current,
      mySide: createMemo(() => {
        if (!editing()) return model.mySide();
        const game = current();
        return game ? gameSessionPersonSide(game, model.myId()) : null;
      }),
      canConfigure: () => editing() || model.canConfigure(),
      canInvite: () =>
        editing() ? model.canInviteAtNewTable() : model.canInvite(),
      canBot: () => editing() || model.canBot(),
    },
    choose: async (input: GameSessionInput) => {
      if (dismissFinishedBotGame(model, mode, input)) {
        setChanges([]);
        return;
      }
      if (!editing()) return model.choose(input);
      setChanges((previous) => updateDraft(previous, input));
    },
    start: async (level?: Parameters<typeof model.startBots>[0]) => {
      const chosen = editing() ? changes() : undefined;
      if (chosen !== undefined && mode === 'vs-bot') remember(chosen);
      await model.startBots(level, chosen);
      if (model.current()) setChanges([]);
    },
    challenge: async (person?: string, settings?: FriendSettings) => {
      if (!editing()) return;
      const ready = person === undefined && settings && !settings.local;
      await model.challenge(
        person,
        settings,
        ready ? [...changes(), { operation: 'ready' }] : changes()
      );
      if (model.current()) setChanges([]);
    },
  };
}
