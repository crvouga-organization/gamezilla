import { createSteadyEffect } from '@platform/clock-client/steady';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { createContext, createSignal, Show, useContext } from 'solid-js';
import { useDrawingTurn } from '../screen-slot';
import styles from './preview-thumbnail.module.css';

type SetPreviewLabel = (label: string | undefined) => void;
const PreviewLabel = createContext<SetPreviewLabel | null>(null);

export function usePreviewLabel(label: () => string): void {
  const setLabel = useContext(PreviewLabel);
  if (setLabel === null) return;
  createSteadyEffect(label, (value) => {
    setLabel(value);
    return () => setLabel(undefined);
  });
}

type PreviewThumbnailSize = 'md' | 'lg' | 'xl' | 'fill';

export type PreviewThumbnailProps = {
  /**
   * A picture of the thing (a puzzle's board preview, an icon): drawn at a
   * reader's size and shrunk to fit, so its proportions and its lines keep
   * their weight. Never interactive: it is inert and hidden from assistive
   * technology. Boards with named marks can supply a short text alternative.
   */
  children: JSX.Element;
  onLabel?: SetPreviewLabel | undefined;
  /** Defaults to `lg`. */
  size?: PreviewThumbnailSize | undefined;
  /**
   * A collection (a pack): a second sheet drawn behind the first, so a set
   * reads apart from one item at a glance, not by its label alone.
   */
  stacked?: boolean | undefined;
  dataSet?: ComponentDataSet | undefined;
};

/**
 * `PreviewThumbnail` -- a small, square picture of what a row opens: the
 * well tone inside the control radius, its content drawn four times larger
 * and scaled down to fit, centred, and clipped to the square.
 */
export function PreviewThumbnail(props: PreviewThumbnailProps): JSX.Element {
  const [label, setLabel] = createSignal<string>();
  const publish: SetPreviewLabel = (name) => {
    setLabel(name);
    props.onLabel?.(name);
  };
  return (
    <span
      class={styles['thumbnail']}
      data-size={props.size ?? 'lg'}
      data-stacked={String(props.stacked === true)}
      aria-hidden={label() ? undefined : 'true'}
      role={label() ? 'img' : undefined}
      aria-label={label()}
      {...dataAttrs({ component: 'PreviewThumbnail', ...props.dataSet })}
    >
      <span class={styles['frame']} inert>
        <span class={styles['content']}>
          <PreviewLabel value={publish}>{props.children}</PreviewLabel>
        </span>
      </span>
    </span>
  );
}

/**
 * A board inside a `PreviewThumbnail`. A screen's boards are drawn out of
 * sight one at a time, then appear together rather than one by one.
 */
export function PreviewDrawing(props: { children: JSX.Element }): JSX.Element {
  const turn = useDrawingTurn();
  return (
    <span class={styles['drawing']} data-shown={String(turn.show())}>
      <Show when={turn.draw()}>{props.children}</Show>
    </span>
  );
}
