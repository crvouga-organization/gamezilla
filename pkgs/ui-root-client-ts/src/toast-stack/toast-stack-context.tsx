import {
  type Accessor,
  createContext,
  createEffect,
  createSignal,
  useContext,
} from 'solid-js';

export type AlertDismissalClaims = {
  readonly claimed: Accessor<boolean>;
  readonly claim: (onDismiss?: () => void) => () => void;
  readonly dismissAll: () => void;
};

export const InToastStackContext = createContext(false);

export const AlertDismissalContext = createContext<AlertDismissalClaims | null>(
  null
);

export function useInToastStack(): boolean {
  return useContext(InToastStackContext);
}

export function createAlertDismissalClaims(): AlertDismissalClaims {
  const [count, setCount] = createSignal(0);
  const handlers = new Set<() => void>();
  return {
    claimed: () => count() > 0,
    claim: (onDismiss) => {
      setCount((current) => current + 1);
      if (onDismiss !== undefined) handlers.add(onDismiss);
      return () => {
        setCount((current) => current - 1);
        if (onDismiss !== undefined) handlers.delete(onDismiss);
      };
    },
    dismissAll: () => {
      for (const handler of [...handlers]) handler();
    },
  };
}

export function useClaimAlertDismissal(
  hasOwnDismissal: Accessor<boolean>,
  onDismiss?: () => void
): void {
  const claims = useContext(AlertDismissalContext);
  createEffect(hasOwnDismissal, (own) =>
    own ? claims?.claim(onDismiss) : undefined
  );
}
