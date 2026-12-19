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
  gameSessionTerminal,
} from '@libs/game-session-shared-ts/game-session-state';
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

function useBotStart(
  options: ChoiceOptions,
  send: Send,
  create: (mode: PlayMode) => Promise<string | null>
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
    starting = run(level, changes).finally(() => {
      starting = null;
      if (!left) setStartingFromEntry(false);
    });
    return starting;
  };
  return { startBots, startingFromEntry };
}

function useFriendChallenge(
  options: ChoiceOptions,
  send: Send,
  create: (mode: PlayMode) => Promise<string | null>
) {
  const configuring = useConfiguring(options.latest);
  const run = async (
    person?: string,
    settings?: FriendSettings
  ): Promise<void> => {
    const shown = options.current();
    if (shown !== null && !gameSessionTerminal(shown)) return;
    const id = await create('vs-human');
    let game = configuring(id);
    if (!game) return;
    if (settings && settings.minutes > 0) {
      await send(
        {
          operation: 'clock',
          minutes: settings.minutes,
          increment: settings.increment,
        },
        game
      );
      game = configuring(id);
      if (!game) return;
    }
    const side = game.sides.find((each) => game[each].kind === 'open');
    if (side === undefined) return;
    if (person !== undefined)
      await send({ operation: 'invite', side, person }, game);
    else if (settings?.local)
      await applySetup(
        game,
        [
          { operation: 'local', side },
          { operation: 'ready' },
          { operation: 'start' },
        ],
        send,
        configuring
      );
  };
  let challenging: Promise<void> | null = null;
  return (person?: string, settings?: FriendSettings): Promise<void> => {
    challenging ??= run(person, settings).finally(() => {
      challenging = null;
    });
    return challenging;
  };
}

function useOpenTable(
  options: ChoiceOptions,
  sendFor: Send,
  create: (mode: PlayMode) => Promise<string | null>
) {
  const [openTableId, setOpenTableId] = createSignal<string | null>(null);
  const configuring = useConfiguring(options.latest);
  const openTable = async () => {
    const id = await create('vs-human');
    if (id && configuring(id)) setOpenTableId(id);
  };
  const startTable = async () => {
    const game = configuring(openTableId());
    if (!game || options.current()?.id !== game.id) return;
    const side = gameSessionPersonSide(game, options.myId());
    if (!side) return;
    const inputs: GameSessionInput[] = [];
    if (!game.ready.includes(side)) {
      const input = readiness(options.privateSetup);
      if (!input) return;
      inputs.push(input);
    }
    inputs.push({ operation: 'start' });
    await applySetup(game, inputs, sendFor, configuring);
  };
  return {
    openTable,
    startTable: () =>
      openTableId() === options.current()?.id ? startTable : undefined,
  };
}

export function useGameSessionChoices(options: ChoiceOptions) {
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
    if (input.operation === 'create')
      await create(input.mode, input.difficulty);
    else await send(input);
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
    ...useOpenTable(options, sendFor, create),
    resignCurrent,
    ready,
    ...useBotStart(options, sendFor, create),
    challenge: useFriendChallenge(options, sendFor, create),
  };
}
