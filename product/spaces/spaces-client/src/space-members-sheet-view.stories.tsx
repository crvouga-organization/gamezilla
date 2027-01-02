import { present } from '@platform/assert-shared/present';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { PeopleExample } from './space-management.example';
import { SpaceMemberRosterView } from './space-member-roster-view';
import { withSpaceScreenBehind } from './space-screen-behind.example';
import { faces, LONG_NAME, MEMBERS, UNSYNCED } from './spaces-story.example';

const meta = {
  id: 'screens-spaces-members',
  title: 'Screens/Space/Manage/People',
  component: SpaceMemberRosterView,
  tags: ['autodocs'],
  decorators: [withSpaceScreenBehind],
  parameters: { appRouter: true, controls: { exclude: ['members'] } },
  args: {
    onClose: fn(),
    onShare: fn(),
    onActivity: fn(),
    onRemove: fn(),
    onSafety: fn(async () => {}),
    members: MEMBERS,
  },
  render: (args) => (
    <PeopleExample
      participants={args.participants}
      members={args.members}
      onShare={args.onShare}
      onActivity={args.onActivity}
      onSafety={args.onSafety}
      onRemove={args.onRemove}
      onClose={args.onClose}
      settings={args.settings}
      guest={args.guest}
      presenceOnly={args.presenceOnly}
      onRename={args.onRename}
    />
  ),
} satisfies Meta<Parameters<typeof PeopleExample>[0]>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The host (you, this tab), an idle guest, a guest, and a bot. */
export const Populated: Story = {
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const sheet = within(
      await body.findByRole('dialog', { name: 'People in this space' })
    );
    await expect(sheet.getByText('You')).toBeVisible();
    await expect(
      sheet.getByRole('button', { name: 'Invite people' })
    ).toBeVisible();
    await expect(sheet.queryByRole('button', { name: 'Copy link' })).toBeNull();
    await expect(sheet.queryByRole('switch')).toBeNull();
  },
};

function severalDevices(controller: 'here' | 'other' | 'absent') {
  return MEMBERS.map((member) => ({
    ...member,
    devices: {
      connected: [
        {
          here: member.isYou,
          kind: 'iphone' as const,
          inControl: !member.isYou || controller === 'here',
        },
        ...((
          member.isYou
            ? controller !== 'absent'
            : !member.idle && !member.person?.bot
        )
          ? [
              {
                here: false,
                kind: 'chrome' as const,
                inControl: member.isYou && controller === 'other',
              },
            ]
          : []),
      ],
      controllerAbsent: member.isYou && controller === 'absent',
    },
  }));
}

export const SeveralDevices: Story = {
  args: { members: severalDevices('here') },
};

export const Spectating: Story = {
  args: { members: severalDevices('other'), presenceOnly: true },
  play: async ({ canvasElement }) => {
    const dialog = within(
      await within(canvasElement.ownerDocument.body).findByRole('dialog')
    );
    await userEvent.click(
      present(
        dialog.getAllByRole('button', { name: '2 devices' })[0],
        'Device count'
      )
    );
    await expect(dialog.getByText('iPhone · Here')).toBeVisible();
    await expect(dialog.getByText('Chrome tab')).toBeVisible();
    await expect(dialog.queryByRole('button', { name: /^Remove / })).toBeNull();
    await expect(
      dialog.queryByRole('button', { name: 'Invite people' })
    ).toBeNull();
  },
};

export const ControllerOffline: Story = {
  args: { members: severalDevices('absent'), presenceOnly: true },
};

export const HostInLobby: Story = {
  args: {
    members: MEMBERS.map((member, index) => ({
      ...member,
      isYou: index === 1,
      devices: {
        connected: member.isHost
          ? []
          : [{ here: index === 1, inControl: null }],
        controllerAbsent: false,
      },
    })),
    guest: true,
  },
};

/** Without a connection this device cannot tell who else is there. */
export const Offline: Story = {
  args: {
    members: MEMBERS.map((member) => ({
      ...member,
      idle: false,
      devices: member.isYou ? null : ('unknown' as const),
    })),
  },
  play: async ({ canvasElement }) => {
    const sheet = within(
      await within(canvasElement.ownerDocument.body).findByRole('dialog')
    );
    await expect(sheet.getAllByText('Offline')).toHaveLength(1);
    await expect(sheet.getAllByText('–')).toHaveLength(MEMBERS.length - 1);
  },
};

