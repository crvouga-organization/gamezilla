import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  PeopleExample,
  SharingExample,
} from '@product/spaces-client/space-management.example';
import {
  AVERY,
  JORDAN,
  MEMBERS,
  SAM,
} from '@product/spaces-client/spaces-story.example';
import type { SpaceAudience } from '@product/spaces-client/use-space-discovery';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, fireEvent, screen, within } from '@solidjs/testing-library';
import { flush } from 'solid-js';

afterEach(cleanup);

const morePeople = Array.from({ length: 12 }, (_, index) => ({
  ...JORDAN,
  id: `guest-${index}`,
  name: `Guest ${index}`,
}));

function openRoster(width: number, host: boolean) {
  const time = createHarnessClock();
  const close = mock();
  const share = mock(() => Promise.resolve());
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="conversation" viewport={{ width, height: 844 }}>
        <SharingExample
          onClose={close}
          onShare={share}
          canManage={host}
          peopleStatus="ready"
          people={[AVERY, JORDAN, ...morePeople]}
          hostId={AVERY.id}
          viewerId={host ? AVERY.id : JORDAN.id}
          onRemovePerson={mock()}
        />
      </TaskContext>
    </ClockProvider>
  ));
  flush();
  return { close, share, time };
}

test.each([390, 1440])(
  'Invite keeps the roster position, expanded devices and focus at %ipx',
  (width) => {
    const { close, share, time } = openRoster(width, true);
    const row = screen.getByTestId(Handles.spaceMemberRow(JORDAN.id));
    const list = screen.getByRole('region', { name: 'People in this space' });
    expect(list).toContainElement(row);
    const device = within(row).getByRole('button', { name: '1 device' });
    fireEvent.click(device);
    list.scrollTop = 184;
    const invite = screen.getByRole('button', { name: 'Invite people' });
    invite.focus();
    fireEvent.click(invite);
    flush();
    const sheet = screen.getByRole('dialog', { name: 'Invite people' });
    expect(sheet).toHaveTextContent(
      "Anyone with the link can join while you're online."
    );
    expect(within(sheet).queryByRole('switch')).toBeNull();
    const copy = within(sheet).getByRole('button', { name: 'Copy link' });
    copy.focus();
    fireEvent.keyDown(copy, { key: 'Tab' });
    expect(copy).not.toHaveFocus();
    expect(sheet.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(sheet, { key: 'Escape' });
    flush();
    time.clock.advance(1000);
    flush();
    expect(close).not.toHaveBeenCalled();
    expect(share).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: 'Invite people' })).toBeNull();
    expect(screen.getByTestId(Handles.spaceMemberRow(JORDAN.id))).toBe(row);
    expect(list.scrollTop).toBe(184);
    expect(device).toHaveAttribute('aria-expanded', 'true');
    expect(invite).toHaveFocus();
  }
);

test.each([390, 1440])(
  'a guest sees the host, can copy, and returns to People without management at %ipx',
  async (width) => {
    const { close, share, time } = openRoster(width, false);
    expect(
      screen.getByTestId(Handles.spaceMemberRow(AVERY.id))
    ).toHaveTextContent('Host');
    expect(screen.queryByRole('button', { name: /^Remove / })).toBeNull();
    expect(screen.queryByTestId(Handles.spaceCopyLink)).toBeNull();
    fireEvent.click(screen.getByTestId(Handles.spaceInviteFriends));
    const sheet = screen.getByRole('dialog', { name: 'Invite people' });
    expect(sheet).toHaveTextContent(
      'Anyone with the link can join while the host is online.'
    );
    expect(screen.queryByTestId(Handles.spaceAddTrigger)).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Copy link' }));
    expect(share).toHaveBeenCalledTimes(1);
    expect(await screen.findByTestId('toast')).toHaveTextContent('Link copied');
    fireEvent.click(screen.getByTestId(Handles.spaceShareClose));
    flush();
    time.clock.advance(1000);
    flush();
    expect(close).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: 'Invite people' })).toBeNull();
    expect(
      screen.getByRole('dialog', { name: 'People in this space' })
    ).toBeVisible();
  }
);

