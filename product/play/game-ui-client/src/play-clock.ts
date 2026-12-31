import {
  type Accessor,
  createContext,
  createSignal,
  useContext,
} from 'solid-js';

export function createPlayClock(match: Accessor<string | undefined>) {
  const [session, setSession] = createSignal<string>();
  const [flagged, setFlagged] = createSignal<string>();
  return {
    control: () => match() ?? session(),
    setSession,
    flagged,
    setFlagged,
  };
}

export const PlayClock = createContext<ReturnType<
  typeof createPlayClock
> | null>(null);
export const PlayPosition = createContext<{
  id: Accessor<string | undefined>;
  daily: Accessor<boolean>;
} | null>(null);

export function usePlayClock() {
  const clock = useContext(PlayClock);
  const position = useContext(PlayPosition);
  return {
    control: () => clock?.control(),
    expired: () => clock?.flagged() !== undefined,
    id: () => position?.id(),
    daily: () => position?.daily() === true,
  };
}
