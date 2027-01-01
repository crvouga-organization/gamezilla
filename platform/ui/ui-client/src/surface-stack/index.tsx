import {
  createSteadyEffect,
  createSteadyRenderEffect,
} from '@platform/clock-client/steady';
import { createSubscriptionSignal } from '@platform/solid-context-client/subscription-signal';
import { SURFACE_STACK_BASE } from '@platform/ui-shared/layers';
import type {
  SurfaceStackSnapshot,
  SurfaceStackStore,
} from '@platform/ui-shared/surface-stack-store';
import { createSurfaceStackStore } from '@platform/ui-shared/surface-stack-store';
import { type JSX, Portal } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createSignal,
  Show,
  useContext,
} from 'solid-js';
import { watchFocusReflow } from '../focus-reflow';
import type { PortalHostFrame } from '../portal-host-frame';
import { createHostFrame, ZERO_PORTAL_HOST_FRAME } from '../portal-host-frame';

export type SurfaceStackApi = {
  readonly store: SurfaceStackStore;
  readonly snapshot: Accessor<SurfaceStackSnapshot>;
  readonly host: Accessor<HTMLElement | undefined>;
  readonly frame: Accessor<PortalHostFrame>;
};

const SurfaceStackContext = createContext<SurfaceStackApi | null>(null);

export type SurfaceStackProviderProps = {
  children: JSX.Element;
};

/**
 * App-root host for stacked surfaces (modals, sheets). `<SurfaceStackSlot>`
 * teleports a surface into the host with a z-index derived from open order so
 * later surfaces always paint above earlier ones; `isTop` drives backdrop /
 * Escape ownership.
 */
export function SurfaceStackProvider(
  props: SurfaceStackProviderProps
): JSX.Element {
  const store = createSurfaceStackStore();
  const [root, setRoot] = createSignal<HTMLElement>();
  const [host, setHost] = createSignal<HTMLElement>();
  createSteadyEffect(root, (element) => element && watchFocusReflow(element));
  const api: SurfaceStackApi = {
    store,
    snapshot: createSubscriptionSignal(store),
    host,
    frame: createHostFrame(root),
  };
  return (
    <SurfaceStackContext value={api}>
      <div
        class="box flex-1 min-w-0 w-full max-w-full relative"
        data-component="SurfaceStackRoot"
        style={{ overflow: 'clip' }}
        ref={setRoot}
      >
        {props.children}
        <div
          class={['box absolute inset-0', { boxNone: true }]}
          data-component="SurfaceStackHost"
          style={{ 'z-index': SURFACE_STACK_BASE, contain: 'layout style' }}
          ref={setHost}
        />
      </div>
    </SurfaceStackContext>
  );
}

function useSurfaceStack(): SurfaceStackApi {
  const api = useContext(SurfaceStackContext);
  if (api === null) {
    throw new Error(
      'useSurfaceStack: SurfaceStackProvider missing — wrap with AppUiPortals'
    );
  }
  return api;
}

export function useSurfaceStackOptional(): SurfaceStackApi | null {
  return useContext(SurfaceStackContext);
}

export function useSurfaceStackHostFrame(): Accessor<PortalHostFrame> {
  return (
    useContext(SurfaceStackContext)?.frame ?? (() => ZERO_PORTAL_HOST_FRAME)
  );
}

export type SurfaceId = string | Accessor<string>;

function readId(id: SurfaceId): string {
  return typeof id === 'string' ? id : id();
}

export function useIsTopSurface(id: SurfaceId): Accessor<boolean> {
  const api = useContext(SurfaceStackContext);
  if (api === null) return () => false;
  return () => {
    const entries = api.snapshot();
    return entries[entries.length - 1]?.id === readId(id);
  };
}

type SurfaceStackSlotState = {
  readonly isTop: Accessor<boolean>;
  readonly zIndex: Accessor<number>;
};

function useSurfaceStackSlot(
  id: SurfaceId,
  visible: Accessor<boolean>
): SurfaceStackSlotState {
  const api = useSurfaceStackOptional();
  createSteadyRenderEffect(
    () => {
      if (!visible()) return undefined;
      if (api === null) {
        throw new Error(
          'useSurfaceStackSlot: SurfaceStackProvider missing — wrap with AppUiPortals'
        );
      }
      return { store: api.store, id: readId(id) };
    },
    (shown) => {
      if (shown === undefined) return undefined;
      shown.store.register(shown.id);
      return () => shown.store.unregister(shown.id);
    }
  );
  const isTop = useIsTopSurface(id);
  return {
    isTop: () => visible() && isTop(),
    zIndex: () => {
      if (api === null) return SURFACE_STACK_BASE;
      const entry = api.snapshot().find((e) => e.id === readId(id));
      return entry?.zIndex ?? SURFACE_STACK_BASE;
    },
  };
}

export type SurfaceStackSlotProps = {
  id: string;
  visible: boolean;
  children: JSX.Element;
};

/** Portal `children` into the stack host as an absolute-fill layer. */
export function SurfaceStackSlot(props: SurfaceStackSlotProps): JSX.Element {
  const api = useSurfaceStack();
  const slot = useSurfaceStackSlot(
    () => props.id,
    () => props.visible
  );
  return (
    <Show when={props.visible && api.host()}>
      {(host) => (
        <Portal mount={host()}>
          <div
            class={['box absolute inset-0', { boxNone: true }]}
            data-component="SurfaceStackLayer"
            data-surface={props.id}
            style={{ 'z-index': slot.zIndex(), contain: 'layout style' }}
          >
            {props.children}
          </div>
        </Portal>
      )}
    </Show>
  );
}
