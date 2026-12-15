import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createEffect,
  createSignal,
  useContext,
} from 'solid-js';

/**
 * Callback invoked when the user completes a pull-to-refresh gesture.
 * Returning a Promise holds the indicator in its refreshing state until the
 * refresh settles.
 */
export type ScreenRefreshHandler = () => Promise<void> | void;

const ScreenRefreshContext = createContext<
  Accessor<ScreenRefreshHandler | undefined>
>(() => undefined);

/**
 * Provides the default pull-to-refresh handler for screens in this subtree
 * (e.g. `engine.refreshQueries()` at the app root). Screens may pass an
 * explicit `onRefresh` to override it or `false` to opt out.
 */
export function ScreenRefreshProvider(props: {
  readonly value: ScreenRefreshHandler | undefined;
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <ScreenRefreshContext value={() => props.value}>
      {props.children}
    </ScreenRefreshContext>
  );
}

/** Reads the ambient default screen refresh handler, if one is provided. */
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

/**
 * Scopes a `CollectionScreen`'s refresh handler across its body. When a nested
 * `ScreenBodyScrollView` or `ScreenBodyVirtualList` mounts inside, it claims
 * the handler so pinned filters and tabs stay put while the list pulls down.
 * When no inner scroller is mounted (empty, loading, or error state), the
 * collection body itself owns the pull gesture.
 */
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
  return (
    <CollectionRefreshContext value={props.host}>
      {props.children}
    </CollectionRefreshContext>
  );
}

/**
 * Claims an enclosing `CollectionScreen`'s refresh handler for a nested list
 * scroller. Returns the claimed handler (or `undefined` outside a collection
 * screen or when `enabled` is false).
 */
export function useClaimCollectionRefresh(
  enabled: Accessor<boolean> = () => true
): Accessor<ScreenRefreshHandler | undefined> {
  const host = useContext(CollectionRefreshContext);
  createEffect(enabled, (shouldClaim) =>
    host === null || !shouldClaim ? undefined : host.claim()
  );
  return () => (host === null || !enabled() ? undefined : host.handler());
}
