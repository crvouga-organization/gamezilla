import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  SpaceGameInvites,
  useOfferGameInvites,
} from '@product/spaces-client/space-management-context';
import type { SpaceMemberRow } from '@product/spaces-client/space-member-roster-view';
import { SpaceMemberRosterView } from '@product/spaces-client/space-member-roster-view';
import type { SpacePerson } from '@product/spaces-client/space-person-view';
import { Handles } from '@product/test-ids-shared/handles';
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

function personNamed(id: string, name: string): SpacePerson {
  return { id, name, avatarConfig: null, bot: false };
}

function guestRow(
  person: SpacePerson,
  devices: SpaceMemberRow['devices'],
  idle = false
): SpaceMemberRow {
  return {
    actor: { id: person.id, clientId: `${person.id}-1` },
    person,
    isYou: false,
    devices,
    idle,
    isHost: false,
  };
}

const ALICE_ROW: SpaceMemberRow = {
  actor: { id: 'alice', clientId: 'alice-1' },
  person: personNamed('alice', 'Alice'),
  isYou: true,
  devices: { count: 1, here: true, controller: 'here' },
  idle: false,
  isHost: true,
};

test('the player filter announces no matches without losing search focus', () => {
  const members = ['Bob', 'Carol', 'Dave', 'Erin', 'Finn'].map((name) =>
    guestRow(personNamed(name, name), null)
  );
  function Roster() {
    useOfferGameInvites(() => ({
      players: members.map(({ actor }) => ({
        person: actor.id,
        disabled: false,
      })),
      disabled: false,
      invite: async () => undefined,
    }));
    return (
      <SpaceMemberRosterView members={members} onInvited={() => undefined} />
    );
  }
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <SpaceGameInvites>
        <Roster />
      </SpaceGameInvites>
    </TaskContext>
  ));
  const field = screen.getByRole('searchbox', { name: 'Find a player' });
  field.focus();
  fireEvent.input(field, { target: { value: 'zzz' } });
  flush();
  expect(screen.getByRole('status')).toHaveTextContent('No matching players');
  expect(field).toHaveFocus();
  fireEvent.input(field, { target: { value: 'Finn' } });
  flush();
  expect(screen.queryByText('No matching players')).toBeNull();
  expect(screen.getByText('Finn')).toBeVisible();
});

test('SpaceMemberRosterView keeps row remove buttons mounted when other members arrive or status updates', () => {
  const bob = personNamed('bob', 'Bob');
  const carol = personNamed('carol', 'Carol');
  const [members, setMembers] = createSignal<readonly SpaceMemberRow[]>([
    guestRow(bob, { count: 1, here: false, controller: 'other' }),
    ALICE_ROW,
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
    guestRow(updatedBob, { count: 2, here: false, controller: 'absent' }, true),
    ALICE_ROW,
    guestRow(carol, null),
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
