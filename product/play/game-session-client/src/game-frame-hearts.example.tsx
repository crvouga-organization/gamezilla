import { games } from '@product/game-ui-client/testing/examples/game-ids';
import { expect, within } from 'storybook/test';
import { FrameStory } from './game-frame-board.example';
import {
  AVERY,
  JORDAN,
  person,
  playSeat,
  seat,
  status,
} from './game-frame-story.example';
import type {
  FramePlaySeat,
  FrameSeat,
  FrameTable,
} from './game-frame-view-types';
import { StoryRoundTable } from './game-session-round-table.example';
import type { GameSessionScreenViewProps } from './game-session-screen-view';

export const HEARTS_SESSION = {
  title: 'Hearts',
  goal: 'Avoid hearts and the queen of spades. The lowest score wins.',
  ruleReminder: 'Follow suit if you can.',
  sides: ['white', 'black', 'red', 'blue'],
  record: null,
} satisfies Partial<GameSessionScreenViewProps>;

export function heartsStatus(
  description = 'jordan_plays leads the next trick.',
  finished = false
) {
  return status({
    lineup: 'South: avery. West: jordan_plays. North: morgan. East: robin_42.',
    actor: finished ? 'none' : 'opponent',
    plainTurn: false,
    description,
  });
}

export function heartsTable(
  shape: 'board' | 'rail',
  states: Partial<Record<FrameSeat['side'], Partial<FramePlaySeat>>> = {}
): FrameTable {
  const member = (base: FrameSeat, sideLabel: string) =>
    playSeat(base, {
      sideLabel,
      participant: { gameId: games.hearts, side: base.side },
      ...states[base.side],
    });
  return {
    shape,
    near: member(AVERY, 'South'),
    others: [
      member(JORDAN, 'West'),
      member(seat('red', person('morgan'), 'morgan'), 'North'),
      member(seat('blue', person('robin'), 'robin_42'), 'East'),
    ],
  };
}

export function onHeartsTable(args: GameSessionScreenViewProps) {
  const seats = [args.table.near, ...args.table.others].flatMap((member) =>
    member ? [{ side: member.side, name: member.plainName }] : []
  );
  return (
    <FrameStory
      gameId={games.hearts}
      session={args}
      changes={{
        get board() {
          return <StoryRoundTable testId="game-session-board" seats={seats} />;
        },
      }}
    />
  );
}

export async function expectPublicTrick({
  canvasElement,
}: {
  readonly canvasElement: HTMLElement;
}) {
  const canvas = within(canvasElement);
  const trick = within(
    await canvas.findByRole('group', { name: 'Last trick' })
  );
  await expect(trick.getAllByRole('img', { name: /of clubs/ })).toHaveLength(4);
  await expect(
    trick.getByRole('img', { name: /Ace of clubs, Won/ })
  ).toBeVisible();
  await expect(canvas.queryByRole('timer')).toBeNull();
  await expect(canvas.queryByTestId('game-session-board-hand')).toBeNull();
}
