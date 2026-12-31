import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { OpeningWorkspace } from './opening';

const sampleRoutes = [
  {
    name: 'Spaces',
    label: 'Spaces',
    destination: 'spaces' as const,
    testID: 'tab-spaces',
  },
  {
    name: 'Search',
    label: 'Search',
    destination: 'search' as const,
    testID: 'tab-search',
  },
  {
    name: 'ProfileTab',
    label: 'Profile',
    destination: 'profile' as const,
    testID: 'tab-profile',
  },
] as const;

const meta = {
  id: 'templates-opening-workspace',
  title: 'Templates/OpeningWorkspace',
  component: OpeningWorkspace,
  tags: ['autodocs'],
  args: {
    product: 'Acme',
    navLabel: 'Navigation',
    breadcrumbLabel: 'Breadcrumb',
    title: 'Spaces',
    actionLabel: 'New space',
    actionTestId: 'space-start',
    onAction: fn(),
    topicsLabel: 'Spaces filter',
    topics: [
      { value: 'active', label: 'Active', badge: 0 },
      { value: 'discover', label: 'Discover' },
    ],
    currentTopic: 'active',
    onSelectTopic: fn(),
    emptyTitle: 'No spaces yet',
    emptyBody:
      'Choose New space to pick a game. Play solo or invite friends with a link.',
    emptyAction: { label: 'Play now', testId: 'play-now', onPress: fn() },
    listReadyTestId: 'spaces-list-ready',
    routes: sampleRoutes,
    currentRoute: (route) => route.name === 'Spaces',
    onSelectRoute: fn(),
  },
} satisfies Meta<typeof OpeningWorkspace>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Cold-start opening shell displaying the empty Spaces lobby before full runtime hydration. */
export const Default: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole('heading', { name: 'Spaces' })
    ).toBeTruthy();
    await expect(
      canvas.getByRole('button', { name: 'New space' })
    ).toBeTruthy();
    await expect(canvas.getByText('No spaces yet')).toBeTruthy();
    await userEvent.click(canvas.getByRole('button', { name: 'Play now' }));
    await expect(args.emptyAction?.onPress).toHaveBeenCalledTimes(1);
  },
};
