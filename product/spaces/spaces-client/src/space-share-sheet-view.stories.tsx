import { explained } from '@platform/ui-semantic-client/semantic-content';
import { Restriction } from '@platform/ui-semantic-client/semantic-state';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { RemoveSpacePersonStep } from './remove-space-person-step';
import {
  exampleAddition,
  SharingExample,
  type SharingExampleProps,
} from './space-management.example';
import { withSpaceScreenBehind } from './space-screen-behind.example';
import type { SpaceAddOutcome } from './space-share-add-people-view';
import { SpaceSharingPanel } from './space-sharing-panel';
import { AVERY, JORDAN, MORGAN, PLAYBOT } from './spaces-story.example';

const onPickPerson = fn();
const onRetryAdd = fn();

function addPeopleSlots(denied?: () => JSX.Element, outcome?: SpaceAddOutcome) {
  return exampleAddition({
    person: MORGAN,
    onPick: onPickPerson,
    onRetry: onRetryAdd,
    denied,
    outcome,
  });
}

function withSlots(
  args: SharingExampleProps,
  slots: {
    readonly addPeople?: () => {
      readonly trigger: JSX.Element;
      readonly feedback: JSX.Element;
    };
  }
): JSX.Element {
  const add = slots.addPeople?.();
  const [prepared, setPrepared] = createSignal(false);
  const prepare = async () => {
    await args.onPrepare?.();
    setPrepared(true);
  };
  return (
    <SharingExample
      initialPage={args.initialPage}
      audience={args.audience}
      onPrepare={args.onPrepare && !prepared() ? prepare : undefined}
      localOnly={args.localOnly && !prepared()}
      onShare={args.onShare}
      shareMode={args.shareMode}
      canManage={args.canManage}
      peopleStatus={args.peopleStatus}
      people={args.people}
      hostId={args.hostId}
      viewerId={args.viewerId}
      onRemovePerson={args.onRemovePerson}
      onClose={args.onClose}
      anyoneCanFind={args.anyoneCanFind}
      addPeople={add?.trigger}
      addPeopleFeedback={add?.feedback}
    />
  );
}

function RemovingJordan(props: {
  readonly args: SharingExampleProps;
}): JSX.Element {
  const add = addPeopleSlots();
  return (
    <>
      <SharingExample
        onShare={props.args.onShare}
        shareMode={props.args.shareMode}
        canManage={props.args.canManage}
        peopleStatus={props.args.peopleStatus}
        people={props.args.people}
        hostId={props.args.hostId}
        viewerId={props.args.viewerId}
        onRemovePerson={props.args.onRemovePerson}
        onClose={props.args.onClose}
        addPeople={add.trigger}
        addPeopleFeedback={add.feedback}
      />
      <RemoveSpacePersonStep
        visible
        name={JORDAN.name}
        onClose={fn()}
        operation={fn(() => Promise.resolve())}
      />
    </>
  );
}

const meta = {
  id: 'screens-spaces-share',
  title: 'Screens/Space/Manage/Share',
  component: SpaceSharingPanel,
  tags: ['autodocs'],
  decorators: [withSpaceScreenBehind],
  parameters: {
    appRouter: true,
    controls: { exclude: ['people', 'addPeople', 'addPeopleFeedback'] },
  },
  args: {
    onClose: fn(),
    onShare: fn(() => Promise.resolve()),
    shareMode: 'copy',
    initialPage: { area: 'invite', tab: 'people' },
    canManage: true,
    peopleStatus: 'ready',
    people: [AVERY, JORDAN, PLAYBOT],
    hostId: AVERY.id,
    viewerId: AVERY.id,
    onRemovePerson: fn(),
  },
  render: (args) => withSlots(args, { addPeople: () => addPeopleSlots() }),
} satisfies Meta<SharingExampleProps>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The host can invite by name or by link without changing discovery. */
export const Host: Story = {
  args: { initialPage: { area: 'people', tab: 'people' } },
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const roster = await body.findByRole('dialog', {
      name: 'People in this space',
    });
    const open = within(roster).getByRole('button', { name: 'Invite people' });
    await userEvent.click(open);
    const invite = within(
      await body.findByRole('dialog', { name: 'Invite people' })
    );
    await expect(
      invite.getByRole('button', { name: 'Add person' })
    ).toBeVisible();
    await expect(
      invite.getByRole('button', { name: 'Copy link' })
    ).toBeVisible();
    await expect(invite.queryByRole('switch')).toBeNull();
    await userEvent.keyboard('{Escape}');
    await expect(within(roster).getByText(JORDAN.name)).toBeVisible();
  },
};

export const PrivateSpace: Story = {
  args: { audience: { visibility: 'private', anyone: false } },
  play: async ({ canvasElement }) => {
    const invite = await within(canvasElement.ownerDocument.body).findByRole(
      'dialog',
      {
        name: 'Invite people',
      }
    );
    await expect(invite).toHaveTextContent('This space is private.');
    await expect(invite).not.toHaveTextContent('Anyone with the link');
  },
};

export const OnThisDevice: Story = {
  args: {
    people: [AVERY],
    localOnly: true,
    onPrepare: fn(async () => undefined),
    audience: { visibility: 'private', anyone: false },
  },
};

