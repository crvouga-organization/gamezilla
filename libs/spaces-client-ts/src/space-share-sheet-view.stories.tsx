import { Handles } from '@libs/test-ids-shared-ts/handles';
import { Restriction } from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { RemoveSpacePersonStep } from './remove-space-person-step';
import type { SharingExampleProps } from './space-management.example';
import { SharingExample } from './space-management.example';
import { withSpaceScreenBehind } from './space-screen-behind.example';
import type { SpaceAddOutcome } from './space-share-add-people-view';
import { SpaceShareAddPeopleView } from './space-share-add-people-view';
import { SpaceSharingPanel } from './space-sharing-panel';
import { AVERY, JORDAN, MORGAN, PLAYBOT } from './spaces-story.example';

const onPickPerson = fn();
const onRetryAdd = fn();

function addPeople(
  denied?: () => JSX.Element,
  outcome?: SpaceAddOutcome
): JSX.Element {
  return (
    <SpaceShareAddPeopleView
      query=""
      onQueryChange={fn()}
      candidates={[{ ...MORGAN, searchText: MORGAN.name }]}
      searching={false}
      adding={false}
      access={denied ? { allowed: false, notice: denied() } : { allowed: true }}
      onPick={onPickPerson}
      outcome={outcome}
      onRetry={onRetryAdd}
    />
  );
}

function withSlots(
  args: SharingExampleProps,
  slots: {
    readonly addPeople?: () => JSX.Element;
  }
): JSX.Element {
  return (
    <SharingExample
      onCopyLink={args.onCopyLink}
      canManage={args.canManage}
      peopleStatus={args.peopleStatus}
      people={args.people}
      hostId={args.hostId}
      viewerId={args.viewerId}
      onRemovePerson={args.onRemovePerson}
      onClose={args.onClose}
      addPeople={slots.addPeople?.()}
    />
  );
}

function RemovingJordan(props: {
  readonly args: SharingExampleProps;
}): JSX.Element {
  return (
    <>
      <SharingExample
        onCopyLink={props.args.onCopyLink}
        canManage={props.args.canManage}
        peopleStatus={props.args.peopleStatus}
        people={props.args.people}
        hostId={props.args.hostId}
        viewerId={props.args.viewerId}
        onRemovePerson={props.args.onRemovePerson}
        onClose={props.args.onClose}
        addPeople={addPeople()}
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
    controls: { exclude: ['people', 'addPeople'] },
  },
  args: {
    onClose: fn(),
    onCopyLink: fn(() => Promise.resolve()),
    canManage: true,
    peopleStatus: 'ready',
    people: [AVERY, JORDAN, PLAYBOT],
    hostId: AVERY.id,
    viewerId: AVERY.id,
    onRemovePerson: fn(),
  },
  render: (args) => withSlots(args, { addPeople: () => addPeople() }),
} satisfies Meta<SharingExampleProps>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The host: copy the link, add people, remove anyone but themself. */
export const Host: Story = {};

/** A guest: the link and who has access, nothing to manage. */
export const Guest: Story = {
  args: { canManage: false, viewerId: JORDAN.id },
  parameters: { spaceBehind: 'guest' },
  render: (args) => withSlots(args, {}),
};

/** J5 as a guest: Copy link copies the space's link and a toast says it did. */
export const GuestCopiesLink: Story = {
  args: { canManage: false, viewerId: JORDAN.id },
  parameters: { spaceBehind: 'guest' },
  render: (args) => withSlots(args, {}),
  play: async ({ args, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const sheet = await body.findByRole('dialog', {
      name: 'People in this space',
    });
    await userEvent.click(
      within(sheet).getByRole('button', { name: 'Copy link' })
    );
    await expect(args.onCopyLink).toHaveBeenCalledTimes(1);
    await expect(await body.findByTestId('toast')).toHaveTextContent(
      'Link copied'
    );
  },
};

/** People with access are still being read. */
export const Loading: Story = {
  args: { peopleStatus: 'loading', people: [] },
};

/** Nobody added yet: the host's own row, and the list points at the link. */
export const Empty: Story = { args: { people: [AVERY] } };

/** An addition went through: a line under the search says who was added. */
export const Added: Story = {
  args: { people: [AVERY, JORDAN, PLAYBOT, MORGAN] },
  render: (args) =>
    withSlots(args, {
      addPeople: () =>
        addPeople(undefined, { kind: 'added', name: MORGAN.name }),
    }),
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await expect(
      await body.findByTestId(Handles.spaceAddSuccess)
    ).toHaveTextContent('morgan added');
  },
};

/** An addition was refused: a line under the search says why, with a retry. */
export const AddFailed: Story = {
  render: (args) =>
    withSlots(args, {
      addPeople: () =>
        addPeople(undefined, {
          kind: 'failed',
          name: MORGAN.name,
          reason:
            "Couldn't reach the server. Check your connection and try again.",
        }),
    }),
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(await body.findByTestId(Handles.spaceAddRetry));
    await expect(onRetryAdd).toHaveBeenCalled();
  },
};

/** The host may not search people: the denial stands in for results. */
export const SearchDenied: Story = {
  render: (args) =>
    withSlots(args, {
      addPeople: () =>
        addPeople(() => (
          <Restriction
            scope="task"
            denial={{
              subject: 'permission',
              title: 'Sign in to find people',
              body: 'Searching people needs an account. Copy the link to invite anyone now.',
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

/** Remove asks first, in a dialog of its own over the Share dialog. */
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
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId(`space-remove-person-${JORDAN.id}`)
    );
    await expect(args.onRemovePerson).toHaveBeenCalledWith(JORDAN);
  },
};

/** J5: the host searches a friend and picks them; they are added. */
export const AddFriend: Story = {
  render: (args) => withSlots(args, { addPeople: () => addPeople() }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId(Handles.spaceAddTrigger));
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await body.findByTestId(Handles.spaceAddPerson(MORGAN.id))
    );
    await expect(onPickPerson).toHaveBeenCalled();
  },
};