export const HostOffline: Story = {
  args: { members: [], presenceOnly: true },
};

/** An empty roster offers one invitation. */
export const Empty: Story = { args: { members: [] } };

/** Open the invitation from an empty list and copy the link. */
export const ShareFromEmpty: Story = {
  args: { members: [] },
  play: async ({ args, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const sheet = await body.findByRole('dialog', {
      name: 'People in this space',
    });
    await userEvent.click(
      within(sheet).getByRole('button', { name: 'Invite people' })
    );
    const invite = await body.findByRole('dialog', { name: 'Invite people' });
    await expect(
      within(invite).getByRole('button', { name: 'Add person' })
    ).toBeVisible();
    await userEvent.click(
      within(invite).getByRole('button', { name: 'Copy link' })
    );
    await expect(args.onShare).toHaveBeenCalledTimes(1);
  },
};

/** A long name truncates; a profile not on this device shows a plain face. */
export const LongContent: Story = {
  args: {
    members: [
      ...MEMBERS,
      ...faces([LONG_NAME, UNSYNCED]).map((face) => ({
        ...face,
        isYou: false,
        devices: {
          connected: [{ here: false, inControl: true }],
          controllerAbsent: false,
        },
        idle: true,
        isHost: false,
      })),
    ],
  },
};

/** J8 from People: the host's Remove on a guest's row starts removing them. */
export const RemoveFromPeople: Story = {
  play: async ({ args, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const sheet = await body.findByRole('dialog', {
      name: 'People in this space',
    });
    const [remove] = within(sheet).getAllByRole('button', {
      name: /^Remove /,
    });
    await userEvent.click(present(remove, 'Remove button on a guest row'));
    await expect(args.onRemove).toHaveBeenCalledTimes(1);
  },
};

export const Settings: Story = {
  args: { settings: true, onRename: fn() },
  play: async ({ args, canvasElement }) => {
    const dialog = within(
      await within(canvasElement.ownerDocument.body).findByRole('dialog', {
        name: 'Space settings',
      })
    );
    const frame = dialog
      .getByRole('tab', { name: 'General' })
      .closest<HTMLElement>('[data-component="ModalContent"]');
    if (!frame) throw new Error('Space settings requires a modal frame');
    const height = frame.offsetHeight;
    await expect(height).toBeGreaterThan(0);
    await expect(
      dialog.getByRole('switch', { name: 'Show to people you may know' })
    ).toBeVisible();
    await userEvent.click(dialog.getByRole('tab', { name: 'People' }));
    await expect(dialog.getByText('You')).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: 'Invite people' })
    ).toBeVisible();
    await expect(dialog.queryByRole('tab', { name: 'Sharing' })).toBeNull();
    await expect(frame.offsetHeight).toBe(height);
    await userEvent.click(dialog.getByRole('tab', { name: 'Sound' }));
    await expect(
      dialog.getByRole('switch', { name: 'Game music' })
    ).toBeVisible();
    await expect(frame.offsetHeight).toBe(height);
    await userEvent.click(dialog.getByRole('tab', { name: 'General' }));
    await expect(frame.offsetHeight).toBe(height);
    await userEvent.click(dialog.getByRole('button', { name: 'Edit name' }));
    await expect(args.onRename).toHaveBeenCalled();
  },
};

/** Everyone in a space reaches its Settings: a guest lands on Sound, with no General tab. */
export const GuestSettings: Story = {
  args: { settings: true, guest: true },
  play: async ({ canvasElement }) => {
    const dialog = within(
      await within(canvasElement.ownerDocument.body).findByRole('dialog', {
        name: 'Space settings',
      })
    );
    await expect(dialog.getByRole('tab', { name: 'Sound' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await expect(dialog.queryByRole('tab', { name: 'General' })).toBeNull();
    await expect(
      dialog.getByRole('switch', { name: 'Game music' })
    ).toBeVisible();
  },
};

export const ReportPlayer: Story = {
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const action = await body.findAllByRole('button', {
      name: /Block or report /,
    });
    await userEvent.click(present(action[0], 'another player'));
    await userEvent.click(await body.findByText('Suspected cheating'));
    await expect(await body.findByText('Send report')).toBeVisible();
  },
};
