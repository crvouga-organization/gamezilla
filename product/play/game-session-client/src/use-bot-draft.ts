import type { GameSessionInput } from '@product/game-session-shared/game-session-choice';
import { configuredGameSession } from '@product/game-session-shared/game-session-options';
import {
  type GameSession,
  gameSessionPersonSide,
  gameSessionTerminal,
  newGameSession,
  type PlayMode,
} from '@product/game-session-shared/game-session-state';
import { useTurnGames } from '@product/turn-game-client/turn-games-context';
import { createMemo, createSignal } from 'solid-js';
import type { BotSettingsMemory } from './use-bot-settings-memory';
import type { FriendSettings } from './use-game-session-choices';
import type { GameSessionScreenModel } from './use-game-session-screen';

type Changes = readonly GameSessionInput[];

function movesPeople({ operation }: GameSessionInput): boolean {
  return operation === 'swap' || operation === 'take';
}

function takeInDraft(
  previous: Changes,
  input: GameSessionInput,
  preview: (changes: Changes) => GameSession
): Changes {
  const result = (changes: Changes) =>
    JSON.stringify({ ...preview(changes), revision: 0 });
  const every = [...previous, input];
  const last = previous.findLastIndex(movesPeople);
  if (last < 0) return every;
  const wanted = result(every);
  return (
    [previous.toSpliced(last, 1), previous.with(last, input)].find(
      (changes) => result(changes) === wanted
    ) ?? every
  );
}

export function updateDraft(
  previous: Changes,
  input: GameSessionInput,
  preview: (changes: Changes) => GameSession
): Changes {
  if (input.operation === 'clock' || input.operation === 'untimed') {
    const rest = previous.filter(
      (change) => change.operation !== 'clock' && change.operation !== 'untimed'
    );
    return input.operation === 'untimed' ? rest : [...rest, input];
  }
  if (input.operation === 'difficulty' || input.operation === 'open') {
    const moved = previous.findLastIndex(movesPeople);
    const rest = previous.filter(
      (change, index) =>
        index < moved ||
        (change.operation !== 'difficulty' && change.operation !== 'open') ||
        change.side !== input.side
    );
    return input.operation === 'open' && moved < 0 ? rest : [...rest, input];
  }
  return input.operation === 'take'
    ? takeInDraft(previous, input, preview)
    : [...previous, input];
}

function previewDraftSession(
  model: GameSessionScreenModel,
  mode: PlayMode,
  changes: Changes,
  rules: ReturnType<typeof useTurnGames>
): GameSession {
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

function useDraftDefaults(
  model: GameSessionScreenModel,
  mode: PlayMode,
  memory: BotSettingsMemory
) {
  return createMemo((): Changes => {
    if (mode !== 'vs-bot') return [];
    const saved = memory.last();
    if (saved !== undefined) return saved;
    if (!model.entry().levels.includes('easy')) return [];
    return model
      .sides()
      .filter((side) => side !== 'white')
      .map((side) => ({
        operation: 'difficulty',
        side,
        difficulty: 'easy',
      }));
  });
}

export function useBotDraft(
  model: GameSessionScreenModel,
  mode: PlayMode,
  memory: BotSettingsMemory
) {
  const rules = useTurnGames();
  const defaults = useDraftDefaults(model, mode, memory);
  const [changes, setChanges] = createSignal<Changes>(defaults);
  const editing = () => model.canCreate() && !model.current();
  const preview = (drafted: Changes) =>
    previewDraftSession(model, mode, drafted, rules);
  const current = createMemo(() =>
    editing() ? preview(changes()) : model.current()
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
        setChanges(defaults());
        return;
      }
      if (!editing()) return model.choose(input);
      setChanges((previous) => updateDraft(previous, input, preview));
    },
    start: async (level?: Parameters<typeof model.startBots>[0]) => {
      const chosen = editing() ? changes() : undefined;
      await model.startBots(level, chosen);
      if (chosen !== undefined && mode === 'vs-bot') memory.remember(chosen);
      if (model.current()) setChanges(defaults());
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
