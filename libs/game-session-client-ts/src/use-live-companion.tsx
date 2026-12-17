import type { GameSession } from '@libs/game-session-shared-ts/game-session-state';
import {
  type FramePort,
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
  const first = game.sides.indexOf(side) + 1;
  const played = game.moves.length;
  return played < first ? 0 : played - ((played - first) % game.sides.length);
}

function ownTurns(accompanied: Accompanied): number {
  return Math.ceil(lastOwnPly(accompanied) / accompanied.game.sides.length);
}

function positionKey({ game }: Accompanied): string {
  return `${game.id}:${game.moves.length}`;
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

function useLoadedCompanion(accompanied: Accessor<Accompanied | null>): {
  readonly guide: Accessor<GameCompanion | null>;
  readonly expected: Accessor<boolean>;
} {
  const presentation = useGamePresentation();
  const [companion, setCompanion] = createSignal<GameCompanion | null>(null);
  const [failed, setFailed] = createSignal(false);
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
    setFailed(false);
    game?.companion?.().then(
      (loaded) => {
        if (!left) setCompanion(loaded);
      },
      () => {
        if (!left) setFailed(true);
      }
    );
    return () => {
      left = true;
    };
  });
  const expected = (): boolean =>
    taught()?.companion !== undefined && !failed();
  return { guide: companion, expected };
}

function samePosition(a: Guided | null, b: Guided | null): boolean {
  return (
    a?.game.id === b?.game.id &&
    a?.game.fen === b?.game.fen &&
    a?.side === b?.side &&
    a?.game.moves.length === b?.game.moves.length &&
    a?.guide === b?.guide
  );
}

function tookHint(found: Accompanied, hint: Hint | null): boolean {
  return (
    hint !== null &&
    !fullyShown(hint) &&
    found.game.moves[lastOwnPly(found) - 1]?.uci === hint.suggestion.action
  );
}

function reviewMove(
  timers: ReturnType<typeof useTimers>,
  rules: ReturnType<typeof useTurnGames>,
  found: Guided,
  done: (verdicts: MoveVerdict[]) => void
) {
  const { game, side, guide } = found;
  return readAfter(timers, SETTLE_MS, () => {
    const turns = rules.turnsForPosition(game.fen);
    const played = game.moves.map((move) => move.uci);
    const verdicts: MoveVerdict[] = [];
    return readInTurns(
      timers,
      guide.review({
        moves: turns?.moves(game.fen, '', played) ?? [],
        viewer: side,
        from: Math.max(0, played.length - game.sides.length),
        quick: true,
      }),
      (verdict) => verdicts.push(verdict),
      () => done(verdicts)
    );
  });
}

type Observation = CompanionResponse & { readonly at: string };

function useCompanionSession(
  guided: Accessor<Guided | null>,
  hint: Accessor<Hint | null>,
  store: ConstructorParameters<typeof CompanionSession>[0]
): Accessor<Observation | null> {
  const timers = useTimers();
  const rules = useTurnGames();
  const [said, setSaid] = createSignal<Observation | null>(null);
  const session = new CompanionSession(store, encouragement);
  let talkingOf = '';
  const meet = (found: Guided): void => {
    if (talkingOf === found.game.id) return;
    talkingOf = found.game.id;
    const greeting =
      lastOwnPly(found) === 0 ? found.guide.greet(store.read().habits) : null;
    const opening = session.begin(found.game.id, greeting);
    setSaid(opening ? { ...opening, at: positionKey(found) } : null);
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
    setSaid(
      heard === 'nothing to say' ? null : { ...heard, at: positionKey(found) }
    );
  };
  createEffect(guided, (found) => {
    if (found === null) return undefined;
    meet(found);
    if (found.game.moves.length === 0) return undefined;
    return reviewMove(timers, rules, found, (verdicts) =>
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
  return {
    message,
    prompt: {
      scope: 'bot',
      key: `${hint.at}:hint:${hint.step}`,
      message,
      exactOnly: hint.step > 0,
      query: { concept: 'hint', revealed: fullyShown(hint), ...facts },
    },
    contextKey: `${hint.at}:hint:${hint.step}`,
    mood: fullyShown(hint) ? 'pleased' : (HINT_MOODS[hint.step] ?? 'curious'),
  };
}

function saidLine(found: Guided, said: Observation): Line {
  const { message, mood, topic, verdict } = said;
  return {
    message,
    mood,
    contextKey: `${said.at}:${topic}`,
    prompt: {
      scope: 'bot',
      key: `${positionKey(found)}:${said.at}:${topic}`,
      message,
      exactOnly: needsExactMatch(topic),
      query:
        said.at !== positionKey(found)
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
    contextKey: `${game.id}:${outlook.topic}`,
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
  return game.mode === 'vs-bot' && game.status === 'active'
    ? { game, side }
    : null;
}

function afterPaint(
  frame: FramePort | undefined,
  timers: ReturnType<typeof useTimers>,
  run: () => void
): () => void {
  if (!frame?.synchronizedWithPaint) {
    run();
    return () => undefined;
  }
  let stop = (): void => frame.cancel(request);
  const request = frame.request(() => {
    const handle = timers.setTimeout(run, 0);
    stop = () => timers.clearTimeout(handle);
  });
  return () => stop();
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
  const loading = useLoadedCompanion(accompanied);
  const memory = useCompanionMemory();
  const presentation = useGamePresentation();
  const guided = createMemo(
    (): Guided | null => {
      const found = accompanied();
      const guide = loading.guide();
      if (found === null || guide === null || !memory.ready()) return null;
      const id = presentation(found.game.fen).id;
      return {
        ...found,
        guide,
        facts: sessionCompanionFacts(found.game, found.side, id),
      };
    },
    { equals: samePosition }
  );
  const { asked, hint, ask, seeking } = useHinting(guided);
  const said = useCompanionSession(guided, asked, memory);
  const spoken = (found: Guided): Line => {
    const words = said();
    return words === null ? outlookLine(found) : saidLine(found, words);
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
          canHint: myTurn(found) && !fullyShown(hint()),
          onHint: ask,
        };
      return loading.expected() ? ARRIVING : null;
    }),
    pointed: (): string | null => {
      const given = hint();
      return given !== null && fullyShown(given)
        ? given.suggestion.action
        : null;
    },
  };
}
