import {
  animate,
  type Preference,
  quality,
  type Snapshot,
  type Visibility,
  whenVisible,
} from './motion';

export type { Snapshot } from './motion';
export { quality } from './motion';
export type { Activity, Encounter, Performance } from './performance';
export { performanceFrame } from './performance';

export type View = { preference: Preference };
export type Status =
  | 'loading'
  | 'live'
  | 'flat'
  | 'unavailable'
  | 'unsupported';

export type DisplayLoader = () => Promise<typeof import('./display')>;

export function createDisplayLoader(
  deferredModule: (load: DisplayLoader) => { load: DisplayLoader } = (
    load
  ) => ({ load })
): DisplayLoader {
  return deferredModule(() => import('./display')).load;
}

export const loadDisplay = createDisplayLoader();

type Player = ReturnType<typeof animate>;
function prepare(node: HTMLCanvasElement, p: RenderOptions) {
  const host = node.ownerDocument.defaultView;
  const tier = host && quality(host.navigator, p.view?.preference);
  if (
    !tier ||
    tier === 'flat' ||
    typeof WebGL2RenderingContext === 'undefined'
  ) {
    return tier === 'flat' ? 'flat' : 'unsupported';
  }
  const light = tier === 'light';
  const small = p.portrait === true || p.paired === true;
  const side = small ? (light ? 224 : 320) : light ? 320 : 480;
  node.width = side;
  node.height = side;
  return tier;
}
function connect(
  node: HTMLCanvasElement,
  p: RenderOptions,
  update: (status: Status, player?: Player) => void
) {
  const tier = prepare(node, p);
  if (tier === 'flat' || tier === 'unsupported') {
    update(tier);
    return;
  }
  let active = true;
  let current: Player | undefined;
  const stop = () => {
    active = false;
    current?.dispose();
    current = undefined;
  };
  const lost = () => {
    if (!active) return;
    stop();
    update('unavailable');
  };
  update('loading');
  node.addEventListener('webglcontextlost', lost, { once: true });
  const cancel = whenVisible(
    node,
    () => {
      void (p.loadDisplay ?? loadDisplay)()
        .then(({ display }) => {
          if (!active) return;
          const stage = display(node, !!p.portrait, tier, () => {
            if (active) update('live', current);
          });
          if (!stage) {
            stop();
            update('unsupported');
            return;
          }
          current = animate(
            node,
            stage,
            p.portrait ? 'profile' : 'studio',
            p.visibility
          );
          update('loading', current);
        })
        .catch(lost);
    },
    p.visibility
  );
  return () => {
    cancel();
    node.removeEventListener('webglcontextlost', lost);
    stop();
  };
}

export type RenderOptions = {
  loadDisplay?: DisplayLoader | undefined;
  visibility?: Visibility | undefined;
  portrait?: boolean;
  paired?: boolean;
  view?: View | undefined;
};

export function mountDinosaur(
  canvas: HTMLCanvasElement,
  options: RenderOptions = {},
  onStatus?: (status: Status) => void
) {
  let previous: Status | undefined;
  let latest: Snapshot | undefined;
  let player: Player | undefined;
  let disposed = false;
  const draw = () => {
    if (!latest || !player || disposed) return;
    try {
      player.update(latest);
    } catch {
      canvas.dispatchEvent(new Event('webglcontextlost'));
    }
  };
  const disconnect = connect(canvas, options, (status, next) => {
    const changed = next !== player;
    player = next;
    if (previous !== status) {
      previous = status;
      onStatus?.(status);
    }
    if (changed) draw();
  });
  return {
    update(state: Snapshot) {
      if (disposed) return;
      latest = state;
      draw();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      latest = undefined;
      player = undefined;
      disconnect?.();
    },
  };
}
