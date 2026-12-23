import {
  type GameSession,
  gameSessionAwaitingSetup,
} from '@libs/game-session-shared-ts/game-session-state';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import {
  afterPaint,
  useOptionalFramePort,
  useTimers,
} from '@pkgs/clock-client-ts/solid';
import { standingWords } from '@pkgs/game-companion-shared-ts/companion-conversation';
import {
  type CompanionFacts,
  type CompanionResponse,
  CompanionSession,
} from '@pkgs/game-companion-shared-ts/companion-session';
import {
  useGamePresentation,
  useTurnGames,
} from '@pkgs/turn-game-client-ts/turn-games-context';
import type {
  CompanionMood,
  CompanionSuggestion,
  GameCompanion,
  MoveVerdict,
} from '@pkgs/turn-game-shared-ts/game-companion';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  untrack,
} from 'solid-js';
import { encouragement } from './companion-encouragement';
import type { FrameCompanion } from './game-frame-view-types';
import { sessionCompanionFacts } from './session-companion-facts';
import { useCompanionMemory } from './use-companion-memory';
import { readAfter, readInTurns } from './use-companion-reading';
import type { GameSessionFrameModel } from './use-game-session-screen';

const SETTLE_MS = 400;

type Hint = {
  readonly at: string;
  readonly suggestion: CompanionSuggestion;
  readonly step: number;
};

type Accompanied = { readonly game: GameSession; readonly side: GameSide };

type Guided = Accompanied & {
  readonly guide: GameCompanion;
  readonly facts: CompanionFacts;
};

function lastOwnPly({ game, side }: Accompanied): number {
  assert.positiveInteger(
    game.sides.length,
    'accompanied game must have at least one side'
  );
  const first = game.sides.indexOf(side) + 1;
  const played = game.moves.length;
  return played < first ? 0 : played - ((played - first) % game.sides.length);
}

function ownTurns(accompanied: Accompanied): number {
  assert.positiveInteger(
    accompanied.game.sides.length,
    'accompanied game must have at least one side'
  );
  return Math.ceil(lastOwnPly(accompanied) / accompanied.game.sides.length);
}

function lineKey(game: GameSession): string {
  return game.rewound
    ? `${game.id}:undo:${game.revision - game.moves.length}`
    : game.id;
}

function positionKey({ game }: Accompanied, ply = game.moves.length): string {
  return `${lineKey(game)}:${ply}`;
}

function myTurn({ game, side }: Accompanied): boolean {
  return game.turn === side;
}

function fullyShown(hint: Hint | null): boolean {
  return hint !== null && hint.step >= hint.suggestion.steps.length - 1;
}

const ARRIVING: FrameCompanion = {
  line: null,
  canHint: false,
  onHint: () => undefined,
};

function useLoadedCompanion(accompanied: Accessor<Accompanied | null>) {
  const presentation = useGamePresentation();
  const [companion, setCompanion] = createSignal<
    GameCompanion | 'failed' | null
  >(null);
  const taught = createMemo(
    () => {
      const found = accompanied();
      return found === null ? null : presentation(found.game.fen);
    },
    { equals: (a, b) => a?.id === b?.id }
  );
  createEffect(taught, (game) => {
    let left = false;
    setCompanion(null);
    game?.companion?.().then(
      (loaded) => {
        if (!left) setCompanion(loaded);
      },
      () => {
        if (!left) setCompanion('failed');
      }
    );
    return () => {
      left = true;
    };
  });
  return { taught, companion };
}

function samePosition(a: Guided | null, b: Guided | null): boolean {
  if (!a || !b) return a === b;
  return (
    positionKey(a) === positionKey(b) &&
    a.game.fen === b.game.fen &&
    a.side === b.side &&
    a.guide === b.guide
  );
}

function tookHint(found: Accompanied, hint: Hint | null): boolean {
  const before = lastOwnPly(found) - 1;
  return (
    hint?.at === positionKey(found, before) &&
    !fullyShown(hint) &&
    found.game.moves[before]?.uci === hint.suggestion.action
  );
}

