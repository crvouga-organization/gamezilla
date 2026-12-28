import { Trans } from '@platform/lingui-solid-client/macro';
import {
  Status,
  Supplement,
} from '@platform/ui-semantic-client/semantic-status';

import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import type { FramePlaySeat } from './game-frame-view-types';

export function PrivateSetupReadiness(props: {
  readonly testId: string;
  readonly ready: boolean;
}): JSX.Element {
  return (
    <Status
      subject="participant"
      dataSet={{ testid: props.testId }}
      meaning={props.ready ? 'success' : 'neutral'}
      label={
        props.ready ? (
          <Trans>Ready</Trans>
        ) : (
          <>
            <Trans>Setup</Trans>
            <Supplement purpose="description">
              {' — '}
              <Trans>Getting ready</Trans>
            </Supplement>
          </>
        )
      }
    />
  );
}

/**
 * The seat's public facts as tags: the game's own facts first, which stand
 * all game, then what comes and goes after them: a stand-in bot playing it,
 * and whether it has made its secret choice (never what).
 */
export function PlaySeatTags(props: {
  readonly seat: FramePlaySeat;
}): JSX.Element {
  return (
    <>
      <For each={props.seat.facts}>
        {(fact) => <Status meaning="neutral" label={fact} />}
      </For>
      <Show when={props.seat.standIn}>
        <Status
          subject="seat-event"
          meaning="warning"
          label={<Trans>Stand-in bot</Trans>}
          dataSet={{ testid: `game-session-${props.seat.side}-stand-in` }}
        />
      </Show>
      <Show when={props.seat.privateSetup}>
        <PrivateSetupReadiness
          testId={`game-session-${props.seat.side}-${props.seat.committed ? 'committed' : 'setup'}`}
          ready={props.seat.committed}
        />
      </Show>
      <Show when={!props.seat.privateSetup && props.seat.committed}>
        <Status
          subject="seat-event"
          meaning="success"
          label={<Trans>Chosen</Trans>}
          dataSet={{ testid: `game-session-${props.seat.side}-committed` }}
        />
      </Show>
      <Show when={!props.seat.privateSetup && props.seat.choosing}>
        <Status meaning="neutral" label={<Trans>Choosing</Trans>} />
      </Show>
    </>
  );
}

/**
 * A chip's tags, worded as on every seat (`Chosen`, `Choosing`). A seat
 * that is away or out says that (the chip's own state) and nothing of its
 * secret choice. The person's own seat is told by `OwnSeatMark` after its
 * name, never by a tag that a narrow chip may hide, and leaves out the
 * game's facts of it (their rack is in view under the seats).
 */
export function ChipSeatTags(props: {
  readonly seat: FramePlaySeat;
  readonly own: boolean;
}): JSX.Element {
  const shown = (): FramePlaySeat =>
    props.own ? { ...props.seat, facts: [] } : props.seat;
  return (
    <Show
      when={props.seat.state !== null}
      fallback={<PlaySeatTags seat={shown()} />}
    >
      <Show when={props.seat.standIn}>
        <Status
          subject="seat-event"
          meaning="warning"
          label={<Trans>Stand-in bot</Trans>}
          dataSet={{ testid: `game-session-${props.seat.side}-stand-in` }}
        />
      </Show>
    </Show>
  );
}

/**
 * `You` after the person's own name on their seat, on the name's line, a
 * line's height, so it never gives way to the seat's facts. One look on
 * every seat, strip, chip and table place, filled whatever the turn: the
 * subtle wash fell below AA on the turn's tint in the dark theme.
 */
export function OwnSeatMark(): JSX.Element {
  return (
    <Status subject="identity" meaning="current" label={<Trans>You</Trans>} />
  );
}
