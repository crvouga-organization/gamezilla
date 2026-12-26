import { useTimers } from '@platform/clock-client/solid';
import { useRandom } from '@platform/uuid-client/solid';
import { useTurnGames } from '@product/turn-game-client/turn-games-context';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
} from 'solid-js';
import {
  answerPractice,
  canPractice,
  PRACTICE_SIDE,
  type PracticeStanding,
  playPractice,
  practiceHand,
  practiceStanding,
  searchPractice,
  startPractice,
  type WaitingPractice,
} from './waiting-practice';

export const PRACTICE_ANSWER_MS = 700;

export type PracticeModel = {
  readonly offered: Accessor<boolean>;
  readonly game: Accessor<WaitingPractice | null>;
  readonly standing: Accessor<PracticeStanding | null>;
  readonly hand: Accessor<string | null>;
  readonly syncKey: Accessor<number>;
  readonly start: () => void;
  readonly stop: () => void;
  readonly play: (action: string) => void;
};

function useComputerAnswer(
  waiting: Accessor<WaitingPractice | null>,
  answer: (practice: WaitingPractice) => (() => void) | null
): void {
  const timers = useTimers();
  createEffect(waiting, (practice) => {
    if (practice === null) return undefined;
    let stop: (() => void) | null = null;
    const timer = timers.setTimeout(() => {
      if (waiting() === practice) stop = answer(practice);
    }, PRACTICE_ANSWER_MS);
    return () => {
      timers.clearTimeout(timer);
      stop?.();
    };
  });
}

function practiceReply(
  games: ReturnType<typeof useTurnGames>,
  random: () => number,
  game: Accessor<WaitingPractice | null>,
  keep: (next: WaitingPractice) => void
) {
  return (practice: WaitingPractice) => {
    let active = true;
    const apply = (action: string | null) => {
      if (!active || game() !== practice) return;
      active = false;
      const next =
        action === null ? null : playPractice(games, practice, action);
      keep(next ?? answerPractice(games, practice, random));
    };
    const stop = searchPractice(games, practice, random, apply);
    if (!stop) apply(null);
    return () => {
      active = false;
      stop?.();
    };
  };
}

export function useWaitingPractice(
  search: Accessor<{ readonly id: string; readonly control: string } | null>
): PracticeModel {
  const games = useTurnGames();
  const random = useRandom();
  const [held, setHeld] = createSignal<{
    readonly searchId: string;
    readonly game: WaitingPractice;
  } | null>(null);
  const [syncKey, setSyncKey] = createSignal(0);
  const game = createMemo(() => {
    const practicing = held();
    return practicing !== null && practicing.searchId === search()?.id
      ? practicing.game
      : null;
  });
  const offered = createMemo(() => {
    const at = search();
    return at !== null && canPractice(games, at.control);
  });
  const standing = createMemo(() => {
    const now = game();
    return now === null ? null : practiceStanding(games, now);
  });
  const keep = (next: WaitingPractice) => {
    const at = search();
    if (at !== null) setHeld({ searchId: at.id, game: next });
  };
  useComputerAnswer(
    () => (standing() === 'theirs' ? game() : null),
    practiceReply(games, random, game, keep)
  );
  return {
    offered,
    game,
    standing,
    hand: () => {
      const now = game();
      return now === null ? null : practiceHand(games, now, PRACTICE_SIDE);
    },
    syncKey,
    start: () => {
      const at = search();
      if (at !== null && offered())
        keep(startPractice(games, at.control, random));
    },
    stop: () => setHeld(null),
    play: (action) => {
      const now = game();
      if (now === null || standing() !== 'mine') return;
      const next = playPractice(games, now, action);
      if (next === null) setSyncKey((count) => count + 1);
      else keep(next);
    },
  };
}
