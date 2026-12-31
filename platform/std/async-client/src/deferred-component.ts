import {
  bringPart,
  deferredModule,
  expectSoon,
  isDeferredDownloadError,
  registerDeferred,
} from '@platform/async-shared/deferred';
import { askAgainLater } from '@platform/async-shared/retry-pause';
import { perInstall } from '@platform/cache-shared/fresh-start';
import { createSteadyEffect } from '@platform/clock-client/steady';

export { deferredModule, expectSoon, isDeferredDownloadError };

import type { JSX } from '@solidjs/web';
import {
  type Component,
  createComponent,
  createContext,
  createSignal,
  lazy,
  merge,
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

type MissingNotice = Component<{
  readonly visible?: boolean | undefined;
  readonly onClose: () => void;
  readonly onRetry: () => void;
}>;
const missingNotice: { current: MissingNotice | undefined } = {
  current: undefined,
};

export function setMissingNotice(notice: MissingNotice | undefined): void {
  missingNotice.current = notice;
}

type AnyComponent = Component<Record<string, unknown>>;
type Preload = {
  readonly preload: () => Promise<unknown>;
  readonly isLoaded?: (() => boolean) | undefined;
};

type LoadState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly component: AnyComponent }
  | { readonly kind: 'missing' }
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

type AnyProps = Record<string, unknown>;

type WhenMissing<Props> =
  | 'arrive-later'
  | 'reach-the-boundary'
  | 'say-so'
  | Component<Props & { readonly onRetry: () => void }>;

function closes(props: AnyProps): () => void {
  const close = props['onClose'] ?? props['onDismiss'];
  return typeof close === 'function' ? () => close() : () => undefined;
}

function renderMissing(
  props: AnyProps,
  whenMissing: WhenMissing<AnyProps>,
  onRetry: () => void
): (() => JSX.Element) | undefined {
  if (typeof whenMissing === 'function')
    return () => createComponent(whenMissing, merge(props, { onRetry }));
  const notice = missingNotice.current;
  if (whenMissing !== 'say-so' || notice === undefined) return undefined;
  return () =>
    createComponent(notice, {
      get visible() {
        return props['visible'] !== false;
      },
      onClose: () => closes(props)(),
      onRetry,
    });
}

function renderNonBlocking(
  cache: ModuleCache,
  props: AnyProps,
  fallback: () => JSX.Element,
  whenMissing: WhenMissing<AnyProps>
): JSX.Element {
  const initial = cache.getResolved();
  const [state, setState] = createSignal<LoadState>(
    initial !== undefined
      ? { kind: 'ready', component: initial }
      : { kind: 'loading' }
  );
  const load = (): Promise<void> =>
    cache.ensureLoaded().then(
      () => {
        const component = cache.getResolved();
        if (component !== undefined) {
          setState({ kind: 'ready', component });
        }
      },
      (error: unknown) => {
        setState(
          whenMissing !== 'reach-the-boundary' && isDeferredDownloadError(error)
            ? { kind: 'missing' }
            : { kind: 'error', error }
        );
      }
    );
  const retry = (): void => {
    setState({ kind: 'loading' });
    void load();
  };
  if (initial === undefined) void load();
  createSteadyEffect(
    () => whenMissing === 'arrive-later' && state().kind === 'missing',
    (missing) => (missing ? askAgainLater(load) : undefined)
  );
  return Show<AnyComponent, (component: AnyComponent) => JSX.Element>({
    keyed: true,
    get when() {
      const current = state();
      if (current.kind === 'error') throw current.error;
      return current.kind === 'ready' ? current.component : undefined;
    },
    get fallback() {
      const missing =
        state().kind === 'missing'
          ? renderMissing(props, whenMissing, retry)
          : undefined;
      return (missing ?? fallback)();
    },
    children: (component) => createComponent(component, props),
  });
}

type PropsOf<T> = T extends (props: infer Props) => unknown ? Props : never;

type Dismissible =
  | { readonly onClose: () => void }
  | { readonly onDismiss: () => void };

export type DeferredComponentOptions<Props = AnyProps> = {
  readonly fallback: () => JSX.Element;
} & (Props extends Dismissible
  ? { readonly whenMissing: WhenMissing<Props> }
  : { readonly whenMissing?: WhenMissing<Props> | undefined });

export function deferredComponent<T extends Component<never>>(
  load: () => Promise<{ readonly default: T }>,
  options?: DeferredComponentOptions<PropsOf<T>>
): T & Preload;
export function deferredComponent<
  M extends Record<string, unknown>,
  K extends keyof M & string,
>(
  load: () => Promise<M>,
  exportName: K,
  options?: DeferredComponentOptions<PropsOf<M[K]>>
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
  const render = (props: AnyProps): JSX.Element => {
    const cache = part();
    const resolved = cache.getResolved();
    if (resolved !== undefined) {
      return createComponent(resolved, props);
    }
    if (options !== undefined) {
      return renderNonBlocking(
        cache,
        props,
        options.fallback,
        options.whenMissing ?? 'arrive-later'
      );
    }
    const fallback = useContext(DeferredFallback);
    return fallback === null
      ? createComponent(cache.lazyComponent, props)
      : renderNonBlocking(cache, props, fallback, 'reach-the-boundary');
  };
  return Object.assign(render, {
    preload: () => part().ensureLoaded(),
    isLoaded: () => part().getResolved() !== undefined,
  });
}
