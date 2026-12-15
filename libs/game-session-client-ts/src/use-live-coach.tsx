import type { GameSession } from '@libs/game-session-shared-ts/game-session-state';
import { useTimers } from '@pkgs/clock-client-ts/solid';
import { standingWords } from '@pkgs/game-coach-shared-ts/coach-conversation';
import type { CoachFacts } from '@pkgs/game-coach-shared-ts/coach-facts';
import {
  type CoachResponse,
  CoachSession,
} from '@pkgs/game-coach-shared-ts/coach-session';
import {
  useGamePresentation,
  useTurnGames,
} from '@pkgs/turn-game-client-ts/turn-games-context';
import type {
  CoachMood,
  CoachSuggestion,
  GameCoach,
  MoveVerdict,
} from '@pkgs/turn-game-shared-ts/game-coach';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  untrack,
} from 'solid-js';
import { encouragement } from './coach-encouragement';
import type { FrameCoach } from './game-frame-view-types';
import { sessionCoachFacts } from './session-coach-facts';
import { useCoachMemory } from './use-coach-memory';
import { readAfter, readInTurns } from './use-coach-reading';
import type { GameSessionFrameModel } from './use-game-session-screen';

const SETTLE_MS = 400;

type Hint = {
  readonly at: string;
  readonly suggestion: CoachSuggestion;
  readonly step: number;
};

type Coached = { readonly game: GameSession; readonly side: GameSide };

type Guided = Coached & {
  readonly guide: GameCoach;
  readonly facts: CoachFacts;
};

function lastOwnPly({ game, side }: Coached): number {
  const first = game.sides.indexOf(side) + 1;
  const played = game.moves.length;
  return played < first ? 0 : played - ((played - first) % game.sides.length);
}

function ownTurns(coached: Coached): number {
  return Math.ceil(lastOwnPly(coached) / coached.game.sides.length);
}

function positionKey({ game }: Coached): string {
  return `${game.id}:${game.moves.length}`;
}

function myTurn({ game, side }: Coached): boolean {
  return game.turn === side;
}

function fullyShown(hint: Hint | null): boolean {
  return hint !== null && hint.step >= hint.suggestion.steps.length - 1;
}

function useLoadedCoach(
  coached: Accessor<Coached | null>
): Accessor<GameCoach | null> {
  const presentation = useGamePresentation();
  const [coach, setCoach] = createSignal<GameCoach | null>(null);
  const taught = createMemo(
    () => {
      const found = coached();
      return found === null ? null : presentation(found.game.fen);
    },
    { equals: (a, b) => a?.id === b?.id }
  );
  createEffect(taught, (game) => {
    let left = false;
    setCoach(null);
    game?.coach?.().then(
      (loaded) => {
        if (!left) setCoach(loaded);
      },
      () => undefined
    );
    return () => {
      left = true;
    };
  });
  return coach;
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

function tookHint(found: Coached, hint: Hint | null): boolean {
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

type Observation = CoachResponse & { readonly at: string };

function useCoachSession(
  guided: Accessor<Guided | null>,
  hint: Accessor<Hint | null>,
  store: ConstructorParameters<typeof CoachSession>[0]
): Accessor<Observation | null> {
  const timers = useTimers();
  const rules = useTurnGames();
  const [said, setSaid] = createSignal<Observation | null>(null);
  const session = new CoachSession(store, encouragement);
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

type Line = FrameCoach['line'];

const HINT_MOODS: readonly CoachMood[] = ['thinking', 'curious', 'pleased'];

function hintLine(hint: Hint, facts: CoachFacts): Line {
  return {
    message: hint.suggestion.steps[hint.step] ?? '',
    prompt: {
      scope: 'bot',
      key: `${hint.at}:hint:${hint.step}`,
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
      query:
        said.at !== positionKey(found)
          ? { concept: 'observing' }
          : (said.speech ?? { concept: 'gameStarted', ...found.facts }),
      focus: said.cells ? { cells: said.cells } : undefined,
      idle: myTurn(found) ? { concept: 'botIdle', ...found.facts } : undefined,
    },
    move: verdict,
  };
}

function outlookLine({ game, side, guide, facts }: Guided): Line {
  const outlook = guide.outlook(game.fen, side);
  return {
    ...standingWords(outlook, game.id, ownTurns({ game, side })),
    contextKey: `${game.id}:${outlook.topic}`,
    prompt: {
      scope: 'bot',
      key: `${positionKey({ game, side })}:${outlook.topic}`,
      query:
        game.turn === side
          ? { concept: 'movePlayed', topic: outlook.topic }
          : { concept: 'observing' },
      idle: game.turn === side ? { concept: 'botIdle', ...facts } : undefined,
    },
    hushed: true,
  };
}

type CoachedModel = Pick<GameSessionFrameModel, 'current' | 'mySide'>;

function coachedGame(model: CoachedModel): Coached | null {
  const game = model.current();
  const side = model.mySide();
  if (game === null || side === null) return null;
  return game.mode === 'vs-bot' && game.status === 'active'
    ? { game, side }
    : null;
}

function useHinting(guided: Accessor<Guided | null>) {
  const [asked, setAsked] = createSignal<Hint | null>(null);
  const hint = createMemo(() => {
    const found = guided();
    const given = asked();
    return found !== null && given?.at === positionKey(found) ? given : null;
  });
  const ask = (): void => {
    const found = guided();
    const given = hint();
    if (found === null || fullyShown(given)) return;
    if (given !== null) {
      setAsked({ ...given, step: given.step + 1 });
      return;
    }
    const suggestion = found.guide.suggest(found.game.fen);
    if (suggestion !== null)
      setAsked({ at: positionKey(found), suggestion, step: 0 });
  };
  return { asked, hint, ask };
}

export function useLiveCoach(model: CoachedModel) {
  const coached = createMemo(() => coachedGame(model));
  const coach = useLoadedCoach(coached);
  const memory = useCoachMemory();
  const presentation = useGamePresentation();
  const guided = createMemo(
    (): Guided | null => {
      const found = coached();
      const guide = coach();
      if (found === null || guide === null || !memory.ready()) return null;
      const id = presentation(found.game.fen).id;
      return {
        ...found,
        guide,
        facts: sessionCoachFacts(found.game, found.side, id),
      };
    },
    { equals: samePosition }
  );
  const { asked, hint, ask } = useHinting(guided);
  const said = useCoachSession(guided, asked, memory);
  const line = (found: Guided): Line => {
    const given = hint();
    if (given !== null) return hintLine(given, found.facts);
    const words = said();
    return words === null ? outlookLine(found) : saidLine(found, words);
  };
  return {
    coach: createMemo((): FrameCoach | null => {
      const found = guided();
      if (found !== null)
        return {
          line: line(found),
          canHint: myTurn(found) && !fullyShown(hint()),
          onHint: ask,
        };
      return null;
    }),
    pointed: (): string | null => {
      const given = hint();
      return given !== null && fullyShown(given)
        ? given.suggestion.action
        : null;
    },
  };
}
