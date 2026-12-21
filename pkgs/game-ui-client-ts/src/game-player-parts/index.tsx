import { Badge } from '@pkgs/ui-root-client-ts/badge';
import { DoorOpenIcon, RefreshCwIcon } from '@pkgs/ui-root-client-ts/icons';
import { SwapText } from '@pkgs/ui-root-client-ts/text';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import styles from '../game-ui.module.css';

export type GameSeatStat = { label: string; value: string };

type GamePlayerStateKind = 'out' | 'reconnecting';

export type GamePlayerState = {
  kind: GamePlayerStateKind;
  label: JSX.Element;
};

/**
 * The state as a tag with its glyph: a door and the neutral wash when out,
 * the turning arrows and the warning wash while reconnecting.
 */
export function GamePlayerStateBadge(props: {
  state: GamePlayerState;
}): JSX.Element {
  return (
    <Badge
      label={props.state.label}
      intent={props.state.kind === 'reconnecting' ? 'warning' : 'neutral'}
      icon={props.state.kind === 'reconnecting' ? RefreshCwIcon : DoorOpenIcon}
      size="sm"
      dataSet={{ component: 'GamePlayerState', state: props.state.kind }}
    />
  );
}

/**
 * The seat's figure at the far edge: the label in the caption style over the
 * value in the `stat` style, in reading order.
 */
export function GameSeatStatValue(props: {
  stat: GameSeatStat;
  /** Ink of the soft tint when the seat is the active one. */
  active: boolean;
}): JSX.Element {
  return (
    <span
      class="box shrink-0 items-end min-w-0"
      {...dataAttrs({ component: 'GameSeatStat', value: props.stat.value })}
    >
      <span
        class={[
          'text textCaption whitespace-nowrap',
          { 'text-on-primary-soft': props.active },
        ]}
      >
        {props.stat.label}
      </span>
      <span
        class={[
          'text textStat textNumeral whitespace-nowrap self-stretch text-end',
          { 'text-on-primary-soft': props.active },
        ]}
      >
        <SwapText>{props.stat.value}</SwapText>
      </span>
    </span>
  );
}

/**
 * A seat's figure on one line, its label before its value (`Wins 3`), for
 * a compact chip whose width belongs to the player's name. The value is a
 * size up in the body ink, so a score reads from across the table, and the
 * line keeps its height.
 */
export function GameSeatStatInline(props: {
  stat: GameSeatStat;
  /** Ink of the soft tint when the seat is the active one. */
  active: boolean;
}): JSX.Element {
  return (
    <span
      class={[
        'text textCaption whitespace-nowrap',
        { 'text-on-primary-soft': props.active },
      ]}
      {...dataAttrs({ component: 'GameSeatStat', value: props.stat.value })}
    >
      {props.stat.label}{' '}
      <span
        class={[
          'textNumeral',
          styles['seatStatGlance'],
          { 'text-text': !props.active },
        ]}
      >
        {props.stat.value}
      </span>
    </span>
  );
}

/**
 * Whether a seat's holder is ready, as a status dot and its word in the
 * caption style (`Ready`, `Getting ready`) — not a tag, so a seat's row
 * keeps one tag style for its facts. The dot is the success color when
 * ready and the quiet outline color while getting ready; the word always
 * says it, never the color alone.
 */
