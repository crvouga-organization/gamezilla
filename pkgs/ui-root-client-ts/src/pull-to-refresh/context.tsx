import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createEffect,
  createSignal,
  untrack,
  useContext,
} from 'solid-js';

export type ScreenRefreshHandler = () => Promise<void> | void;

const ScreenRefreshContext = createContext<
  Accessor<ScreenRefreshHandler | undefined>
>(() => undefined);

export function ScreenRefreshProvider(props: {
  readonly value: ScreenRefreshHandler | undefined;
  readonly children: JSX.Element;
}): JSX.Element {
  const read: Accessor<ScreenRefreshHandler | undefined> = () => props.value;
  return (
    <ScreenRefreshContext value={read}>{props.children}</ScreenRefreshContext>
  );
}

export function useScreenRefresh(): Accessor<ScreenRefreshHandler | undefined> {
  return useContext(ScreenRefreshContext);
}

type CollectionRefreshHost = {
  readonly handler: Accessor<ScreenRefreshHandler | undefined>;
  readonly claim: () => () => void;
};

const CollectionRefreshContext = createContext<CollectionRefreshHost | null>(
  null
);

export function createCollectionRefreshHost(
  handler: Accessor<ScreenRefreshHandler | undefined>
): {
  readonly host: CollectionRefreshHost;
  readonly claimed: Accessor<boolean>;
} {
  const [claims, setClaims] = createSignal(0);
  const claim = (): (() => void) => {
    setClaims((n) => n + 1);
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      setClaims((n) => Math.max(0, n - 1));
    };
  };
  return {
    host: { handler, claim },
    claimed: () => claims() > 0,
  };
}

export function CollectionRefreshProvider(props: {
  readonly host: CollectionRefreshHost;
  readonly children: JSX.Element;
}): JSX.Element {
  const host = untrack(() => props.host);
  return (
    <CollectionRefreshContext value={host}>
      {props.children}
    </CollectionRefreshContext>
  );
}

export function useClaimCollectionRefresh(
  enabled: Accessor<boolean> = () => true
): Accessor<ScreenRefreshHandler | undefined> {
  const host = useContext(CollectionRefreshContext);
  createEffect(enabled, (shouldClaim) =>
    host === null || !shouldClaim ? undefined : host.claim()
  );
  return () => (host === null || !enabled() ? undefined : host.handler());
}