function reviewMove(
  timers: ReturnType<typeof useTimers>,
  rules: ReturnType<typeof useTurnGames>,
  { game, side, guide, retained }: Guided & { readonly retained: number },
  done: (verdicts: MoveVerdict[]) => void
) {
  return readAfter(timers, SETTLE_MS, () => {
    const turns = rules.turnsForPosition(game.fen);
    const played = game.moves.map((move) => move.uci);
    const verdicts: MoveVerdict[] = [];
    return readInTurns(
      timers,
      guide.review({
        moves: turns?.moves(game.fen, '', played) ?? [],
        viewer: side,
        from: Math.max(retained, played.length - game.sides.length),
        quick: true,
      }),
      (verdict) => verdicts.push(verdict),
      (complete) => done(complete ? verdicts : [])
    );
  });
}

type Observation = CompanionResponse & {
  readonly at: string;
  readonly line: string;
};

type PastLines = Map<string, PastLines>;

function rememberLine(lines: PastLines, game: GameSession): void {
  let branch = lines;
  for (const { uci } of game.moves) {
    const next = branch.get(uci) ?? new Map<string, PastLines>();
    branch.set(uci, next);
    branch = next;
  }
}

function sharedPlies(lines: PastLines, game: GameSession): number {
  let branch = lines;
  for (const [ply, { uci }] of game.moves.entries()) {
    const next = branch.get(uci);
    if (!next) return ply;
    branch = next;
  }
  return game.moves.length;
}

function useCompanionSession(
  guided: Accessor<Guided | null>,
  hint: Accessor<Hint | null>,
  store: ConstructorParameters<typeof CompanionSession>[0]
): Accessor<Observation | null> {
  const timers = useTimers();
  const rules = useTurnGames();
  const [said, setSaid] = createSignal<Observation | null>(null);
  const session = new CompanionSession(store, encouragement);
  let previous: GameSession | undefined;
  const pastLines: PastLines = new Map();
  const say = (found: Guided, words: CompanionResponse | null): void => {
    setSaid(
      words && { ...words, at: positionKey(found), line: lineKey(found.game) }
    );
  };
  const meet = (found: Guided): void => {
    const { game } = found;
    const prior = previous;
    previous = game;
    if (prior && lineKey(prior) === lineKey(game)) return;
    if (prior?.id !== game.id) pastLines.clear();
    if (game.rewound)
      rememberLine(pastLines, prior?.id === game.id ? prior : game);
    const greeting =
      !game.rewound && lastOwnPly(found) === 0
        ? found.guide.greet(store.read().habits)
        : null;
    say(found, session.begin(game.id, greeting));
  };
  const judge = (found: Guided, verdicts: readonly MoveVerdict[]): void => {
    if (!samePosition(found, untrack(guided))) return;
    const heard = session.onMove({
      ply: found.game.moves.length,
      viewerToMove: myTurn(found),
      side: found.side,
      turn: ownTurns(found),
      verdicts,
      dangers: myTurn(found) ? found.guide.watch(found.game.fen) : [],
      foundHint: tookHint(found, untrack(hint)),
    });
    if (heard === 'nothing new') return;
    say(found, heard === 'nothing to say' ? null : heard);
  };
  createEffect(guided, (found) => {
    if (found === null) return undefined;
    meet(found);
    const retained = sharedPlies(pastLines, found.game);
    if (found.game.moves.length === retained) return undefined;
    return reviewMove(timers, rules, { ...found, retained }, (verdicts) =>
      judge(found, verdicts)
    );
  });
  return said;
}

type Line = FrameCompanion['line'];

const HINT_MOODS: readonly CompanionMood[] = ['thinking', 'curious', 'pleased'];

const EXACT_ONLY_TOPICS: ReadonlySet<string> = new Set([
  'threat',
  'slip loose piece',
  'slip free piece',
  'wins piece',
  'forks',
  'pins',
  'skewers',
  'passed pawn',
  'outpost',
  'open file',
  'gift piece',
]);

function needsExactMatch(topic: string): boolean {
  return topic.startsWith('opening ') || EXACT_ONLY_TOPICS.has(topic);
}

function hintLine(hint: Hint, facts: CompanionFacts): Line {
  const message = hint.suggestion.steps[hint.step] ?? '';
  const key = `${hint.at}:hint:${hint.step}`;
  const revealed = fullyShown(hint);
  return {
    message,
    prompt: {
      scope: 'bot',
      key,
      message,
      exactOnly: hint.step > 0,
      query: { concept: 'hint', revealed, ...facts },
    },
    contextKey: key,
    mood: revealed ? 'pleased' : (HINT_MOODS[hint.step] ?? 'curious'),
  };
}

