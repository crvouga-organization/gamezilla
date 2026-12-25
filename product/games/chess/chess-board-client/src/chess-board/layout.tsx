import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import styles from './layout.module.css';

/** Default match sizing stays intrinsic; square wells reserve guidance first. */
export function ChessBoardLayout(props: {
  readonly guidancePlacement?: 'before' | 'after' | undefined;
  readonly fitSquare?: boolean | undefined;
  readonly guidance: JSX.Element;
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <Show
      when={props.fitSquare}
      fallback={
        <Section purpose="sequence">
          <Show when={props.guidancePlacement !== 'after'}>
            {props.guidance}
          </Show>
          {props.children}
          <Show when={props.guidancePlacement === 'after'}>
            {props.guidance}
          </Show>
        </Section>
      }
    >
      <div class={styles['square']} data-component="ChessBoardLayout">
        <Section purpose="sequence">{props.guidance}</Section>
        <div class={styles['available']}>
          <div class={styles['fitted']}>{props.children}</div>
        </div>
      </div>
    </Show>
  );
}

export function ChessEvaluation(props: {
  readonly label: string;
  readonly score: number;
  readonly mate: number | null;
  readonly children: JSX.Element;
}): JSX.Element {
  const share = () =>
    props.mate === null
      ? 50 + 50 * Math.tanh(props.score / 400)
      : props.mate > 0
        ? 100
        : 0;
  return (
    <div class={styles['analysis']} data-component="ChessEvaluation">
      <div class={styles['scale']} role="img" aria-label={props.label}>
        <div class={styles['white']} style={{ height: `${share()}%` }} />
      </div>
      <Section purpose="actions">{props.children}</Section>
    </div>
  );
}
