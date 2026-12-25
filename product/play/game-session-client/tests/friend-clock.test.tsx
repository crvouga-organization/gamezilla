import { afterEach, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { FRAME_NO_PLAY } from '@product/game-session-client/game-frame-empty';
import type { FriendSettings } from '@product/game-session-client/use-game-session-choices';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { frameProps } from './frame-fixture';
import { mountWithPeople } from './friend-people-fixture';

afterEach(cleanup);

function friendEntry(width: 390 | 1440, clock = true) {
  const sent: {
    person: string | undefined;
    settings: FriendSettings | undefined;
  }[] = [];
  const [supported, setSupported] = createSignal(clock);
  mountWithPeople(
    () =>
      frameProps({
        phase: 'none',
        status: null,
        viewerSide: null,
        play: FRAME_NO_PLAY,
        record: null,
        entry: { clock: supported(), local: true, levels: [] },
        opponents: [{ person: 'bob-id', plainName: 'Bob', disabled: false }],
        onChallenge: async (person, settings) => {
          sent.push({ person, settings });
        },
      }),
    width
  );
  return { sent, setSupported };
}

const invite = () => screen.getByTestId('play-friend-challenge');
const openTable = () => screen.getByTestId('game-session-create');

function edit(field: 'minutes' | 'increment', value: string) {
  const control = screen.getByTestId('friend-custom-' + field);
  const input = control.matches('input')
    ? control
    : present(control.querySelector('input'), field);
  fireEvent.input(input, { target: { value } });
  flush();
}

function blocked() {
  expect(invite()).toBeDisabled();
  expect(openTable()).toBeDisabled();
  invite().click();
  openTable().click();
}

function noCustomFields() {
  expect(screen.queryByTestId('friend-custom-minutes')).toBeNull();
  expect(screen.queryByTestId('friend-custom-increment')).toBeNull();
}

const widths = [390, 1440] as const;

test.each(widths)(
  'at %ipx invalid time blocks invitations and open tables until a preset is selected',
  (width) => {
    const { sent } = friendEntry(width);
    fireEvent.click(screen.getByTestId('friend-time'));
    fireEvent.click(screen.getByTestId('friend-time-custom'));
    edit('increment', '0');
    for (const value of ['', '0', '181', '1.5']) {
      edit('minutes', value);
      blocked();
    }
    expect(
      screen.getByText('Enter a whole number from 1 to 180.')
    ).toBeVisible();
    edit('minutes', '15');
    expect(
      screen.queryByText('Enter a whole number from 1 to 180.')
    ).toBeNull();
    for (const value of ['', '-1', '61', '0.5']) {
      edit('increment', value);
      blocked();
    }
    expect(
      screen.getByText('Enter a whole number from 0 to 60.')
    ).toBeVisible();
    expect(sent).toEqual([]);
    fireEvent.click(screen.getByTestId('friend-time'));
    expect(screen.getByTestId('friend-time-3+2')).toHaveTextContent('3 + 2');
    expect(screen.getByTestId('friend-time-5+0')).toHaveTextContent('5 min');
    expect(screen.getByTestId('friend-time-10+0')).toHaveTextContent('10 min');
    fireEvent.click(screen.getByTestId('friend-time-3+2'));
    noCustomFields();
    expect(openTable()).not.toBeDisabled();
    fireEvent.click(invite());
    expect(sent).toEqual([
      {
        person: 'bob-id',
        settings: { local: false, minutes: 3, increment: 2 },
      },
    ]);
  }
);

test.each(widths)(
  'at %ipx a one-press invite uses the corrected custom time',
  (width) => {
    const { sent } = friendEntry(width);
    fireEvent.click(screen.getByTestId('friend-time'));
    fireEvent.click(screen.getByTestId('friend-time-custom'));
    edit('minutes', '');
    blocked();
    edit('minutes', '17');
    edit('increment', '9');
    fireEvent.click(invite());
    expect(sent).toEqual([
      {
        person: 'bob-id',
        settings: { local: false, minutes: 17, increment: 9 },
      },
    ]);
  }
);

test.each([
  { width: 390, minutes: 1, increment: 0 },
  { width: 1440, minutes: 180, increment: 60 },
] as const)(
  'local play accepts a clock at the allowed limits %o',
  ({ width, minutes, increment }) => {
    const { sent } = friendEntry(width);
    fireEvent.click(screen.getByTestId('friend-time'));
    fireEvent.click(screen.getByTestId('friend-time-custom'));
    edit('minutes', String(minutes));
    edit('increment', String(increment));
    fireEvent.click(screen.getByTestId('friend-device'));
    fireEvent.click(screen.getByTestId('friend-device-local'));
    expect(screen.queryByTestId('play-friend-challenge')).toBeNull();
    fireEvent.click(openTable());
    expect(sent).toEqual([
      { person: undefined, settings: { local: true, minutes, increment } },
    ]);
  }
);

test('a game without clocks opens an untimed table with no time choices', () => {
  const { sent } = friendEntry(390, false);
  for (const label of [
    'Time control',
    'Untimed',
    'Custom',
    '3 + 2',
    '5 min',
    '10 min',
  ])
    expect(screen.queryByText(label)).toBeNull();
  noCustomFields();
  fireEvent.click(openTable());
  expect(sent).toEqual([
    { person: undefined, settings: { local: false, minutes: 0, increment: 0 } },
  ]);
});

test('switching to an untimed mode drops invalid custom time and re-enables invitations', () => {
  const { sent, setSupported } = friendEntry(1440);
  fireEvent.click(screen.getByTestId('friend-time'));
  fireEvent.click(screen.getByTestId('friend-time-custom'));
  edit('minutes', '0');
  blocked();
  setSupported(false);
  flush();
  noCustomFields();
  expect(screen.queryByText('Custom')).toBeNull();
  fireEvent.click(invite());
  expect(sent).toEqual([
    { person: 'bob-id', settings: { local: false, minutes: 0, increment: 0 } },
  ]);
});

test('invalid time keeps the local Start game label and blocks play', () => {
  friendEntry(390);
  fireEvent.click(screen.getByTestId('friend-device'));
  fireEvent.click(screen.getByTestId('friend-device-local'));
  fireEvent.click(screen.getByTestId('friend-time'));
  fireEvent.click(screen.getByTestId('friend-time-custom'));
  edit('minutes', '0');
  expect(openTable()).toHaveTextContent('Start game');
  expect(openTable()).toBeDisabled();
  expect(screen.queryByTestId('play-friend-challenge')).toBeNull();
});
