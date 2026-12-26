import { afterEach, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { FRAME_NO_PLAY } from '@product/game-session-client/game-frame-empty';
import type { GameSessionInput } from '@product/game-session-shared/game-session-choice';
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
import { mountWithPeople } from './friend-people-fixture';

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
  const [profiles, setProfiles] = createSignal(opponents);
  const sent: (string | undefined)[] = [];
  mountWithPeople(() =>
    frameProps({
      phase: 'none',
      status: null,
      viewerSide: null,
      play: FRAME_NO_PLAY,
      record: null,
      opponents: profiles().slice(0, count()),
      onChallenge: async (person) => {
        sent.push(person);
      },
    })
  );
  return { sent, setCount, setProfiles };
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
    .map((row) => row.getAttribute('aria-label'));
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
  expect(result.getAttribute('aria-label')).toContain('Mona');
  expect(sent).toEqual([]);
  fireEvent.click(result);
  expect(sent).toEqual(['user-3']);
});

test('refreshing an unrelated profile preserves keyboard focus on the selected opponent', () => {
  const { sent, setProfiles } = mountEntry();
  search(entrySearch, '@Ni');
  const match = screen.getByTestId(challenge);
  expect(match.getAttribute('aria-label')).toContain('Nico');
  match.focus();
  expect(match).toHaveFocus();
  setProfiles(
    opponents.map((player) => ({
      ...player,
      plainName: player.person === 'user-1' ? 'Morgan123' : player.plainName,
    }))
  );
  flush();
  const refreshed = screen.getByTestId(challenge);
  expect(refreshed).toHaveFocus();
  expect(refreshed.getAttribute('aria-label')).toContain('Nico');
  fireEvent.click(refreshed);
  expect(sent).toEqual(['user-2']);
});

test('a focused opponent updates their name and availability as the roster changes', () => {
  const { sent, setProfiles, setCount } = mountEntry();
  search(entrySearch, '@Ni');
  const nico = screen.getByTestId(challenge);
  nico.focus();
  expect(nico).toHaveFocus();
  setProfiles(
    opponents.map((player) =>
      player.person === 'user-2' ? { ...player, plainName: 'Nina' } : player
    )
  );
  flush();
  expect(screen.getByTestId(challenge)).toBe(nico);
  expect(nico).toHaveFocus();
  expect(nico.getAttribute('aria-label')).toContain('Nina');
  setCount(4);
  flush();
  expect(screen.getByTestId(entrySearch)).toBeVisible();
  expect(screen.getAllByTestId(challenge)).toHaveLength(1);
  expect(nico).toHaveFocus();
  setProfiles(
    opponents.map((player) =>
      player.person === 'user-2' ? { ...player, disabled: true } : player
    )
  );
  flush();
  expect(nico).toBeDisabled();
  nico.click();
  expect(sent).toEqual([]);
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
  expect(screen.getByTestId('game-session-black-holder')).toBeVisible();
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
    const match = screen.getByTestId(row);
    expect(
      row === challenge ? match.getAttribute('aria-label') : match.textContent
    ).toContain('José');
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
