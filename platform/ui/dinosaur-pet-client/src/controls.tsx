import type { JSX } from '@solidjs/web';
import { createSignal, createUniqueId, For, Show } from 'solid-js';
import type { DinosaurParts, Features } from './catalog';
import type { Activity, Performance } from './performance';
import { isAtDefaultView } from './performance';
import styles from './pet.module.css';
import type { Status, View } from './renderer';
import { usePetSettings } from './settings';

export function usePerformance() {
  const [cue, set] = createSignal<Performance>({ action: 'idle' });
  const play = (action: Activity) =>
    set((last) => ({ ...last, action, turn: (last.turn ?? 0) + 1 }));
  const zoom = (amount: number) =>
    set((last) => ({
      ...last,
      zoom: Math.min(
        1.7,
        Math.max(0.8, Number(((last.zoom ?? 1) + amount).toFixed(1)))
      ),
    }));
  const reset = () =>
    set((last) => ({ action: 'idle', turn: (last.turn ?? 0) + 1 }));
  return { cue, play, zoom, reset };
}
type ControlProps = {
  director: ReturnType<typeof usePerformance>;
  status: Status;
  change: (view: View) => void;
};

function ZoomControls(p: ControlProps): JSX.Element {
  const { label } = usePetSettings();
  const zoom = () => Math.round((p.director.cue().zoom ?? 1) * 100);
  return (
    <>
      <button
        type="button"
        class={styles['button']}
        aria-label={label('zoomOut')}
        data-testid="pet-zoom-out"
        disabled={zoom() <= 80}
        onClick={() => p.director.zoom(-0.2)}
      >
        <span class={styles['move']}>−</span>
      </button>
      <button
        type="button"
        class={styles['button']}
        data-testid="pet-reset-view"
        aria-label={label('resetView') + ' · ' + String(zoom()) + '%'}
        disabled={isAtDefaultView(p.director.cue())}
        onClick={() => p.director.reset()}
      >
        <span class={styles['move']}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16">
            <path
              d="M2 2v5h5M2 7a6 6 0 1 1 1 5"
              fill="none"
              stroke="currentColor"
              stroke-width="1.6"
            />
          </svg>{' '}
          {zoom()}%
        </span>
      </button>
      <button
        type="button"
        class={styles['button']}
        aria-label={label('zoomIn')}
        data-testid="pet-zoom-in"
        disabled={zoom() >= 170}
        onClick={() => p.director.zoom(0.2)}
      >
        <span class={styles['move']}>+</span>
      </button>
    </>
  );
}

function Poses(p: ControlProps): JSX.Element {
  const { reducedMotion: reduced, label } = usePetSettings();
  const activities = () =>
    [
      ['wave', label('wave')],
      ['walk', label('walk')],
      ['play', label('play')],
      ['dance', label('dance')],
      ['rest', label('rest')],
      ['celebrate', label('celebrate')],
    ] as const;
  return (
    <>
      <For each={activities()}>
        {([key, label]) => (
          <button
            type="button"
            class={styles['button']}
            aria-label={label}
            data-testid={'pet-motion-' + key}
            aria-pressed={
              p.status !== 'live' || reduced?.()
                ? p.director.cue().action === key
                  ? 'true'
                  : 'false'
                : undefined
            }
            onClick={() => p.director.play(key)}
          >
            <span class={styles['move']}>{label}</span>
          </button>
        )}
      </For>
    </>
  );
}

function Chevron(): JSX.Element {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16">
      <path
        d="m3 5 5 5 5-5"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
      />
    </svg>
  );
}
/**
 * Controls the current pose and zoom. Reports a request to switch views or
 * retry 3D when the renderer supports it.
 */
export function MotionControls(p: ControlProps): JSX.Element {
  const { label } = usePetSettings();
  const [open, expand] = createSignal(false);
  const id = createUniqueId();
  const flat = () => p.status === 'flat' || p.status === 'unavailable';
  return (
    <>
      <div class={styles['camera']}>
        <span class={styles['title']}>{label('poses')}</span>
        <div class={styles['disclosure']}>
          <button
            type="button"
            class={styles['button']}
            data-testid="pet-poses"
            aria-controls={id}
            aria-expanded={open() ? 'true' : 'false'}
            onClick={() => expand(!open())}
          >
            <span class={styles['move']}>
              {label('poses')} <Chevron />
            </span>
          </button>
        </div>
        <Show
          when={p.status !== 'unsupported'}
          fallback={<span class={styles['mode']}>{label('preview')}</span>}
        >
          <button
            type="button"
            class={styles['button']}
            data-testid="pet-mode"
            onClick={() => p.change({ preference: flat() ? 'retry' : 'flat' })}
          >
            <span class={styles['move']}>
              {flat() ? label('retry') : label('flat')}
            </span>
          </button>
        </Show>
      </div>
      <div
        id={id}
        class={styles['actions']}
        data-open={open() ? 'true' : 'false'}
      >
        <Poses {...p} />
        <ZoomControls {...p} />
      </div>
    </>
  );
}

function useControls() {
  const { label } = usePetSettings();
  return () =>
    [
      ['headSize', label('headSize')],
      ['build', label('build')],
      ['eyeGap', label('eyeGap')],
      ['eyeSize', label('eyeSize')],
      ['eyeHeight', label('eyeHeight')],
      ['eyeTilt', label('eyeTilt')],
      ['browAngle', label('browAngle')],
      ['browHeight', label('browHeight')],
      ['snoutWidth', label('snoutWidth')],
      ['snoutHeight', label('snoutHeight')],
      ['snoutLength', label('snoutLength')],
      ['hornSize', label('hornSize')],
      ['crestSize', label('crestSize')],
      ['tailLength', label('tailLength')],
    ] as const;
}
/**
 * Edits one shape slider at a time. Each change returns the complete look and
 * preserves the other feature values.
 */
export function FineTune(props: {
  look: DinosaurParts;
  disabled?: boolean | undefined;
  change: (look: DinosaurParts) => void;
}): JSX.Element {
  const fields = useControls();
  const update = (key: keyof Features, value: number) =>
    props.change({
      ...props.look,
      features: { ...props.look.features, [key]: value },
    });
  const horns = () =>
    props.look.hat === 'horns' ||
    ['triceratops', 'raptor', 'dragon'].includes(props.look.species);
  return (
    <div class={styles['tuning']}>
      <For
        each={fields().filter(([key]) => key !== 'hornSize' || horns())}
        keyed={([key]) => key}
      >
        {(field) => {
          const key = () => field()[0];
          const label = () => field()[1];
          return (
            <label class={styles['adjust']}>
              <span>
                {label()}
                <span aria-hidden="true">
                  {props.look.features?.[key()] ?? 0}
                </span>
              </span>
              <input
                type="range"
                disabled={props.disabled}
                min="-4"
                max="4"
                step="1"
                aria-label={label()}
                data-testid={'pet-shape-' + key()}
                value={props.look.features?.[key()] ?? 0}
                onInput={(e) => update(key(), e.currentTarget.valueAsNumber)}
              />
            </label>
          );
        }}
      </For>
    </div>
  );
}
