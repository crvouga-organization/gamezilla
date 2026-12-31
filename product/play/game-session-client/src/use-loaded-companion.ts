import { untilItWorks } from '@platform/async-shared/until-it-works';
import {
  afterPaint,
  useOptionalFramePort,
  useTimers,
} from '@platform/clock-client/solid';
import {
  createSteadyEffect,
  createSteadyMemo,
} from '@platform/clock-client/steady';
import type { GameCompanion } from '@platform/turn-game-shared/game-companion';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import type { GameSession } from '@product/game-session-shared/game-session-state';
import { useGamePresentation } from '@product/turn-game-client/turn-games-context';
import { type Accessor, createMemo, createSignal } from 'solid-js';

export type Accompanied = {
  readonly game: GameSession;
  readonly side: GameSide;
};

type Arrival = GameCompanion | 'failed' | null;
type Seat = { readonly game: string | undefined; readonly taken: Arrival };

function useSeat(
  accompanied: Accessor<Accompanied | null>,
  arrival: Accessor<Arrival>
): Accessor<Arrival> {
  const seat = createSteadyMemo((before?: Seat): Seat => {
    const game = accompanied()?.game.id;
    const taken = arrival();
    const gaveItUp = before?.taken === 'failed' && before.game === game;
    return { game, taken: gaveItUp && taken !== null ? 'failed' : taken };
  });
  return () => seat().taken;
}

export function useLoadedCompanion(accompanied: Accessor<Accompanied | null>) {
  const presentation = useGamePresentation();
  const frame = useOptionalFramePort();
  const timers = useTimers();
  const [arrival, setArrival] = createSignal<Arrival>(null);
  const taught = createMemo(
    () => {
      const found = accompanied();
      return found === null ? null : presentation(found.game.fen);
    },
    { equals: (a, b) => a?.id === b?.id }
  );
  createSteadyEffect(taught, (game) => {
    let cancel: (() => void) | undefined;
    setArrival(null);
    if (game?.companion === undefined) return undefined;
    const stop = untilItWorks({
      timers,
      work: game.companion,
      done: (loaded) => {
        setArrival(loaded);
        const prepare = loaded.tasks?.prepare;
        if (prepare) cancel = afterPaint(frame, timers, prepare);
      },
      failed: () => {
        setArrival('failed');
      },
    });
    return () => {
      stop();
      cancel?.();
    };
  });
  return { taught, companion: useSeat(accompanied, arrival) };
}
