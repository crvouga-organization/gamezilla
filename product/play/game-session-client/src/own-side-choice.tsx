import { t } from '@lingui/core/macro';
import { Choice } from '@platform/ui-semantic-client/semantic-selection';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { FrameChoices } from './game-frame-choice';
import type { FrameSetupSeat } from './game-frame-view-types';
import type { FramePlaceProps } from './game-session-screen-view';

type Seats = readonly FrameSetupSeat[];

export function ownSeat(seats: Seats): FrameSetupSeat | undefined {
  return seats.find((seat) => seat.own);
}

function seatsOnTheWay(seats: Seats, side: FrameSetupSeat['side']): Seats {
  const start = seats.findIndex((seat) => seat.own);
  const after = [...seats.slice(start + 1), ...seats.slice(0, start)];
  return after.slice(0, after.findIndex((seat) => seat.side === side) + 1);
}

/**
 * Which side you play, for a set-up that does not list its seats. The room
 * moves everyone one side along at a time, so a side further away takes
 * several of those moves.
 */
export function OwnSideChoice(props: {
  readonly seats: Seats;
  readonly choices: FrameChoices;
  readonly onChoose: FramePlaceProps['onChoose'];
}): JSX.Element {
  const play = (side: FrameSetupSeat['side']): void => {
    const way = seatsOnTheWay(props.seats, side);
    if (way.length === 0) return;
    props.choices.choose(side, async () => {
      for (const _seat of way) await props.onChoose({ operation: 'swap' });
    });
  };
  return (
    <Show when={ownSeat(props.seats)}>
      {(own) => (
        <Choice
          purpose="preference"
          accessibleName={t`Your side`}
          dataSet={{ testid: 'game-session-own-side' }}
          value={own().side}
          disabled={props.choices.pending() !== null}
          options={props.seats.map((seat) => ({
            key: seat.side,
            label: seat.sideLabel,
            testid: `game-session-own-side-${seat.side}`,
          }))}
          change={play}
        />
      )}
    </Show>
  );
}
