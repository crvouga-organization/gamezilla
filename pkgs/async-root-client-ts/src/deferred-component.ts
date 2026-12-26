import {
  deferredModule,
  isDeferredDownloadError,
  registerDeferred,
} from '@pkgs/async-root-shared-ts/deferred';
import {
  afterPaint,
  useOptionalFramePort,
  useOptionalTimers,
} from '@pkgs/clock-client-ts/solid';

export { deferredModule, isDeferredDownloadError };

import type { JSX } from '@solidjs/web';
import {
  type Component,
  createComponent,
  createContext,
  createSignal,
  lazy,
  onCleanup,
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
    pending ??= load().then(
      (mod) => {
        const loaded = mod[key];
        if (!isComponent(loaded)) {
          downloadObserver.current?.(false);
          throw new Error(`Deferred module missing export "${key}"`);
        }
        resolved = loaded;
        downloadObserver.current?.(true);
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
  registerDeferred(() => lazyComponent.preload());
  return {
    getResolved: () => resolved,
    ensureLoaded,
    lazyComponent,
  };
}

type YieldAfterPaint = <T>(value: T) => Promise<T>;

function createPaintYield(): YieldAfterPaint | undefined {
  const frame = useOptionalFramePort();
  const timers = useOptionalTimers();
  if (!frame?.synchronizedWithPaint || timers === undefined) return undefined;
  let disposed = false;
  const stops = new Set<() => void>();
  onCleanup(() => {
    disposed = true;
    for (const stop of stops) stop();
    stops.clear();
  });
  return <T>(value: T): Promise<T> =>
    new Promise<T>((resolve) => {
      if (disposed) return;
      const stop = afterPaint(frame, timers, () => {
        stops.delete(stop);
        if (!disposed) resolve(value);
      });
      stops.add(stop);
    });
}

type NonBlockingRender = {
  readonly cache: ModuleCache;
  readonly props: Record<string, unknown>;
  readonly fallback: () => JSX.Element;
  readonly optional: boolean;
  readonly yieldAfterPaint: YieldAfterPaint | undefined;
};

function renderNonBlocking(args: NonBlockingRender): JSX.Element {
  const { cache, props, fallback, optional, yieldAfterPaint } = args;
  const initial = cache.getResolved();
  const [state, setState] = createSignal<LoadState>(
    initial !== undefined
      ? { kind: 'ready', component: initial }
      : { kind: 'loading' }
  );
  if (initial === undefined) {
    void cache
      .ensureLoaded()
      .then(() => {
        const component = cache.getResolved();
        if (component === undefined) return undefined;
        return yieldAfterPaint === undefined
          ? component
          : yieldAfterPaint(component);
      })
      .then(
        (component) => {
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
  const cache = createModuleCache(load, exportName);
  const render = (props: Record<string, unknown>): JSX.Element => {
    const resolved = cache.getResolved();
    if (resolved !== undefined) {
      return createComponent(resolved, props);
    }
    const yieldAfterPaint = createPaintYield();
    const fallback = options?.fallback ?? useContext(DeferredFallback);
    if (fallback === null) {
      if (yieldAfterPaint === undefined) {
        return createComponent(cache.lazyComponent, props);
      }
      const deferred = lazy(
        () => cache.ensureLoaded().then((mod) => yieldAfterPaint(mod)),
        { export: exportName }
      );
      return createComponent(deferred, props);
    }
    return renderNonBlocking({
      cache,
      props,
      fallback,
      optional: options?.optional === true,
      yieldAfterPaint,
    });
  };
  return Object.assign(render, {
    preload: cache.ensureLoaded,
    isLoaded: () => cache.getResolved() !== undefined,
  });
}
