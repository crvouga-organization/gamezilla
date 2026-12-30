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
  return { attach, status, live: () => status() === 'live' };
}

/**
 * Displays the live model when its first frame is ready. Supply an
 * illustration as children for loading and context loss.
 */
export function DinosaurModel(p: ModelProps): JSX.Element {
  const { label } = usePetSettings();
  const { attach, status, live } = useRenderer(p);

  return (
    <>
      <span
        data-dinosaur-root=""
        class={styles['model']}
        data-portrait={p.portrait ? 'true' : 'false'}
        data-scene={p.look.backdrop}
        data-motion={p.cue?.action ?? 'idle'}
        data-zoom={p.cue?.zoom ?? 1}
        data-renderer={live() ? '3d' : 'static'}
      >
        <canvas ref={attach} aria-hidden="true" />
        <Show when={!live()}>{p.children}</Show>
      </span>
      <Show when={!p.portrait && p.cue?.facing === undefined}>
        <span class={styles['hint']}>
          <span aria-hidden={live() ? 'false' : 'true'}>{label('drag')}</span>
          <span aria-hidden={live() ? 'true' : 'false'}>
            {status() === 'unavailable' || status() === 'unsupported'
              ? label('unavailable')
              : label('tap')}
          </span>
        </span>
      </Show>
    </>
  );
}

/**
 * Draws one still frame for a visible portrait on capable devices. Keeps the
 * supplied fallback until the frame is painted.
 */
export function DinosaurThumbnail(props: {
  look: DinosaurParts;
  children: JSX.Element;
}): JSX.Element {
  const [canvas, attach] = createSignal<HTMLCanvasElement>();
  const [painted, show] = createSignal(false);
  const { visibility, loadDisplay } = usePetSettings();
  const enabled = useContext(Preview3D);
  createEffect(
    () => ({
      canvas: enabled() ? canvas() : undefined,
      look: { ...props.look },
    }),
    ({ canvas: node, look }) => {
      const host = node?.ownerDocument.defaultView;
      show(false);
      if (
        !node ||
        !host ||
        quality(host.navigator) !== 'full' ||
        typeof WebGL2RenderingContext === 'undefined'
      )
        return;
      let active = true;
      const stillMounted = () => active;
      const cancel = whenVisible(
        node,
        () => {
          void loadDisplay()
            .then(async ({ thumbnail }) => {
              if (!active) return;
              const drawn = await thumbnail(node, look, stillMounted);
              if (stillMounted()) show(drawn);
            })
            .catch(() => {
              if (active) show(false);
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
    >
      <canvas ref={attach} aria-hidden="true" width={136} height={136} />
      <Show when={!painted()}>{props.children}</Show>
    </span>
  );
}