test('the host can add someone by name from the People example', () => {
  const time = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="conversation" viewport={{ width: 390, height: 844 }}>
        <PeopleExample members={MEMBERS} onClose={mock()} onShare={mock()} />
      </TaskContext>
    </ClockProvider>
  ));
  expect(screen.queryByTestId(Handles.spaceAddTrigger)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Invite people' }));
  flush();
  expect(screen.getByRole('button', { name: 'Copy link' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Add person' }));
  flush();
  const search = screen.getByRole('searchbox', { name: 'Search by username' });
  fireEvent.input(search, { target: { value: SAM.name } });
  flush();
  fireEvent.keyDown(search, { key: 'Enter' });
  flush();
  expect(screen.getByTestId(Handles.spaceAddSuccess)).toHaveTextContent(
    'sam added'
  );
});

test('a following device can inspect devices and report a player without an invitation', () => {
  renderWithI18n(() => (
    <TaskContext viewport={{ width: 390, height: 844 }}>
      <PeopleExample
        presenceOnly
        members={MEMBERS}
        onClose={mock()}
        onRemove={mock()}
        onShare={mock()}
        onSafety={async () => {}}
      />
    </TaskContext>
  ));
  expect(screen.getByTestId(`player-safety-${JORDAN.id}`)).toBeVisible();
  expect(
    screen.getAllByRole('button', { name: '1 device' }).length
  ).toBeGreaterThan(0);
  expect(screen.queryByRole('button', { name: /^Remove / })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Invite people' })).toBeNull();
  expect(screen.queryByTestId(Handles.spaceCopyLink)).toBeNull();
});

function openSettings(audience: SpaceAudience) {
  const time = createHarnessClock();
  const share = mock(() => Promise.resolve());
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="conversation" viewport={{ width: 390, height: 844 }}>
        <SharingExample
          initialPage={{ area: 'settings', tab: 'general' }}
          onClose={mock()}
          onShare={share}
          canManage
          audience={audience}
          peopleStatus="ready"
          people={[AVERY, JORDAN]}
          hostId={AVERY.id}
          viewerId={AVERY.id}
          onRemovePerson={mock()}
        />
      </TaskContext>
    </ClockProvider>
  ));
  return { time, share };
}

test('listing a private space does not claim to open it to everyone', () => {
  openSettings({ visibility: 'private', anyone: false });
  const toggle = screen.getByRole('switch', {
    name: 'List this space in Discover',
  });
  expect(toggle).not.toBeChecked();
  fireEvent.click(toggle);
  flush();
  expect(toggle).toBeChecked();
  expect(
    screen.getByText("Listing this space doesn't change who can join.")
  ).toBeVisible();
  fireEvent.click(screen.getByRole('tab', { name: 'People' }));
  fireEvent.click(screen.getByTestId(Handles.spaceInviteFriends));
  const invite = screen.getByRole('dialog', { name: 'Invite people' });
  expect(invite).toHaveTextContent('This space is private.');
  expect(invite).not.toHaveTextContent('Anyone with the link');
});

test('the host cannot toggle discovery before the setting is known', () => {
  openSettings({ visibility: undefined, anyone: undefined });
  const toggle = screen.getByRole('switch', {
    name: 'List this space in Discover',
  });
  expect(toggle).toBeDisabled();
});

test.each([true, false])(
  'copying a public link leaves the Discover setting at %s',
  async (anyone) => {
    const { time, share } = openSettings({ visibility: 'public', anyone });
    const toggle = screen.getByRole('switch', {
      name: 'Let anyone find this space',
    });
    expect(toggle).toHaveAttribute('aria-checked', String(anyone));
    fireEvent.click(screen.getByRole('tab', { name: 'People' }));
    fireEvent.click(screen.getByTestId(Handles.spaceInviteFriends));
    const invite = screen.getByRole('dialog', { name: 'Invite people' });
    expect(within(invite).queryByRole('switch')).toBeNull();
    expect(invite).toHaveTextContent('Anyone with the link can join');
    expect(invite.textContent?.includes('Discover')).toBe(anyone);
    fireEvent.click(within(invite).getByRole('button', { name: 'Copy link' }));
    expect(await screen.findByTestId('toast')).toHaveTextContent('Link copied');
    expect(share).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId(Handles.spaceShareClose));
    flush();
    time.clock.advance(1000);
    flush();
    expect(screen.getByRole('tab', { name: 'People' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    fireEvent.click(screen.getByRole('tab', { name: 'General' }));
    expect(screen.getByTestId(Handles.spaceLetAnyoneFind)).toHaveAttribute(
      'aria-checked',
      String(anyone)
    );
  }
);
