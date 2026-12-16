import {
  useThemeLayout,
  useUiCue,
} from '@pkgs/ui-root-client-ts/theme-context';
import { ariaBoolean } from '@pkgs/ui-root-shared-ts/aria-boolean';
import type { JSX } from '@solidjs/web';
import { Button as SdkButton } from '@ui-sdk/solid/button';
import { children, Show } from 'solid-js';
import { GameDisclosure } from '../game-disclosure';
import type { CardTableAction, CardTableCard, CardTableProps } from './index';

type HeartsControls = NonNullable<CardTableProps['hearts']>;

/** On a short, narrow phone the passing hand is the primary task. Keep
 * the full player table available through the existing disclosure, and
 * show it directly as soon as tricks begin or more space is available. */
export function CardTableContext(props: {
  passing: boolean;
  summary: string | undefined;
  testId: string;
  children: JSX.Element;
}): JSX.Element {
  const theme = useThemeLayout();
  const content = children(() => props.children);
  const compact = () =>
    props.passing &&
    props.summary !== undefined &&
    theme.layout().width <= 360 &&
    theme.layout().height <= 640;
  return (
    <Show when={compact()} fallback={content()}>
      <GameDisclosure
        title={props.summary}
        rule={false}
        dataSet={{ testid: `${props.testId}-table-toggle` }}
      >
        {content()}
      </GameDisclosure>
    </Show>
  );
}

export function ConfirmSlot(props: { action: CardTableAction }) {
  return (
    <SdkButton
      type="button"
      data-confirm-slot=""
      aria-description={props.action.status}
      title={props.action.status}
      data-testid={props.action.testId}
      aria-label={props.action.label}
      disabled={!props.action.enabled}
      onClick={props.action.onActivate}
    >
      {props.action.enabled ? '✓' : null}
    </SdkButton>
  );
}

export function Pile(props: { hearts: HeartsControls }) {
  const cue = useUiCue();
  return (
    <Show when={props.hearts.pile}>
      {(pile) => (
        <SdkButton
          type="button"
          data-trick-pile=""
          aria-label={pile().label}
          title={pile().label}
          aria-expanded={ariaBoolean(pile().open)}
          onClick={() => {
            cue(pile().open ? 'cancel' : 'choose');
            pile().toggle();
          }}
        >
          {pile().open ? '↩' : pile().count}
        </SdkButton>
      )}
    </Show>
  );
}

export function TrickStep(props: {
  complete: boolean;
  hearts: HeartsControls | undefined;
}) {
  const cue = useUiCue();
  return (
    <Show
      when={
        (props.hearts?.pile?.open === true ||
          (props.complete && !props.hearts?.confirm?.enabled)) &&
        props.hearts?.pile
      }
    >
      {(pile) => (
        <SdkButton
          type="button"
          data-trick-step=""
          aria-label={
            pile().open
              ? pile().stepLabel
              : pile().label + ' · ' + String(pile().count)
          }
          title={pile().open ? pile().stepLabel : pile().label}
          onClick={() => {
            cue('choose');
            if (pile().open) pile().step();
            else pile().toggle();
          }}
        />
      )}
    </Show>
  );
}

const PASS_CHEVRON: Readonly<
  Record<'left' | 'right' | 'across' | 'hold', string>
> = {
  left: '←',
  right: '→',
  across: '↔',
  hold: '✓',
};

export function PassDirectionMark(props: {
  readonly direction: 'left' | 'right' | 'across' | 'hold' | undefined;
  readonly class: string | undefined;
}): JSX.Element {
  return (
    <Show when={props.direction}>
      {(direction) => (
        <span
          class={props.class}
          data-direction={direction()}
          aria-hidden="true"
        >
          {PASS_CHEVRON[direction()]}
        </span>
      )}
    </Show>
  );
}

export function PassReturnButton(props: {
  card: CardTableCard;
  table: CardTableProps;
}): JSX.Element {
  const cue = useUiCue();
  return (
    <Show
      when={
        props.table.action && !props.table.action.pending && props.table.hearts
      }
    >
      {(controls) => (
        <SdkButton
          type="button"
          data-return-card=""
          aria-label={controls().remove(props.card.label)}
          onClick={() => {
            cue('cancel');
            props.table.onCard(props.card.id);
          }}
        />
      )}
    </Show>
  );
}

export function HeartsBrokenBadge(props: {
  readonly broken: HeartsControls['broken'];
  readonly class: string | undefined;
  readonly testId: string;
}): JSX.Element {
  return (
    <Show when={props.broken}>
      {(broken) => (
        <Show when={broken().active}>
          <span
            class={props.class}
            data-hearts-broken={broken().pulse ? 'pulse' : 'active'}
            data-testid={`${props.testId}-hearts-broken`}
            role="status"
            aria-label={broken().label}
            title={broken().label}
          >
            <span aria-hidden="true">♥</span>
          </span>
        </Show>
      )}
    </Show>
  );
}
