import { dataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { ScreenMeasure } from '../screen-base-types';
import styles from '../screen-layouts.module.css';
import { useLayoutMode } from '../use-layout-mode';
import { useScreenMeasure } from '../use-screen-measure';

/**
 * Shared measure and section rhythm for routed screen bodies and footers.
 * Capped and centered on compact hosts; on desktop only `prose` stays capped
 * and centered, and every other measure fills the frame
 * ({@link useScreenMeasure}).
 */
export function ScreenColumn(props: {
  children: JSX.Element;
  width?: ScreenMeasure | undefined;
}): JSX.Element {
  const measure = useScreenMeasure(() => props.width ?? 'prose');
  return (
    <div
      class={[
        styles['column'],
        { 'mx-auto': measure().centered, grow: props.width === 'full' },
      ]}
      style={{ 'max-width': measure().maxWidth }}
      {...dataAttrs({ component: 'ScreenColumn' })}
    >
      {props.children}
    </div>
  );
}

/**
 * `ScreenFooter` -- the one place for a screen's main command, whatever
 * frame draws the screen. Phones pin it under the scrolling content, where
 * the thumb is; wide layouts show it directly after the content, so it never
 * sits alone at the foot of a tall window.
 */
export function ScreenFooter(props: {
  /** The content's measure, so the command lines up with it. */
  measure: ScreenMeasure | undefined;
  /** Nothing else keeps the command clear of the home indicator. */
  safeBottom: boolean;
  children: JSX.Element;
}): JSX.Element {
  const mode = useLayoutMode();
  const measure = useScreenMeasure(() => props.measure);
  return (
    <Show
      when={mode() === 'wide'}
      fallback={
        <div
          class={['box bg-transparent', { safeBottom: props.safeBottom }]}
          data-component="ScreenFooter"
        >
          <div class="box pageInset py-3">{props.children}</div>
        </div>
      }
    >
      <div
        class={[
          'box pt-3 mt-3',
          {
            'w-full': props.measure !== undefined,
            'mx-auto': measure().centered,
          },
        ]}
        style={{ 'max-width': measure().maxWidth }}
        data-component="ScreenFooter"
      >
        {props.children}
      </div>
    </Show>
  );
}
