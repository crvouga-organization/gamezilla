import { Handles } from '@libs/test-ids-shared-ts/handles';
import type { JSX } from '@solidjs/web';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { RemoveSpacePersonStep } from './remove-space-person-step';
import {
  SpaceManagementView,
  type SpaceManagementViewProps,
} from './space-management-view';
import { withSpaceScreenBehind } from './space-screen-behind.example';
import { HOSTED_SPACE, JORDAN, LONG_NAME } from './spaces-story.example';

function RemovePersonStory(props: {
  readonly sheet: SpaceManagementViewProps;
  readonly name: string;
  readonly operation?: (() => Promise<void>) | undefined;
}): JSX.Element {
  return (
    <>
      <SpaceManagementView
        page={props.sheet.page}
        onNavigate={props.sheet.onNavigate}
        onClose={props.sheet.onClose}
        people={props.sheet.people}
        presenceOnly={props.sheet.presenceOnly}
        spaceName={props.sheet.spaceName}
        onRename={props.sheet.onRename}
        canManage={props.sheet.canManage}
      />
      <RemoveSpacePersonStep
        visible
        name={props.name}
        onClose={props.sheet.onClose}
        operation={props.operation ?? fn(() => Promise.resolve())}
      />
    </>
  );
}

const meta = {
  id: 'screens-spaces-remove-person',
  title: 'Screens/Space/Manage/Remove person',
  component: SpaceManagementView,
  tags: ['autodocs'],
  decorators: [withSpaceScreenBehind],
  parameters: { appRouter: true },
  args: {
    page: { area: 'people', tab: 'people' },
    onNavigate: fn(),
    spaceName: HOSTED_SPACE.title,
    people: null,
    onClose: fn(),
  },
  render: (args) => <RemovePersonStory sheet={args} name={JORDAN.name} />,
} satisfies Meta<typeof SpaceManagementView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The host confirms in a dialog over the page; they may join again by link. */
export const Confirm: Story = {};

/** A long name wraps on its own line instead of widening the dialog. */
export const LongName: Story = {
  render: (args) => <RemovePersonStory sheet={args} name={LONG_NAME.name} />,
};

/** The removal went through: the dialog names who left and that the link still lets them back in. */
export const Removed: Story = {
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(await body.findByTestId(Handles.spaceRemoveConfirm));
    await expect(
      await body.findByTestId(Handles.spaceRemoveSuccess)
    ).toHaveTextContent(`${JORDAN.name} removed`);
  },
};

/** The removal was refused: the dialog says why and keeps the retry in place. */
export const RemoveFailed: Story = {
  render: (args) => (
    <RemovePersonStory
      sheet={args}
      name={JORDAN.name}
      operation={() =>
        Promise.reject(new Error('You are offline. Try again when connected.'))
      }
    />
  ),
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(await body.findByTestId(Handles.spaceRemoveConfirm));
    await expect(await body.findByText("Couldn't remove person")).toBeVisible();
    await expect(
      body.getByText('You are offline. Try again when connected.')
    ).toBeVisible();
  },
};
