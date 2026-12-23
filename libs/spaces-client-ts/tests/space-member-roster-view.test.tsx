import { afterEach, expect, test } from 'bun:test';
import type { SpaceMemberRow } from '@libs/spaces-client-ts/space-member-roster-view';
import { SpaceMemberRosterView } from '@libs/spaces-client-ts/space-member-roster-view';
import type { SpacePerson } from '@libs/spaces-client-ts/space-person-view';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

test('SpaceMemberRosterView explains unavailable presence in plain language', () => {
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <SpaceMemberRosterView members={[]} />
    </TaskContext>
  ));
  expect(screen.getByText('Can’t see who’s here')).toBeTruthy();
  expect(screen.getByText('Waiting for the space to reconnect.')).toBeTruthy();
  expect(screen.queryByText('Presence unavailable')).toBeNull();
});

test('SpaceMemberRosterView keeps row remove buttons mounted when other members arrive or status updates', () => {
  const alice: SpacePerson = {
    id: 'alice',
    name: 'Alice',
    avatarConfig: null,
    bot: false,
  };
  const bob: SpacePerson = {
    id: 'bob',
    name: 'Bob',
    avatarConfig: null,
    bot: false,
  };
  const carol: SpacePerson = {
    id: 'carol',
    name: 'Carol',
    avatarConfig: null,
    bot: false,
  };
  const aliceRow: SpaceMemberRow = {
    actor: { id: 'alice', clientId: 'alice-1' },
    person: alice,
    isYou: true,
    devices: { count: 1, here: true, controller: 'here' },
    idle: false,
    isHost: true,
  };
  const [members, setMembers] = createSignal<readonly SpaceMemberRow[]>([
    {
      actor: { id: 'bob', clientId: 'bob-1' },
      person: bob,
      isYou: false,
      devices: { count: 1, here: false, controller: 'other' },
      idle: false,
      isHost: false,
    },
    aliceRow,
  ]);
  const removed: SpacePerson[] = [];
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <SpaceMemberRosterView
        members={members()}
        participants={['bob', 'alice']}
        onRemove={(person) => removed.push(person)}
      />
    </TaskContext>
  ));

  const buttonBefore = screen.getByTestId(Handles.spaceRemovePerson('bob'));
  const updatedBob: SpacePerson = { ...bob, name: 'Bob Updated' };
  setMembers([
    {
      actor: { id: 'bob', clientId: 'bob-1' },
      person: updatedBob,
      isYou: false,
      devices: { count: 2, here: false, controller: 'absent' },
      idle: true,
      isHost: false,
    },
    aliceRow,
    {
      actor: { id: 'carol', clientId: 'carol' },
      person: carol,
      isYou: false,
      devices: null,
      idle: false,
      isHost: false,
    },
  ]);
  flush();

  const buttonAfter = screen.getByTestId(Handles.spaceRemovePerson('bob'));
  expect(buttonAfter).toBe(buttonBefore);
  expect(buttonBefore.isConnected).toBe(true);
  expect(screen.getByText('Bob Updated')).toBeTruthy();
  expect(screen.getByTestId(Handles.spaceMemberIdle('bob'))).toBeTruthy();
  expect(screen.getByText('Controlling device offline')).toBeTruthy();
  expect(screen.getByText('Carol')).toBeTruthy();
  expect(screen.getByText('Offline')).toBeTruthy();

  fireEvent.click(buttonBefore);
  expect(removed).toEqual([updatedBob]);
});
