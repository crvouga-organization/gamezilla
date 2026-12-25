import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import type { GameReplayPlayer } from '../src/game-replay-screen-view';
import { ReplayProfileLinks } from '../src/replay-profiles';

afterEach(cleanup);

const seat: GameReplayPlayer = {
  participant: { gameId: 'trail', side: 'black' },
  sideLabel: 'Black',
  person: 'person-one',
  plainName: 'River',
  you: false,
  bot: false,
  local: false,
  winner: false,
};
const profile = {
  id: seat.person,
  name: seat.plainName,
  bot: false,
  avatarConfig: null,
};
const linkId = 'game-history-profile-black';

function mount() {
  const [players, setPlayers] = createSignal([seat]);
  const [people, setPeople] = createSignal([profile]);
  const [allowed, setAllowed] = createSignal(true);
  const opened: string[] = [];
  renderWithI18n(() => (
    <TaskContext scope="content">
      <ReplayProfileLinks
        players={players()}
        people={people()}
        allowed={allowed()}
        open={(path) => opened.push(path)}
      />
    </TaskContext>
  ));
  return { setPlayers, setPeople, setAllowed, opened };
}

function expectHidden() {
  flush();
  expect(screen.queryByTestId(linkId)).toBeNull();
}

test('a stale name cannot keep a shortcut visible for a missing, empty or synthetic profile', () => {
  const view = mount();
  expect(screen.getByTestId(linkId).textContent).toBe(
    'View profile · River (Black)'
  );
  for (const people of [
    [],
    [{ ...profile, name: '' }],
    [{ ...profile, name: '  ' }],
    [{ ...profile, bot: true }],
    [{ ...profile, id: 'unrelated' }],
  ]) {
    view.setPeople(people);
    expectHidden();
  }
  expect(view.opened).toEqual([]);
});

test('self, local, bot, deleted and unoccupied seats have no shortcut even with a matching name', () => {
  const view = mount();
  for (const player of [
    { ...seat, you: true },
    { ...seat, local: true },
    { ...seat, bot: true },
    { ...seat, person: 'deleted:person-one' },
    { ...seat, person: '' },
  ]) {
    view.setPlayers([player]);
    view.setPeople([{ ...profile, id: player.person }]);
    expectHidden();
  }
});

test('replacing a player in the same seat waits for their profile and respects changing permissions', () => {
  const view = mount();
  fireEvent.click(screen.getByTestId(linkId));
  const next = {
    ...seat,
    person: 'person/two#new',
    plainName: 'Finch',
    remainingMs: 0,
  };
  view.setPlayers([next]);
  expectHidden();
  view.setAllowed(false);
  view.setPeople([
    profile,
    { ...profile, id: next.person, name: next.plainName },
  ]);
  expectHidden();
  view.setAllowed(true);
  flush();
  const link = screen.getByTestId(linkId);
  expect(link.textContent).toBe('View profile · Finch (Black)');
  fireEvent.click(link);
  view.setAllowed(false);
  expectHidden();
  expect(view.opened).toEqual([
    '/profile/user/person-one',
    '/profile/user/person%2Ftwo%23new',
  ]);
});
