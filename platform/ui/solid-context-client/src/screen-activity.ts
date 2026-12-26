import {
  type Accessor,
  createContext,
  createMemo,
  untrack,
  useContext,
} from 'solid-js';

type DisplayRefresh = {
  (publish: () => void): () => void;
  initial?: (publish: () => void) => (() => void) | undefined;
};

export type ScreenActivity = {
  readonly active: Accessor<boolean>;
  readonly refresh?: DisplayRefresh | undefined;
};

export const ScreenActivityContext = createContext<ScreenActivity | null>(null);
const alwaysActive = () => true;

export function useScreenActive(): Accessor<boolean> {
  return useContext(ScreenActivityContext)?.active ?? alwaysActive;
}

export function observeWhileActive<T>(
  connect: (activity: ScreenActivity | null) => Accessor<T>,
  initial: () => T
): Accessor<T> {
  const activity = useContext(ScreenActivityContext);
  if (!activity) return connect(null);
  const session = createMemo(() =>
    activity.active() ? untrack(() => connect(activity)) : undefined
  );
  let last: { value: T } | undefined;
  return () => {
    const read = session();
    if (read) {
      if (last) last.value = read();
      else last = { value: read() };
    }
    return (last ??= { value: untrack(initial) }).value;
  };
}
