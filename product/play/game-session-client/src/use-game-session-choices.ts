import {
  afterPaint,
  useOptionalFramePort,
  useOptionalTimers,
} from '@platform/clock-client/solid';
import type {
  BotDifficulty,
  GameSide,
} from '@platform/turn-game-shared/game-rules';
import type {
  GameSessionChoice,
  GameSessionInput,
} from '@product/game-session-shared/game-session-choice';
import type {
  GameSession,
  PlayMode,
} from '@product/game-session-shared/game-session-state';
import {
  gameSessionPersonSide,
  gameSessionStartable,
  gameSessionTerminal,
} from '@product/game-session-shared/game-session-state';
import { type Accessor, createSignal, onCleanup } from 'solid-js';
import type { useGameSessionPrivateSetup } from './use-game-session-private-setup';

export type FriendSettings = {
  inviteSide?: GameSide;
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
  >;
};

type Send = (
  input: GameSessionInput,
  game: GameSession | null
) => Promise<string | null>;

function readiness() {
  return { operation: 'ready' } as const;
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
  steps: {
    readonly send: Send;
    readonly configuring: ReturnType<typeof useConfiguring>;
    readonly pause?: () => Promise<void>;
  }
) {
  let first = true;
  for (const input of inputs) {
    if (!first) await steps.pause?.();
    first = false;
    const current = steps.configuring(game.id);
    if (!current) return;
    await steps.send(input, current);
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
  level: BotDifficulty | undefined
) {
  const inputs = botLevels(game, level);
  const side = gameSessionPersonSide(game, options.myId());
  if (side !== null && (!game.ready.includes(side) || inputs.length > 0))
    inputs.push(readiness());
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
  const pause = () => afterNextPaint(() => Promise.resolve());
  const run = async (
    level?: BotDifficulty,
    changes: readonly GameSessionInput[] = []
  ): Promise<void> => {
    const opened = await setUp();
    if (opened && changes.length) {
      await pause();
      await applySetup(opened, changes, { send, configuring, pause });
    }
    const game = configuring(opened?.id);
    if (!game) return;
    const inputs = botStartInputs(options, game, level);
    await pause();
    await applySetup(game, inputs, { send, configuring, pause });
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
  const others = game.sides.filter(
    (side) => side !== own && game[side].kind !== 'bot'
  );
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
    await applySetup(opened, inputs, {
      send: args.send,
      configuring: args.configuring,
    });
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
    if (!settings?.local) {
      rememberTable(game.id);
      if (person === undefined) return;
    }
    const side =
      settings?.inviteSide ??
      game.sides.find((each) => game[each].kind === 'open');
    if (side === undefined || game[side].kind !== 'open') return;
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
    if (side !== null && !game.ready.includes(side)) inputs.push(readiness());
    inputs.push({ operation: 'start' });
    await applySetup(game, inputs, { send: sendFor, configuring });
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
    operation === 'setup' ||
    operation === 'start' ||
    operation === 'rematch'
  );
}

function createSessionAction(
  options: ChoiceOptions,
  send: (input: GameSessionInput) => Promise<string | null>
) {
  let creating = false;
  return async (mode: PlayMode, difficulty?: BotDifficulty) => {
    const current = options.current();
    if (creating || (current !== null && !gameSessionTerminal(current)))
      return null;
    creating = true;
    try {
      return await send({
        operation: 'create',
        mode,
        ...(difficulty === undefined ? {} : { difficulty }),
      });
    } finally {
      creating = false;
    }
  };
}

function currentInvitation(
  options: ChoiceOptions,
  shown: GameSession | null,
  side: GameSide
) {
  const latest = options.latest();
  return (
    latest?.status === 'configuring' &&
    latest.id === shown?.id &&
    latest.revision === shown.revision &&
    latest[side].kind === 'invitation' &&
    latest[side].person === options.myId()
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
  const send = (input: GameSessionInput) => {
    const shown = options.current();
    if (
      (input.operation === 'accept' || input.operation === 'decline') &&
      !currentInvitation(options, shown, input.side)
    )
      return Promise.resolve(null);
    return sendFor(input, shown);
  };
  const create = createSessionAction(options, send);
  const choose = async (input: GameSessionInput): Promise<void> => {
    const submit = async (): Promise<void> => {
      if (input.operation === 'create')
        await create(input.mode, input.difficulty);
      else await send(input);
    };
    if (deferredScreenTransition(input.operation)) await afterNextPaint(submit);
    else await submit();
  };
  const activeAction =
    (operation: 'resign' | 'cancel') =>
    async (gameId: string): Promise<boolean> => {
      const game = options.latest();
      if (game?.id !== gameId || game.status !== 'active') return false;
      await sendFor({ operation }, game);
      return true;
    };
  const ready = async (): Promise<void> => {
    await choose(readiness());
  };
  const chooseSetup = async (): Promise<void> => {
    if (!options.privateSetup.has() || !options.privateSetup.complete()) return;
    await choose({ operation: 'setup', setup: options.privateSetup.draft() });
  };
  return {
    choose,
    ...useOpenTable(options, sendFor, create, afterNextPaint),
    resignCurrent: activeAction('resign'),
    cancelCurrent: activeAction('cancel'),
    ready,
    chooseSetup,
    ...useBotStart(options, sendFor, create, afterNextPaint),
  };
}
