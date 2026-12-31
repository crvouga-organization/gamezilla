import { Trans } from '@platform/lingui-solid-client/macro';
import { Icon } from '@platform/ui-client/icon';
import { ChevronRightIcon } from '@platform/ui-client/icons';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import type { ChessBoardProps } from '@product/chess-board-shared/chess-board-types';

import type { JSX } from '@solidjs/web';
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from '@ui-sdk/solid/collapsible';
import { Match, Show, Switch } from 'solid-js';
import type { BoardController } from '../chess-board-controller';
import styles from './chess-board.module.css';

function PositionLine(props: {
  readonly props: ChessBoardProps;
  readonly ctrl: BoardController;
}): JSX.Element {
  const game = () => props.ctrl.model.game();
  return (
    <Narrative purpose="annotation">
      <Show
        when={props.props.orientation === 'black'}
        fallback={<Trans>White pieces at the bottom.</Trans>}
      >
        <Trans>Black pieces at the bottom.</Trans>
      </Show>{' '}
      <Switch>
        <Match when={game().isCheckmate}>
          <Show
            when={game().turn === 'w'}
            fallback={<Trans>Black is checkmated.</Trans>}
          >
            <Trans>White is checkmated.</Trans>
          </Show>
        </Match>
        <Match when={game().isStalemate}>
          <Show
            when={game().turn === 'w'}
            fallback={<Trans>Black is stalemated.</Trans>}
          >
            <Trans>White is stalemated.</Trans>
          </Show>
        </Match>
        <Match when={game().inCheck}>
          <Show
            when={game().turn === 'w'}
            fallback={<Trans>Black is in check.</Trans>}
          >
            <Trans>White is in check.</Trans>
          </Show>
        </Match>
      </Switch>
    </Narrative>
  );
}

function KeyboardHelp(props: { drawing: boolean }): JSX.Element {
  return (
    <Collapsible>
      <CollapsibleTrigger
        class={`text textCaption ${styles['keyboardTrigger']}`}
      >
        <span class={styles['keyboardChevron']} aria-hidden="true">
          <Icon icon={ChevronRightIcon} size="sm" tone="inherit" />
        </span>
        <span>
          <Trans>Keyboard controls</Trans>
        </span>
      </CollapsibleTrigger>
      <CollapsiblePanel hiddenUntilFound>
        <Narrative purpose="metadata">
          <Trans>Arrows to move, Enter to choose, Escape to cancel.</Trans>
          <Show when={props.drawing}>
            {' '}
            <Trans>
              Press M on two squares for an arrow or twice on one square for a
              circle. On touch screens, hold a square to mark it or hold and
              drag to draw.
            </Trans>
          </Show>
        </Narrative>
      </CollapsiblePanel>
    </Collapsible>
  );
}

/**
 * Board orientation, check and keyboard affordances in words: read aloud, and
 * drawn over the board's foot only while the keyboard is in them.
 */
export function ChessBoardGuidance(props: {
  readonly props: ChessBoardProps;
  readonly ctrl: BoardController;
}): JSX.Element {
  const game = () => props.ctrl.model.game();
  const full = (): boolean => props.props.guidanceDetail !== 'keyboard';
  const gutter = (): boolean =>
    full() &&
    props.props.showCoordinates === true &&
    props.props.coordinatePlacement === 'outside-start';
  const hideKeyboardRow = (): boolean =>
    props.props.interactive === false ||
    (props.ctrl.boardPx() > 0 && !props.ctrl.model.interaction().interactive);
  return (
    <div
      class={`box gap-ui-xs ${styles['guidance']}`}
      data-board-guidance=""
      data-gutter={gutter() ? 'start' : undefined}
    >
      <Show when={full()}>
        <PositionLine props={props.props} ctrl={props.ctrl} />
      </Show>
      <div
        class={[
          `box flex-row flex-wrap items-baseline gap-2 ${styles['guidanceRow']}`,
          {
            invisible: hideKeyboardRow(),
            'px-ui-lg': !full(),
          },
        ]}
        aria-hidden={hideKeyboardRow() ? 'true' : 'false'}
        inert={hideKeyboardRow()}
      >
        <Show
          when={!(game().isCheckmate || game().isStalemate)}
          fallback={
            <Show when={full()}>
              <Narrative purpose="metadata">
                <Trans>Final position.</Trans>
              </Narrative>
            </Show>
          }
        >
          <Show when={full()}>
            <Narrative purpose="metadata">
              <Trans>Tap a piece, then a square.</Trans>
            </Narrative>
          </Show>
          <KeyboardHelp drawing={props.props.enableUserArrows === true} />
        </Show>
      </div>
    </div>
  );
}
