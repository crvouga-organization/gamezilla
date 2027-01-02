import {
  afterPaint,
  type FramePort,
  useOptionalFramePort,
  useOptionalTimers,
} from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type { Timers } from '@platform/clock-shared/types';
import {
  type Accessor,
  createContext,
  createSignal,
  onCleanup,
  onSettled,
  untrack,
  useContext,
} from 'solid-js';

type Hold = (again?: boolean) => () => void;

export const ArrivalScope = createContext<Hold | null>(null);

const LONGEST_COVER_MS = 4000;

type Ports = { readonly frame: FramePort; readonly timers: Timers };

function afterQuiet({ frame, timers }: Ports, run: () => void): () => void {
  let cancel = afterPaint(frame, timers, () => {
    cancel = afterPaint(frame, timers, run);
  });
  return () => cancel();
}

function usePorts(): Ports | undefined {
  const frame = untrack(() => useOptionalFramePort());
  const timers = untrack(() => useOptionalTimers());
  return frame?.synchronizedWithPaint && timers ? { frame, timers } : undefined;
}

export function createArrival(): {
  readonly covered: Accessor<boolean>;
  readonly hold: Hold;
  readonly shown: Accessor<boolean>;
} {
  const ports = usePorts();
  if (ports === undefined)
    return {
      covered: () => false,
      hold: () => () => undefined,
      shown: () => true,
    };
  const [stage, setStage] = createSignal<'building' | 'covered' | 'shown'>(
    'building'
  );
  const holds = new Set<symbol>();
  let showing = false;
  let quiet: (() => void) | undefined;
  let deadline: unknown;
  const stop = (): void => {
    quiet?.();
    quiet = undefined;
    ports.timers.clearTimeout(deadline);
  };
  const show = (): void => {
    stop();
    showing = true;
    setStage('shown');
  };
  const cover = (): void => {
    showing = false;
    setStage('covered');
    ports.timers.clearTimeout(deadline);
    deadline = ports.timers.setTimeout(show, LONGEST_COVER_MS);
  };
  const settleIfFree = (): void => {
    if (showing || holds.size > 0) return;
    quiet?.();
    quiet = afterQuiet(ports, show);
  };
  onSettled(() => {
    if (holds.size === 0) show();
    else cover();
  });
  onCleanup(stop);
  return {
    covered: () => stage() === 'covered',
    shown: () => stage() === 'shown',
    hold: (again = false) => {
      const id = Symbol('hold');
      holds.add(id);
      quiet?.();
      quiet = undefined;
      if (again && showing) cover();
      return () => {
        if (holds.delete(id)) settleIfFree();
      };
    },
  };
}

export function useArrivalHold(
  waiting: Accessor<boolean>,
  again = false
): void {
  const hold = useContext(ArrivalScope);
  if (hold === null) return;
  let release = untrack(waiting) ? hold() : undefined;
  const letGo = (): void => {
    release?.();
    release = undefined;
  };
  createSteadyEffect(waiting, (held) => {
    if (!held) {
      letGo();
      return;
    }
    const before = release;
    release = hold(again);
    before?.();
  });
  onCleanup(letGo);
}

export function useCoverAgain(): void {
  useArrivalHold(() => true, true);
}
