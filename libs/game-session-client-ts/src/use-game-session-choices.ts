import type {
  GameSessionChoice,
  GameSessionInput,
} from '@libs/game-session-shared-ts/game-session-choice';
import type {
  GameSession,
  PlayMode,
} from '@libs/game-session-shared-ts/game-session-state';
import {
  gameSessionPersonSide,
  gameSessionStartable,
  gameSessionTerminal,
} from '@libs/game-session-shared-ts/game-session-state';
import {
  afterPaint,
  useOptionalFramePort,
  useOptionalTimers,
} from '@pkgs/clock-client-ts/solid';
import type { BotDifficulty } from '@pkgs/turn-game-shared-ts/game-rules';
import { type Accessor, createSignal, onCleanup } from 'solid-js';
import type { useGameSessionPrivateSetup } from './use-game-session-private-setup';

export type FriendSettings = {
  local: boolean;
  minutes: number;
  increment: number;
};

type ChoiceOptions = {
  myId: Accessor<string>;
  gameId: Accessor<string>;
  current: Accessor<GameSession | null>;
  latest: Accessor<GameSession | null>;
  send: (choice: GameSessionChoice) => Promise<string | null>;
  privateSetup: Pick<
    ReturnType<typeof useGameSessionPrivateSetup>,
    'has' | 'draft' | 'complete'
  > & {
    preview?: () => { draft: () => string; complete: () => boolean } | null;
    adopt?: (gameId: string, draft: string) => void;
  };
};

type Send = (
  input: GameSessionInput,
  game: GameSession | null
) => Promise<string | null>;

function readiness(setup: ChoiceOptions['privateSetup']) {
  if (!setup.has()) return { operation: 'ready' } as const;
  return setup.complete()
    ? ({ operation: 'ready', setup: setup.draft() } as const)
    : null;
}

function useConfiguring(latest: ChoiceOptions['latest']) {
  let left = false;
  onCleanup(() => {
    left = true;
  });
  return (id: string | null | undefined) => {
    const game = latest();
    return !left && game?.id === id && game?.status === 'configuring'
      ? game
      : null;
  };
}

async function applySetup(
  game: GameSession,
  inputs: readonly GameSessionInput[],
  send: Send,
  configuring: ReturnType<typeof useConfiguring>
) {
  for (const input of inputs) {
    const current = configuring(game.id);
    if (!current) return;
    await send(input, current);
  }
}

function botLevels(
  game: GameSession,
  level: BotDifficulty | undefined
): GameSessionInput[] {
  const inputs: GameSessionInput[] = [];
  if (level !== undefined) {
    for (const side of game.sides) {
      if (game[side].kind === 'bot' && game.difficulty[side] !== level)
        inputs.push({ operation: 'difficulty', side, difficulty: level });
    }
  }
  return inputs;
}

function useBotTable(
  options: ChoiceOptions,
  create: (mode: PlayMode) => Promise<string | null>
) {
  const configuring = useConfiguring(options.latest);
  const setUp = async (): Promise<GameSession | null> => {
    const shown = options.current();
    if (shown !== null && !gameSessionTerminal(shown))
      return shown.mode === 'vs-bot' ? shown : null;
    const id = await create('vs-bot');
    const opened = options.latest();
    return id !== null && opened?.id === id ? opened : null;
  };
  return { configuring, setUp };
}

function botStartInputs(
  options: ChoiceOptions,
  game: GameSession,
  level: BotDifficulty | undefined,
  draft: string | undefined
) {
  const inputs = botLevels(game, level);
  const side = gameSessionPersonSide(game, options.myId());
  if (side !== null && (!game.ready.includes(side) || inputs.length > 0)) {
    const ready =
      draft === undefined
        ? readiness(options.privateSetup)
        : { operation: 'ready' as const, setup: draft };
    if (ready === null) return null;
    inputs.push(ready);
  }
  inputs.push({ operation: 'start' });
  return inputs;
}

type RunAfterPaint = (run: () => Promise<void>) => Promise<void>;

function usePaintGate(): RunAfterPaint {
  const frame = useOptionalFramePort();
  const timers = useOptionalTimers();
  const waiting = new Set<() => void>();
  let disposed = false;
  onCleanup(() => {
    disposed = true;
    for (const cancel of waiting) cancel();
    waiting.clear();
  });
  return (run) => {
    if (!frame?.synchronizedWithPaint || timers === undefined) return run();
    return new Promise<void>((resolve, reject) => {
      const stop = afterPaint(frame, timers, () => {
        waiting.delete(cancel);
        if (disposed) {
          resolve();
          return;
        }
        run().then(resolve, reject);
      });
      const cancel = () => {
        stop();
        resolve();
      };
      waiting.add(cancel);
    });
  };
}

