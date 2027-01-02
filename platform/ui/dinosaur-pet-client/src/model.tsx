import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createEffect,
  createMemo,
  createSignal,
  Show,
  useContext,
} from 'solid-js';
import type { DinosaurParts } from './catalog';
import { quality, whenVisible } from './motion';
import { idle, type Performance } from './performance';
import styles from './pet.module.css';
import { mountDinosaur, type Status, type View } from './renderer';
import { usePetSettings } from './settings';

export const Preview3D = createContext<Accessor<boolean>>(() => true);

type ModelProps = {
  look: DinosaurParts;
  portrait: boolean;
  cue?: Performance | undefined;
  onReady?: ((ready: boolean) => void) | undefined;
  view?: View | undefined;
  onStatus?: ((status: Status) => void) | undefined;
  happy: boolean;
  children: JSX.Element;
};
function useRenderer(p: ModelProps) {
  const [canvas, attach] = createSignal<HTMLCanvasElement>();
  const [player, ready] = createSignal<ReturnType<typeof mountDinosaur>>();
  const [status, setStatus] = createSignal<Status>('loading');
  const { reducedMotion: motion, visibility, loadDisplay } = usePetSettings();
  const appearance = createMemo(() => ({ ...p.look }));
  const paired = createMemo(() => p.cue?.facing !== undefined);
  createEffect(
    () => ({ value: status(), notify: p.onReady, report: p.onStatus }),
    ({ value, notify, report }) => {
      notify?.(value === 'live');
      report?.(value);
    }
  );
  createEffect(
    () => ({
      node: canvas(),
      visibility,
      loadDisplay,
      view: p.view,
      portrait: p.portrait,
      paired: paired(),
    }),
    ({ node, ...options }) => {
      if (!node) return;
      const model = mountDinosaur(node, options, setStatus);
      ready(model);
      return model.dispose;
    }
  );
  createEffect(
    () => ({
      model: player(),
      look: appearance(),
      cue: p.cue ?? idle,
      happy: p.happy,
      reduce:
        motion?.() ??
        canvas()?.ownerDocument.defaultView?.matchMedia(
          '(prefers-reduced-motion: reduce)'
        ).matches ??
        false,
    }),
    ({ model, ...state }) => model?.update(state)
  );
  return {
    attach,
    live: () => status() === 'live',
    loading: () => status() === 'loading',
  };
}

/**
 * Displays the live model when its first frame is ready. Supply an
 * illustration as children for a slow load and context loss: a quick load
 * goes straight from the plain plate to the model.
 */
export function DinosaurModel(p: ModelProps): JSX.Element {
  const { attach, live, loading } = useRenderer(p);
  return (
    <span
      data-dinosaur-root=""
      class={styles['model']}
      data-portrait={p.portrait ? 'true' : 'false'}
      data-scene={p.look.backdrop}
      data-motion={p.cue?.action ?? 'idle'}
      data-zoom={p.cue?.zoom ?? 1}
      data-renderer={live() ? '3d' : 'static'}
      data-arriving={loading() ? 'drawing' : undefined}
    >
      <canvas ref={attach} aria-hidden="true" />
      <Show when={!live()}>{p.children}</Show>
    </span>
  );
}

/**
 * Draws one still frame for a visible portrait on capable devices. Keeps the
 * plate plain while that frame is on its way, and shows the supplied fallback
 * when it is slow or cannot come.
 */
export function DinosaurThumbnail(props: {
  look: DinosaurParts;
  children: JSX.Element;
}): JSX.Element {
  const [canvas, attach] = createSignal<HTMLCanvasElement>();
  const [painted, show] = createSignal(false);
  const [arriving, setArriving] = createSignal<'offscreen' | 'drawing'>();
  const settle = (drawn: boolean) => {
    show(drawn);
    setArriving(undefined);
  };
  const { visibility, loadDisplay } = usePetSettings();
  const enabled = useContext(Preview3D);
  createEffect(
    () => ({
      canvas: enabled() ? canvas() : undefined,
      look: { ...props.look },
    }),
    ({ canvas: node, look }) => {
      const host = node?.ownerDocument.defaultView;
      if (
        !node ||
        !host ||
        quality(host.navigator) !== 'full' ||
        typeof WebGL2RenderingContext === 'undefined'
      ) {
        settle(false);
        return;
      }
      setArriving('offscreen');
      let active = true;
      const stillMounted = () => active;
      const cancel = whenVisible(
        node,
        () => {
          setArriving('drawing');
          void loadDisplay()
            .then(async ({ thumbnail }) => {
              if (!active) return;
              const drawn = await thumbnail(node, look, stillMounted);
              if (stillMounted()) settle(drawn);
            })
            .catch(() => {
              if (active) settle(false);
            });
        },
        visibility
      );
      return () => {
        active = false;
        cancel();
      };
    }
  );
  return (
    <span
      data-dinosaur-root=""
      class={styles['model']}
      data-portrait="true"
      data-renderer={painted() ? 'still' : 'static'}
      data-arriving={arriving()}
    >
      <canvas ref={attach} aria-hidden="true" width={136} height={136} />
      <Show when={!painted()}>{props.children}</Show>
    </span>
  );
}