export const PrepareLink: Story = {
  ...OnThisDevice,
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const invite = within(
      await body.findByRole('dialog', { name: 'Invite people' })
    );
    const guidance = /see this space on your other devices/i;
    await expect(invite.getByText(guidance)).toBeVisible();
    await userEvent.click(invite.getByRole('button', { name: 'Prepare link' }));
    await expect(await invite.findByText('Link ready')).toBeVisible();
    await expect(invite.queryByText(guidance)).toBeNull();
    await expect(invite.getByText(/This space is private/)).toBeVisible();
    await expect(
      invite.getByRole('button', { name: 'Copy link' })
    ).toBeVisible();
  },
};

/** The host has let anyone find the space: likely friends see it in Explore. */
export const AnyoneCanFind: Story = { args: { anyoneCanFind: true } };

/** Only the host changes discovery in General settings. */
export const LetAnyoneFind: Story = {
  args: { initialPage: { area: 'settings', tab: 'general' } },
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const choice = await body.findByRole('switch', {
      name: 'Show to people you may know',
    });
    await expect(choice).not.toBeChecked();
    await userEvent.click(choice);
    await expect(choice).toBeChecked();
  },
};

/** A guest can copy a link without managing membership or discovery. */
export const Guest: Story = {
  args: { canManage: false, viewerId: JORDAN.id },
  parameters: { spaceBehind: 'guest' },
  render: (args) => withSlots(args, {}),
};

/** J5 as a guest: Copy link copies the space's link when no native share sheet exists. */
export const GuestCopiesLink: Story = {
  args: { canManage: false, viewerId: JORDAN.id },
  parameters: { spaceBehind: 'guest' },
  render: (args) => withSlots(args, {}),
  play: async ({ args, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const sheet = await body.findByRole('dialog', {
      name: 'Invite people',
    });
    await expect(within(sheet).queryByRole('tab')).toBeNull();
    await userEvent.click(
      within(sheet).getByRole('button', { name: 'Copy link' })
    );
    await expect(args.onShare).toHaveBeenCalledTimes(1);
    await expect(await body.findByTestId('toast')).toHaveTextContent(
      'Link copied'
    );
  },
};

/** People with access are still being read. */
export const Loading: Story = {
  args: {
    initialPage: { area: 'people', tab: 'people' },
    peopleStatus: 'loading',
    people: [],
  },
};

/** The host's own row comes before the invitation. */
export const Empty: Story = {
  args: { initialPage: { area: 'people', tab: 'people' }, people: [AVERY] },
};

/** An addition went through: a line under the action bar says who was added. */
export const Added: Story = {
  args: { people: [AVERY, JORDAN, PLAYBOT, MORGAN] },
  render: (args) =>
    withSlots(args, {
      addPeople: () =>
        addPeopleSlots(undefined, { kind: 'added', name: MORGAN.name }),
    }),
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await expect(
      await body.findByTestId(Handles.spaceAddSuccess)
    ).toHaveTextContent('morgan added');
  },
};

/** An addition was refused: a line under the action bar says why, with a retry. */
export const AddFailed: Story = {
  render: (args) =>
    withSlots(args, {
      addPeople: () =>
        addPeopleSlots(undefined, {
          kind: 'failed',
          name: MORGAN.name,
          failure: explained(
            "Couldn't reach the server. Check your connection and try again."
          ),
        }),
    }),
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(await body.findByTestId(Handles.spaceAddRetry));
    await expect(onRetryAdd).toHaveBeenCalled();
  },
};

/** The host may not search people: the denial stands in below the action bar. */
export const SearchDenied: Story = {
  render: (args) =>
    withSlots(args, {
      addPeople: () =>
        addPeopleSlots(() => (
          <Restriction
            scope="task"
            denial={{
              subject: 'permission',
              title: 'Sign in to find people',
              body: 'Sign in to look for someone by name.',
              action: { label: 'Sign in', onPress: fn() },
              dataSet: {
                testid: 'permission-denial',
                reason: 'requires_account',
              },
            }}
          />
        )),
    }),
};

/** Remove asks first, in a dialog of its own over People. */
export const RemoveConfirm: Story = {
  render: (args) => <RemovingJordan args={args} />,
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const dialog = await body.findByRole('dialog', { name: 'Remove person?' });
    await expect(
      within(dialog).getByTestId(Handles.spaceRemoveConfirm)
    ).toBeVisible();
  },
};

/** Remove on a guest's row asks the host to confirm. */
export const PressRemove: Story = {
  args: { initialPage: { area: 'people', tab: 'people' } },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId(`space-remove-person-${JORDAN.id}`)
    );
    await expect(args.onRemovePerson).toHaveBeenCalledWith(JORDAN);
  },
};

/** J5: the host taps Add person and picks a friend; they are added. */
export const AddFriend: Story = {
  render: (args) => withSlots(args, { addPeople: () => addPeopleSlots() }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId(Handles.spaceAddTrigger));
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await body.findByTestId(Handles.spaceAddPerson(MORGAN.id))
    );
    await expect(onPickPerson).toHaveBeenCalled();
    await expect(
      await body.findByTestId(Handles.spaceAddSuccess)
    ).toHaveTextContent('morgan added');
  },
};
