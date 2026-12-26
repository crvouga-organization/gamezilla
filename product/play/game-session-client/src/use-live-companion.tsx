import { t } from '@lingui/core/macro';
import { assert } from '@platform/assert-shared/singleton';
import {
  afterPaint,
  useOptionalFramePort,
  useTimers,
} from '@platform/clock-client/solid';
import type {
  CompanionMood,
  CompanionSuggestion,
  GameCompanion,
  HintSearch,
  MoveVerdict,
} from '@platform/turn-game-shared/game-companion';
import type {
  GameSide,
  RecordedMove,
} from '@platform/turn-game-shared/game-rules';
import type { HintStep } from '@platform/turn-game-shared/hint-area';
import { standingWords } from '@product/game-companion-shared/companion-conversation';
import {
  type CompanionFacts,
  type CompanionResponse,
  CompanionSession,
} from '@product/game-companion-shared/companion-session';
import {
  type GameSession,
  gameSessionAwaitingSetup,
} from '@product/game-session-shared/game-session-state';
import { useGamePresentation } from '@product/turn-game-client/turn-games-context';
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
import type { GameSessionScreenModel } from './use-game-session-screen';

const SETTLE_MS = 400;
const THINK_EVERY_MS = 1;
const NO_CELLS: readonly string[] = [];

type Hint = {
  readonly at: string;
  readonly suggestion: CompanionSuggestion | null;
  readonly step: number;
};

type Accompanied = { readonly game: GameSession; readonly side: GameSide };

type Guided = Accompanied & {
  readonly guide: GameCompanion;
  readonly hand: Accessor<string | null>;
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
  if (hint === null) return false;
  const steps = hint.suggestion?.steps.length ?? 0;
  return hint.step >= steps - 1;
}

function shownStep(hint: Hint | null): HintStep | null {
  return hint?.suggestion?.steps[hint.step] ?? null;
}

const ARRIVING: FrameCompanion = {
  line: null,
  canHint: false,
  onHint: () => undefined,
};

function useLoadedCompanion(accompanied: Accessor<Accompanied | null>) {
  const presentation = useGamePresentation();
  const frame = useOptionalFramePort();
  const timers = useTimers();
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
    let cancel: (() => void) | undefined;
    setCompanion(null);
    game?.companion?.().then(
      (loaded) => {
        if (left) return;
        setCompanion(loaded);
        const prepare = loaded.tasks?.prepare;
        if (prepare && !left) cancel = afterPaint(frame, timers, prepare);
      },
      () => {
        if (!left) setCompanion('failed');
      }
    );
    return () => {
      left = true;
      cancel?.();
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
    found.game.moves[before]?.uci === hint.suggestion?.action
  );
}

type ReviewTurn = Guided & { readonly moves: readonly RecordedMove[] };