function useBotStart(
  options: ChoiceOptions,
  send: Send,
  create: (mode: PlayMode) => Promise<string | null>,
  afterNextPaint: RunAfterPaint
) {
  const { configuring, setUp } = useBotTable(options, create);
  const entryPreview = () => {
    const shown = options.current();
    return !shown || gameSessionTerminal(shown)
      ? options.privateSetup.preview?.()
      : null;
  };
  const run = async (
    level?: BotDifficulty,
    changes: readonly GameSessionInput[] = []
  ): Promise<void> => {
    const preview = entryPreview();
    if (preview && !preview.complete()) return;
    const draft = preview?.draft();
    const opened = await setUp();
    if (opened && changes.length)
      await applySetup(opened, changes, send, configuring);
    const game = configuring(opened?.id);
    if (!game) return;
    const inputs = botStartInputs(options, game, level, draft);
    if (inputs) await applySetup(game, inputs, send, configuring);
  };
  let left = false;
  onCleanup(() => {
    left = true;
  });
  const [startingFromEntry, setStartingFromEntry] = createSignal(false);
  let starting: Promise<void> | null = null;
  const startBots = (
    level?: BotDifficulty,
    changes?: readonly GameSessionInput[]
  ): Promise<void> => {
    if (starting !== null) return starting;
    const shown = options.current();
    setStartingFromEntry(shown === null || gameSessionTerminal(shown));
    starting = afterNextPaint(() => run(level, changes)).finally(() => {
      starting = null;
      if (!left) setStartingFromEntry(false);
    });
    return starting;
  };
  return { startBots, startingFromEntry };
}

function withFriendClock(game: GameSession | null, settings?: FriendSettings) {
  if (!settings) return game;
  return game?.minutes === settings.minutes &&
    game.increment === settings.increment
    ? game
    : null;
}

async function startOnOneDevice(
  game: GameSession,
  host: string,
  send: Send,
  latest: () => GameSession | null
) {
  const own = gameSessionPersonSide(game, host);
  if (game.creator !== host || own === null) return;
  const others = game.sides.filter((side) => side !== own);
  if (!others.every((side) => game[side].kind === 'open')) return;
  for (const side of others) {
    const current = latest();
    if (!current || current[side].kind !== 'open') return;
    await send({ operation: 'local', side }, current);
    if (latest()?.[side].kind !== 'local') return;
  }
  const seated = () => {
    const current = latest();
    return current &&
      others.every((side) => current[side].kind === 'local') &&
      gameSessionPersonSide(current, host) === own
      ? current
      : null;
  };
  const filled = seated();
  if (!filled) return;
  await send({ operation: 'ready' }, filled);
  const ready = seated();
  if (ready?.ready.includes(own)) await send({ operation: 'start' }, ready);
}

type ChallengePorts = {
  readonly options: ChoiceOptions;
  readonly send: Send;
  readonly create: (mode: PlayMode) => Promise<string | null>;
  readonly rememberTable: (id: string) => void;
  readonly afterNextPaint: RunAfterPaint;
};

async function applyFriendSettings(args: {
  readonly id: string | null;
  readonly settings: FriendSettings | undefined;
  readonly changes: readonly GameSessionInput[];
  readonly send: Send;
  readonly configuring: ReturnType<typeof useConfiguring>;
}): Promise<GameSession | null> {
  const opened = args.configuring(args.id);
  if (!opened) return null;
  const inputs: GameSessionInput[] = [
    ...(args.settings && args.settings.minutes > 0
      ? [
          {
            operation: 'clock' as const,
            minutes: args.settings.minutes,
            increment: args.settings.increment,
          },
        ]
      : []),
    ...args.changes,
  ];
  if (inputs.length > 0)
    await applySetup(opened, inputs, args.send, args.configuring);
  return withFriendClock(args.configuring(args.id), args.settings);
}

