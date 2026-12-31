import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import type { JSX } from '@solidjs/web';
import { createContext, createSignal, onCleanup, useContext } from 'solid-js';

type Clock = {
  readonly scope: 'session' | 'match';
  readonly name: string;
  readonly remaining: string;
  readonly running: boolean;
};
function readings() {
  const clocks = new Set<Clock>();
  const [speakers, setSpeakers] = createSignal(0);
  return { clocks, speakers, setSpeakers };
}

const Readings = createContext<ReturnType<typeof readings> | null>(null);
/** Keeps clock readings and move announcements scoped to one game screen. Mounted boards and clocks register for their lifetime. */
export function GameReadings(props: { children: JSX.Element }) {
  const game = readings();
  return <Readings value={game}>{props.children}</Readings>;
}

export function useBoardAnnouncing() {
  const game = useContext(Readings);
  return () => !!game?.speakers();
}

export function useBoardReader() {
  const game = useContext(Readings);
  const { t } = useLingui();
  if (game)
    createSteadyEffect(
      () => game,
      (current) => {
        current.setSpeakers((n) => n + 1);
        return () => {
          current.setSpeakers((n) => n - 1);
        };
      }
    );
  return {
    hasGameStatus: !!game,
    clocks() {
      if (!game?.clocks.size) return t`Untimed game.`;
      return Array.from(
        game.clocks,
        ({ name, remaining }) => t`${name} ${remaining}.`
      ).join(' ');
    },
  };
}

export function useClockWarning(clock: Clock) {
  const game = useContext(Readings);
  const { t } = useLingui();
  const [warning, setWarning] = createSignal('');
  if (game) {
    game.clocks.add(clock);
    onCleanup(() => {
      game.clocks.delete(clock);
    });
    let warned = false;
    createSteadyEffect(
      () => {
        if (!game.speakers() || clock.scope !== 'session') return null;
        const value = clock.remaining;
        const low = /^0:(?:0[1-9]|10)$/.test(value);
        const side = clock.name;
        return {
          low,
          line: low && clock.running ? t`${side} has ten seconds or less.` : '',
        };
      },
      (state) => {
        if (!state?.low) warned = false;
        if (!state?.line) setWarning('');
        else if (!warned) {
          warned = true;
          setWarning(state.line);
        }
      }
    );
  }
  return warning;
}
