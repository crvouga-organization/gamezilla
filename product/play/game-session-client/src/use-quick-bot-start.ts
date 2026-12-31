import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import {
  type GameSession,
  gameSessionTerminal,
  type PlayMode,
} from '@product/game-session-shared/game-session-state';
import {
  useQuickStart,
  useTellStillPlaying,
} from '@product/quick-play-client/quick-start-context';
import { useGamePresentation } from '@product/turn-game-client/turn-games-context';
import {
  type Accessor,
  createMemo,
  createSignal,
  onCleanup,
  untrack,
} from 'solid-js';
import type { BotSettingsMemory } from './use-bot-settings-memory';
import type { GameSessionScreenModel } from './use-game-session-screen';

const GIVE_UP_MS = 8_000;

type Next = 'nothing' | 'wait' | 'start' | 'show';

type QuickStartModel = Pick<
  GameSessionScreenModel,
  | 'canCreate'
  | 'chooseSetup'
  | 'connected'
  | 'current'
  | 'entry'
  | 'members'
  | 'myId'
  | 'otherGame'
  | 'quickStart'
  | 'startBots'
  | 'visible'
> & {
  readonly privateSetup: Pick<
    GameSessionScreenModel['privateSetup'],
    'choosing' | 'random'
  >;
};

function openTable(game: GameSession): boolean {
  return game.status === 'configuring' && game.mode === 'vs-bot';
}

function useNextStep(args: {
  readonly model: QuickStartModel;
  readonly memory: BotSettingsMemory;
  readonly idle: Accessor<boolean>;
}): Accessor<Next> {
  const { model, memory } = args;
  const hasSeat = () => model.members().includes(model.myId());
  return createMemo((): Next => {
    if (args.idle()) return 'nothing';
    const game = model.visible().current;
    if (game !== null && !gameSessionTerminal(game) && !openTable(game))
      return 'show';
    if (!memory.ready() || !model.canCreate() || !hasSeat()) return 'wait';
    return model.quickStart() || model.connected() ? 'start' : 'wait';
  });
}

function usePlacesPieces(model: QuickStartModel): () => void {
  const [placing, setPlacing] = createSignal(false);
  createSteadyEffect(
    () => placing() && model.privateSetup.choosing(),
    (choosing) => {
      if (!choosing) return;
      setPlacing(false);
      untrack(model.privateSetup.random);
      void untrack(() => model.chooseSetup()).catch(() => undefined);
    }
  );
  return () => setPlacing(true);
}

function useShowRunning(model: QuickStartModel): () => void {
  const presentation = useGamePresentation();
  const tellStillPlaying = useTellStillPlaying();
  return () => {
    const running = model.current();
    if (running !== null && model.otherGame())
      tellStillPlaying(presentation(running.fen).name());
  };
}

function startBots(
  model: QuickStartModel,
  memory: BotSettingsMemory,
  easy: boolean
): Promise<boolean> {
  const last = easy ? undefined : memory.last();
  const easiest = model.entry().levels.includes('easy') ? 'easy' : undefined;
  return model
    .startBots(last === undefined ? easiest : undefined, last)
    .then(() => true)
    .catch(() => false);
}

export function useQuickBotStart(
  model: QuickStartModel,
  mode: PlayMode,
  memory: BotSettingsMemory
): { readonly opening: Accessor<boolean> } {
  const quick = useQuickStart();
  const timers = useTimers();
  const placePieces = usePlacesPieces(model);
  const showRunning = useShowRunning(model);
  const [starting, setStarting] = createSignal(false);
  let left = false;
  onCleanup(() => {
    left = true;
    if (mode === 'vs-bot' && quick.easy?.()) quick.settle();
  });
  const wanted = () => mode === 'vs-bot' && quick.wants('computer');
  const next = useNextStep({
    model,
    memory,
    idle: () => !wanted() || starting(),
  });
  const start = async (): Promise<void> => {
    setStarting(true);
    const started = await startBots(model, memory, quick.easy?.() === true);
    if (left) return;
    if (started && !model.quickStart()) placePieces();
    setStarting(false);
    quick.settle();
  };
  createSteadyEffect(next, (step) => {
    if (step === 'show') {
      untrack(showRunning);
      quick.settle();
    }
    if (step === 'start') void untrack(start);
    if (step !== 'wait') return;
    const giveUp = timers.setTimeout(quick.settle, GIVE_UP_MS);
    return () => timers.clearTimeout(giveUp);
  });
  return { opening: () => wanted() || starting() };
}