function reviewMove(
  timers: ReturnType<typeof useTimers>,
  { game, side, guide, moves }: ReviewTurn,
  retained: number,
  done: (verdicts: MoveVerdict[]) => void
) {
  return readAfter(timers, SETTLE_MS, () => {
    const verdicts: MoveVerdict[] = [];
    const request = {
      moves,
      viewer: side,
      from: Math.max(retained, game.moves.length - game.sides.length),
      quick: true,
    };
    const emit = (verdict: MoveVerdict) => verdicts.push(verdict);
    const finish = (complete: boolean) => done(complete ? verdicts : []);
    return (
      guide.tasks?.review(request, emit, finish) ??
      readInTurns(timers, guide.review(request), emit, finish)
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
  guided: Accessor<ReviewTurn | null>,
  hint: Accessor<Hint | null>,
  store: ConstructorParameters<typeof CompanionSession>[0]
): Accessor<Observation | null> {
  const timers = useTimers();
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
    return reviewMove(timers, found, retained, (verdicts) =>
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
  const message =
    shownStep(hint)?.message ??
    t`I can't find a clear best move. Check what they threaten, then play the move you trust.`;
  const key = `${hint.at}:hint:${hint.step}`;
  const revealed = fullyShown(hint);
  return {
    message,
    prompt: {
      scope: 'bot',
      key,
      message,
      exactOnly: true,
      answers: true,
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

type AccompaniedModel = Pick<GameSessionScreenModel, 'current' | 'mySide'> &
  Partial<Pick<GameSessionScreenModel, 'ownHand'>>;

const NO_HAND = (): null => null;

function canAnswer(found: Guided): boolean {
  return found.guide.searchHint === undefined || found.hand() !== null;
}

function hintSearch(found: Guided): HintSearch {
  const position = found.game.fen;
  return (
    found.guide.searchHint?.({ position, privateHand: found.hand() }) ?? {
      think: () => true,
      found: () => found.guide.suggest(position),
    }
  );
}

function workOut(
  timers: ReturnType<typeof useTimers>,
  search: () => HintSearch,
  done: (suggestion: CompanionSuggestion | null) => void
): () => void {
  let searching: HintSearch | undefined;
  const finished = (): boolean => {
    try {
      searching ??= search();
      if (!searching.think()) return false;
      done(searching.found());
    } catch {
      done(null);
    }
    return true;
  };
  if (finished()) return () => undefined;
  const handle = timers.setInterval(() => {
    if (finished()) timers.clearInterval(handle);
  }, THINK_EVERY_MS);
  return () => timers.clearInterval(handle);
}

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
  let stopWaiting = (): void => undefined;
  let stopThinking = (): void => undefined;
  const stop = (): void => {
    stopWaiting();
    stopThinking();
  };
  onCleanup(stop);
  const search = (found: Guided): void => {
    if (!samePosition(found, untrack(guided))) {
      setSought(null);
      return;
    }
    const at = positionKey(found);
    const done = (suggestion: CompanionSuggestion | null) => {
      if (!samePosition(found, untrack(guided))) return;
      setSought(null);
      setAsked({ at, suggestion, step: 0 });
    };
    stopThinking =
      found.guide.tasks?.suggest(found.game.fen, done) ??
      workOut(timers, () => untrack(() => hintSearch(found)), done);
  };
  const seeking = (found: Guided): boolean => samePosition(found, sought());
  const ask = (): void => {
    const found = guided();
    const given = hint();
    if (found === null || fullyShown(given) || !canAnswer(found)) return;
    if (given !== null) {
      setAsked({ ...given, step: given.step + 1 });
      return;
    }
    if (seeking(found)) return;
    stop();
    setSought(found);
    stopWaiting = afterPaint(frame, timers, () => search(found));
  };
  createEffect(guided, (found) => {
    if (samePosition(found, untrack(sought))) return;
    stop();
    setSought(null);
  });
  return { asked, hint, ask, seeking };
}

function useReviewTurn(
  guided: Accessor<Guided | null>,
  recordedMoves: Accessor<readonly RecordedMove[] | undefined>
) {
  return createMemo(() => {
    const found = guided();
    const moves = found && recordedMoves();
    return found && moves ? { ...found, moves } : null;
  });
}

export function useLiveCompanion(
  model: AccompaniedModel,
  recordedMoves: Accessor<readonly RecordedMove[] | undefined>
) {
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
        hand: model.ownHand ?? NO_HAND,
        facts: sessionCompanionFacts(found.game, found.side, game.id),
      };
    },
    { equals: samePosition }
  );
  const { asked, hint, ask, seeking } = useHinting(guided);
  const turn = useReviewTurn(guided, recordedMoves);
  const said = useCompanionSession(turn, asked, memory);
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
  return {
    companion: createMemo((): FrameCompanion | null => {
      const found = guided();
      if (found !== null)
        return {
          line: line(found),
          canHint: myTurn(found) && canAnswer(found) && !fullyShown(hint()),
          onHint: ask,
        };
      return taught()?.companion && companion() !== 'failed' ? ARRIVING : null;
    }),
    pointed: (): string | null => {
      const given = hint();
      return fullyShown(given) ? (given?.suggestion?.action ?? null) : null;
    },
    marks: createMemo(() => shownStep(hint())?.cells ?? NO_CELLS),
  };
}