function saidLine(found: Guided, said: Observation): Line {
  const { message, mood, topic, verdict } = said;
  const at = positionKey(found);
  const contextKey = `${said.at}:${topic}`;
  return {
    message,
    mood,
    contextKey,
    prompt: {
      scope: 'bot',
      key: `${at}:${contextKey}`,
      message,
      exactOnly: needsExactMatch(topic),
      query:
        said.at !== at
          ? { concept: 'observing' }
          : (said.speech ?? { concept: 'gameStarted', ...found.facts }),
      focus: said.cells ? { cells: said.cells } : undefined,
    },
    move: verdict,
  };
}

function outlookLine({ game, side, guide }: Guided): Line {
  const outlook = guide.outlook(game.fen, side);
  return {
    ...standingWords(outlook, game.id, ownTurns({ game, side })),
    contextKey: `${lineKey(game)}:${outlook.topic}`,
    prompt: {
      scope: 'bot',
      key: `${positionKey({ game, side })}:${outlook.topic}`,
      query: { concept: 'observing' },
    },
    hushed: true,
  };
}

type AccompaniedModel = Pick<GameSessionFrameModel, 'current' | 'mySide'>;

function accompaniedGame(model: AccompaniedModel): Accompanied | null {
  const game = model.current();
  const side = model.mySide();
  if (game === null || side === null) return null;
  return game.mode === 'vs-bot' &&
    game.status === 'active' &&
    !gameSessionAwaitingSetup(game)
    ? { game, side }
    : null;
}

function useHinting(guided: Accessor<Guided | null>) {
  const frame = useOptionalFramePort();
  const timers = useTimers();
  const [asked, setAsked] = createSignal<Hint | null>(null);
  const [sought, setSought] = createSignal<Guided | null>(null);
  const hint = createMemo(() => {
    const found = guided();
    const given = asked();
    return found !== null && given?.at === positionKey(found) ? given : null;
  });
  let stop = (): void => undefined;
  onCleanup(() => stop());
  const search = (found: Guided): void => {
    setSought(null);
    if (!samePosition(found, untrack(guided))) return;
    const suggestion = found.guide.suggest(found.game.fen);
    if (suggestion !== null)
      setAsked({ at: positionKey(found), suggestion, step: 0 });
  };
  const seeking = (found: Guided): boolean => samePosition(found, sought());
  const ask = (): void => {
    const found = guided();
    const given = hint();
    if (found === null || fullyShown(given)) return;
    if (given !== null) {
      setAsked({ ...given, step: given.step + 1 });
      return;
    }
    if (seeking(found)) return;
    stop();
    setSought(found);
    stop = afterPaint(frame, timers, () => search(found));
  };
  return { asked, hint, ask, seeking };
}

export function useLiveCompanion(model: AccompaniedModel) {
  const accompanied = createMemo(() => accompaniedGame(model));
  const { taught, companion } = useLoadedCompanion(accompanied);
  const memory = useCompanionMemory();
  const guided = createMemo(
    (): Guided | null => {
      const found = accompanied();
      const guide = companion();
      const game = taught();
      if (!found || !game || !guide || guide === 'failed' || !memory.ready())
        return null;
      return {
        ...found,
        guide,
        facts: sessionCompanionFacts(found.game, found.side, game.id),
      };
    },
    { equals: samePosition }
  );
  const { asked, hint, ask, seeking } = useHinting(guided);
  const said = useCompanionSession(guided, asked, memory);
  const spoken = (found: Guided): Line => {
    const words = said();
    return words?.line === lineKey(found.game)
      ? saidLine(found, words)
      : outlookLine(found);
  };
  const line = (found: Guided): Line => {
    const given = hint();
    if (given !== null) return hintLine(given, found.facts);
    const current = spoken(found);
    return current !== null && seeking(found)
      ? { ...current, mood: 'thinking' }
      : current;
  };
  const companionState = createMemo((): FrameCompanion | null => {
    const found = guided();
    if (found !== null)
      return {
        line: line(found),
        canHint: myTurn(found) && !fullyShown(hint()),
        onHint: ask,
      };
    return taught()?.companion && companion() !== 'failed' ? ARRIVING : null;
  });
  return {
    companion: companionState,
    pointed: (): string | null => {
      const given = hint();
      return given !== null && fullyShown(given)
        ? given.suggestion.action
        : null;
    },
  };
}