function useFriendChallenge(ports: ChallengePorts) {
  const { options, send, create, rememberTable, afterNextPaint } = ports;
  const configuring = useConfiguring(options.latest);
  const run = async (
    person?: string,
    settings?: FriendSettings,
    changes: readonly GameSessionInput[] = []
  ): Promise<void> => {
    const id = await create('vs-human');
    const game = await applyFriendSettings({
      id,
      settings,
      changes,
      send,
      configuring,
    });
    if (!game) return;
    if (person === undefined && !settings?.local) {
      rememberTable(game.id);
      return;
    }
    const side = game.sides.find((each) => game[each].kind === 'open');
    if (side === undefined) return;
    const configured = () => withFriendClock(configuring(id), settings);
    if (person !== undefined)
      await send({ operation: 'invite', side, person }, game);
    else await startOnOneDevice(game, options.myId(), send, configured);
  };
  let challenging: Promise<void> | null = null;
  return (
    person?: string,
    settings?: FriendSettings,
    changes?: readonly GameSessionInput[]
  ): Promise<void> => {
    challenging ??= afterNextPaint(() =>
      run(person, settings, changes)
    ).finally(() => {
      challenging = null;
    });
    return challenging;
  };
}

function useOpenTable(
  options: ChoiceOptions,
  sendFor: Send,
  create: (mode: PlayMode) => Promise<string | null>,
  afterNextPaint: RunAfterPaint
) {
  const [openTableId, setOpenTableId] = createSignal<string | null>(null);
  const configuring = useConfiguring(options.latest);
  const challenge = useFriendChallenge({
    options,
    send: sendFor,
    create,
    rememberTable: setOpenTableId,
    afterNextPaint,
  });
  const startTable = async (id: string) => {
    const game = configuring(id);
    if (!game || options.current()?.id !== game.id) return;
    const side = gameSessionPersonSide(game, options.myId());
    if (side === null && !gameSessionStartable(game)) return;
    const inputs: GameSessionInput[] = [];
    if (side !== null && !game.ready.includes(side)) {
      const input = readiness(options.privateSetup);
      if (!input) return;
      inputs.push(input);
    }
    inputs.push({ operation: 'start' });
    await applySetup(game, inputs, sendFor, configuring);
  };
  return {
    challenge,
    openTable: () => challenge(),
    startTable: () => {
      const id = openTableId();
      return id !== null && id === options.current()?.id
        ? () => afterNextPaint(() => startTable(id))
        : undefined;
    },
  };
}

function deferredScreenTransition(
  operation: GameSessionInput['operation']
): boolean {
  return (
    operation === 'create' ||
    operation === 'ready' ||
    operation === 'start' ||
    operation === 'rematch'
  );
}

export function useGameSessionChoices(options: ChoiceOptions) {
  const afterNextPaint = usePaintGate();
  const sendFor: Send = (input, game) =>
    options.send({
      ...input,
      ...(input.operation === 'create' ? { game: options.gameId() } : {}),
      gameId: game?.id ?? null,
      revision: game?.revision ?? 0,
    });
  const send = (input: GameSessionInput) => sendFor(input, options.current());
  let creating = false;
  const create = async (mode: PlayMode, difficulty?: BotDifficulty) => {
    const current = options.current();
    if (creating || (current !== null && !gameSessionTerminal(current)))
      return null;
    creating = true;
    try {
      const draft =
        mode === 'vs-bot'
          ? options.privateSetup.preview?.()?.draft()
          : undefined;
      const id = await send({
        operation: 'create',
        mode,
        ...(difficulty === undefined ? {} : { difficulty }),
      });
      if (id !== null && draft !== undefined)
        options.privateSetup.adopt?.(id, draft);
      return id;
    } finally {
      creating = false;
    }
  };
  const choose = async (input: GameSessionInput): Promise<void> => {
    const submit = async (): Promise<void> => {
      if (input.operation === 'create')
        await create(input.mode, input.difficulty);
      else await send(input);
    };
    if (deferredScreenTransition(input.operation)) await afterNextPaint(submit);
    else await submit();
  };
  const resignCurrent = async (gameId: string): Promise<boolean> => {
    const game = options.latest();
    if (game?.id !== gameId || game.status !== 'active') return false;
    await sendFor({ operation: 'resign' }, game);
    return true;
  };
  const ready = async (): Promise<void> => {
    const input = readiness(options.privateSetup);
    if (input !== null) await choose(input);
  };
  return {
    choose,
    ...useOpenTable(options, sendFor, create, afterNextPaint),
    resignCurrent,
    ready,
    ...useBotStart(options, sendFor, create, afterNextPaint),
  };
}
