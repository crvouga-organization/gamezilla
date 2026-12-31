import type { Deferred } from '@platform/async-shared/deferred';
import {
  bringPart,
  deferredModule,
  expectSoon,
  isDeferredDownloadError,
  registerDeferred,
} from '@platform/async-shared/deferred';
import { untilItWorks } from '@platform/async-shared/until-it-works';
import { perInstall } from '@platform/cache-shared/fresh-start';
import { useOptionalTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';

export { deferredModule, expectSoon, isDeferredDownloadError };

import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  type Component,
  createComponent,
  createContext,
  createSignal,
  lazy,
  Show,
  useContext,
} from 'solid-js';

export const DeferredFallback = createContext<(() => JSX.Element) | null>(null);

type DeferredDownloadObserver = (succeeded: boolean) => void;
const downloadObserver: { current: DeferredDownloadObserver | undefined } = {
  current: undefined,
};

export function setDeferredDownloadObserver(
  observer: DeferredDownloadObserver | undefined
): void {
  downloadObserver.current = observer;
}

type DeferredMountYield = () => Promise<void>;
const mountYield: { current: DeferredMountYield | undefined } = {
  current: undefined,
};

export function setDeferredMountYield(
  yieldTurn: DeferredMountYield | undefined
): void {
  mountYield.current = yieldTurn;
}

type AnyComponent = Component<Record<string, unknown>>;
type Preload = {
  readonly preload: () => Promise<unknown>;
  readonly isLoaded?: (() => boolean) | undefined;
};

type LoadState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly component: AnyComponent }
  | { readonly kind: 'error'; readonly error: unknown };

function isComponent(value: unknown): value is AnyComponent {
  return typeof value === 'function';
}

type ModuleCache = {
  readonly getResolved: () => AnyComponent | undefined;
  readonly ensureLoaded: () => Promise<Record<string, AnyComponent>>;
  readonly lazyComponent: AnyComponent & {
    preload: () => Promise<Record<string, AnyComponent>>;
  };
};

function createModuleCache(
  load: () => Promise<Record<string, unknown>>,
  key: string
): ModuleCache {
  let resolved: AnyComponent | undefined;
  let pending: Promise<Record<string, AnyComponent>> | undefined;

  const ensureLoaded = (): Promise<Record<string, AnyComponent>> => {
    if (resolved !== undefined) {
      return Promise.resolve({ [key]: resolved });
    }
    pending ??= bringPart(load).then(
      async (mod) => {
        const loaded = mod[key];
        if (!isComponent(loaded)) {
          downloadObserver.current?.(false);
          throw new Error(`Deferred module missing export "${key}"`);
        }
        downloadObserver.current?.(true);
        const yieldTurn = mountYield.current;
        if (yieldTurn !== undefined) await yieldTurn();
        resolved = loaded;
        return { [key]: loaded };
      },
      (error: unknown) => {
        pending = undefined;
        downloadObserver.current?.(false);
        throw error;
      }
    );
    return pending;
  };

  const lazyComponent = lazy(ensureLoaded, { export: key });
  return {
    getResolved: () => resolved,
    ensureLoaded,
    lazyComponent,
  };
}

function renderNonBlocking(
  cache: ModuleCache,
  props: Record<string, unknown>,
  fallback: () => JSX.Element,
  optional: boolean
): JSX.Element {
  const initial = cache.getResolved();
  const [state, setState] = createSignal<LoadState>(
    initial !== undefined
      ? { kind: 'ready', component: initial }
      : { kind: 'loading' }
  );
  if (initial === undefined) {
    void cache.ensureLoaded().then(
      () => {
        const component = cache.getResolved();
        if (component !== undefined) {
          setState({ kind: 'ready', component });
        }
      },
      (error: unknown) => {
        setState({ kind: 'error', error });
      }
    );
  }
  return Show<AnyComponent, (component: AnyComponent) => JSX.Element>({
    keyed: true,
    get when() {
      const current = state();
      if (
        current.kind === 'error' &&
        !(optional && isDeferredDownloadError(current.error))
      ) {
        throw current.error;
      }
      return current.kind === 'ready' ? current.component : undefined;
    },
    get fallback() {
      return fallback();
    },
    children: (component) => createComponent(component, props),
  });
}

export type DeferredComponentOptions = {
  readonly fallback?: (() => JSX.Element) | undefined;
  readonly optional?: boolean | undefined;
};

export function deferredComponent<T extends Component<never>>(
  load: () => Promise<{ readonly default: T }>,
  options?: DeferredComponentOptions
): T & Preload;
export function deferredComponent<
  M extends Record<string, unknown>,
  K extends keyof M & string,
>(
  load: () => Promise<M>,
  exportName: K,
  options?: DeferredComponentOptions
): M[K] & Preload;
export function deferredComponent(
  load: () => Promise<Record<string, unknown>>,
  exportNameOrOptions?: string | DeferredComponentOptions,
  maybeOptions?: DeferredComponentOptions
): unknown {
  const exportName =
    typeof exportNameOrOptions === 'string' ? exportNameOrOptions : 'default';
  const options =
    typeof exportNameOrOptions === 'string'
      ? maybeOptions
      : exportNameOrOptions;
  const part = perInstall(() => createModuleCache(load, exportName));
  registerDeferred(() => part().lazyComponent.preload());
  const render = (props: Record<string, unknown>): JSX.Element => {
    const cache = part();
    const resolved = cache.getResolved();
    if (resolved !== undefined) {
      return createComponent(resolved, props);
    }
    const fallback = options?.fallback ?? useContext(DeferredFallback);
    if (fallback === null) {
      return createComponent(cache.lazyComponent, props);
    }
    return renderNonBlocking(
      cache,
      props,
      fallback,
      options?.optional === true
    );
  };
  return Object.assign(render, {
    preload: () => part().ensureLoaded(),
    isLoaded: () => part().getResolved() !== undefined,
  });
}

type Part<T> = Pick<Deferred<T>, 'load' | 'peek'>;
type Arrived<T> = { readonly value: T };

function alreadyHere<T>(part: Part<T>): Arrived<T> | null {
  const value = part.peek();
  return value === undefined ? null : { value };
}

function askOnce<T>(part: Part<T>, done: (value: T) => void): () => void {
  let wanted = true;
  void part.load().then(
    (value) => {
      if (wanted) done(value);
    },
    () => undefined
  );
  return () => {
    wanted = false;
  };
}

export function createArrival<T>(
  part: Part<T>,
  options: {
    readonly wanted?: Accessor<boolean> | undefined;
    readonly hurry?: Accessor<unknown> | undefined;
  } = {}
): Accessor<T | undefined> {
  const timers = useOptionalTimers();
  const [arrived, setArrived] = createSignal(alreadyHere(part));
  createSteadyEffect(
    () => ({
      missing: arrived() === null && (options.wanted?.() ?? true),
      hurry: options.hurry?.(),
    }),
    ({ missing }) => {
      if (!missing) return;
      const here = alreadyHere(part);
      if (here !== null) {
        setArrived(here);
        return;
      }
      const done = (value: T): void => void setArrived({ value });
      return timers === undefined
        ? askOnce(part, done)
        : untilItWorks({ timers, work: part.load, done });
    }
  );
  return () => arrived()?.value;
}
