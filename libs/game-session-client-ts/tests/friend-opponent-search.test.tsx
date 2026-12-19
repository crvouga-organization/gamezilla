import { afterEach, expect, test } from 'bun:test';
import { FRAME_NO_PLAY } from '@libs/game-session-client-ts/game-frame-empty';
import type { GameSessionInput } from '@libs/game-session-shared-ts/game-session-choice';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import {
  frameProps,
  HOST_CHOICES,
  hostSetup,
  mountFrame,
  setupProps,
  setupSeat,
} from './frame-fixture';

afterEach(cleanup);

const opponents = ['Avery', 'Morgan', 'Nico', 'Mona', 'José'].map(
  (plainName, index) => ({
    person: 'user-' + index,
    plainName,
    disabled: false,
  })
);

function search(id: string, query: string) {
  const field = screen.getByTestId(id);
  const input = field.matches('input')
    ? field
    : present(field.querySelector('input'), 'search input');
  fireEvent.input(input, { target: { value: query } });
  flush();
}

function mountEntry() {
  const [count, setCount] = createSignal(5);
  const sent: (string | undefined)[] = [];
  mountFrame(() =>
    frameProps({
      phase: 'none',
      status: null,
      viewerSide: null,
      play: FRAME_NO_PLAY,
      record: null,
      opponents: opponents.slice(0, count()),
      onChallenge: async (person) => {
        sent.push(person);
      },
    })
  );
  return { sent, setCount };
}

function mountSeat() {
  const [count, setCount] = createSignal(5);
  const sent: GameSessionInput[] = [];
  const invitees = () =>
    opponents
      .slice(0, count())
      .map((person) => ({ ...person, disabled: person.person === 'user-0' }));
  mountFrame(
    () =>
      setupProps({
        setup: hostSetup({
          seats: [
            setupSeat('white', { kind: 'person', person: 'user-0' }, 'Avery', {
              host: true,
              own: true,
            }),
            setupSeat('black', { kind: 'open' }, 'Open seat', {
              choices: { ...HOST_CHOICES, invitees: invitees() },
            }),
          ],
        }),
        onChoose: async (input) => {
          sent.push(input);
        },
      }),
    1440
  );
  fireEvent.click(screen.getByTestId('game-session-black-choices'));
  return { sent, setCount };
}

const entrySearch = 'play-friend-search';
const challenge = 'play-friend-challenge';
const seatSearch = 'game-session-black-search';
const invite = 'game-session-black-invitable';
const seated = 'game-session-black-seated';

test('Play a Friend filters profile names and sends the selected invitation to its original user', () => {
  const { sent } = mountEntry();
  expect(screen.getAllByTestId(challenge)).toHaveLength(5);
  search(entrySearch, 'mO');
  const matches = screen
    .getAllByTestId(challenge)
    .map((row) => row.textContent);
  expect(matches).toHaveLength(2);
  expect(matches).toContainEqual(expect.stringContaining('Morgan'));
  expect(matches).toContainEqual(expect.stringContaining('Mona'));
  search(entrySearch, 'user-3');
  expect(screen.queryAllByTestId(challenge)).toHaveLength(0);
  expect(screen.getByText('No matching players')).toBeVisible();
  search(entrySearch, '');
  expect(screen.queryByText('No matching players')).toBeNull();
  expect(screen.getAllByTestId(challenge)).toHaveLength(5);
  search(entrySearch, '@moNA');
  const result = screen.getByTestId(challenge);
  expect(result.textContent).toContain('Mona');
  expect(sent).toEqual([]);
  fireEvent.click(result);
  expect(sent).toEqual(['user-3']);
});

test('seat search keeps seated players disabled and sends the selected user to the requested side', () => {
  const { sent } = mountSeat();
  search(seatSearch, '@aVeRy');
  expect(screen.getByTestId(seated)).toBeDisabled();
  expect(screen.queryByTestId(invite)).toBeNull();
  search(seatSearch, 'Nobody');
  expect(screen.getByText('No matching players')).toBeVisible();
  expect(screen.queryByTestId(invite)).toBeNull();
  expect(screen.queryByTestId(seated)).toBeNull();
  expect(screen.getByTestId('game-session-black-open')).toBeVisible();
  search(seatSearch, '');
  expect(screen.queryByText('No matching players')).toBeNull();
  expect(screen.getAllByTestId(invite)).toHaveLength(4);
  expect(screen.getByTestId(seated)).toBeDisabled();
  search(seatSearch, '@nICO');
  const result = screen.getByTestId(invite);
  expect(result.textContent).toContain('Nico');
  expect(screen.queryByTestId(seated)).toBeNull();
  expect(sent).toEqual([]);
  fireEvent.click(result);
  expect(sent).toEqual([
    { operation: 'invite', side: 'black', person: 'user-2' },
  ]);
});

test.each([
  {
    place: 'entry',
    mount: mountEntry,
    id: entrySearch,
    row: challenge,
    available: 5,
  },
  {
    place: 'seat',
    mount: mountSeat,
    id: seatSearch,
    row: invite,
    available: 4,
  },
])(
  'at $place all remaining players are shown when the only match leaves a group of five',
  ({ mount, id, row, available }) => {
    const { setCount } = mount();
    search(id, '  @JOSE\u0301 ');
    expect(screen.getByTestId(row).textContent).toContain('José');
    setCount(4);
    flush();
    expect(screen.queryByTestId(id)).toBeNull();
    expect(screen.queryByText('No matching players')).toBeNull();
    expect(screen.getAllByTestId(row)).toHaveLength(available - 1);
    setCount(5);
    flush();
    expect(screen.getByTestId(id)).toBeVisible();
    expect(screen.getAllByTestId(row)).toHaveLength(available);
  }
);
