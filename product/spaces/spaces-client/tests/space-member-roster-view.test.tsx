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
import { cleanup, fireEvent, screen, within } from '@solidjs/testing-library';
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
  devices: {
    connected: [{ here: true, inControl: true }],
    controllerAbsent: false,
  },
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
    guestRow(bob, {
      connected: [{ here: false, inControl: true }],
      controllerAbsent: false,
    }),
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

  const bobRow = within(screen.getByTestId(Handles.spaceMemberRow('bob')));
  expect(bobRow.getByRole('button', { name: '1 device' })).toBeVisible();
  expect(bobRow.queryByText('Device')).toBeNull();
  const buttonBefore = screen.getByTestId(Handles.spaceRemovePerson('bob'));
  const updatedBob: SpacePerson = { ...bob, name: 'Bob Updated' };
  setMembers([
    guestRow(
      updatedBob,
      {
        connected: [
          { here: false, inControl: false },
          { here: false, inControl: false },
        ],
        controllerAbsent: true,
      },
      true
    ),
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

test('People shows each person once with their own connected devices and control state', () => {
  const alice = {
    ...ALICE_ROW,
    devices: {
      connected: [
        { here: true, kind: 'iphone' as const, inControl: false },
        { here: false, kind: 'chrome' as const, inControl: true },
      ],
      controllerAbsent: false,
    },
  };
  const [secondControls, setSecondControls] = createSignal(false);
  const bob = () =>
    guestRow(personNamed('bob', 'Bob'), {
      connected: [
        { here: false, kind: 'chrome', inControl: !secondControls() },
        { here: false, kind: 'chrome', inControl: secondControls() },
      ],
      controllerAbsent: false,
    });
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <SpaceMemberRosterView members={[alice, bob()]} />
    </TaskContext>
  ));
  const host = screen.getByTestId(Handles.spaceMemberRow('alice'));
  const guest = screen.getByTestId(Handles.spaceMemberRow('bob'));
  const toggle = within(host).getByRole('button', { name: '2 devices' });
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(guest).not.toHaveTextContent('Chrome tab 1');
  fireEvent.click(within(guest).getByRole('button', { name: '2 devices' }));
  expect(host).toHaveTextContent('SpectatingiPhone · Here');
  expect(host).toHaveTextContent('In controlChrome tab');
  expect(guest).toHaveTextContent('In controlChrome tab 1');
  expect(guest).toHaveTextContent('SpectatingChrome tab 2');
  expect(guest).not.toHaveTextContent('Here');
  setSecondControls(true);
  flush();
  expect(guest).toHaveTextContent('In controlChrome tab 2');
  expect(guest).toHaveTextContent('SpectatingChrome tab 1');
  fireEvent.click(toggle);
  expect(host).not.toHaveTextContent('Spectating');
});

test('the roster offers safety for another person, never a bot or the viewer', () => {
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <SpaceMemberRosterView
        members={[
          ALICE_ROW,
          guestRow(personNamed('bob', 'Bob'), null),
          guestRow({ ...personNamed('bot', 'Bot'), bot: true }, null),
        ]}
        onSafety={async () => {}}
      />
    </TaskContext>
  ));
  expect(screen.queryByTestId('player-safety-alice')).toBeNull();
  expect(screen.queryByTestId('player-safety-bot')).toBeNull();
  expect(screen.getByTestId('player-safety-bob')).toBeTruthy();
});
