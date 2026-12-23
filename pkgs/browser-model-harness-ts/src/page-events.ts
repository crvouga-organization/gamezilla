type Listener = (event: object) => void;
type ListenHow =
  | boolean
  | {
      readonly capture?: boolean;
      readonly once?: boolean;
      readonly signal?: AbortSignal;
    };

type Listening = {
  readonly type: string;
  readonly listener: Listener;
  readonly isFirst: boolean;
  readonly isOnce: boolean;
};

export type PageEvents = {
  readonly target: {
    readonly addEventListener: (
      type: string,
      listener: Listener,
      how?: ListenHow
    ) => void;
    readonly removeEventListener: (
      type: string,
      listener: Listener,
      how?: ListenHow
    ) => void;
  };
  readonly tell: (type: string, event?: object, call?: Call) => void;
};

type Call = (run: () => void) => void;

const isFirst = (how?: ListenHow): boolean =>
  typeof how === 'object' ? how.capture === true : how === true;

export function createPageEvents(report: (error: unknown) => void): PageEvents {
  const listening = new Set<Listening>();
  const remove = (type: string, listener: Listener, how?: ListenHow): void => {
    for (const one of listening)
      if (
        one.type === type &&
        one.listener === listener &&
        one.isFirst === isFirst(how)
      )
        listening.delete(one);
  };
  return {
    target: {
      addEventListener: (type, listener, how) => {
        const { once = false, signal } = typeof how === 'object' ? how : {};
        if (signal?.aborted === true) return;
        remove(type, listener, how);
        const one = { type, listener, isFirst: isFirst(how), isOnce: once };
        listening.add(one);
        signal?.addEventListener('abort', () => listening.delete(one));
      },
      removeEventListener: remove,
    },
    tell: (type, event = {}, call = (run) => run()) => {
      const meant = [...listening].filter((one) => one.type === type);
      const inOrder = [
        ...meant.filter((one) => one.isFirst),
        ...meant.filter((one) => !one.isFirst),
      ];
      for (const one of inOrder) {
        if (!listening.has(one)) continue;
        if (one.isOnce) listening.delete(one);
        try {
          call(() => one.listener(event));
        } catch (error: unknown) {
          report(error);
        }
      }
    },
  };
}
