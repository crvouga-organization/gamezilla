import { expect, fn, within } from 'storybook/test';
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
      'Pick a game to play now. Spaces you start and spaces friends share with you show up here.',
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
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole('heading', { name: 'Spaces' })
    ).toBeTruthy();
    await expect(
      canvas.getByRole('button', { name: 'New space' })
    ).toBeTruthy();
    await expect(canvas.getByText('No spaces yet')).toBeTruthy();
  },
};

/** What the product puts first stands above the list, where it stays once the app runs. */
export const WithLead: Story = {
  render: (args) => (
    <OpeningWorkspace
      product={args.product}
      navLabel={args.navLabel}
      breadcrumbLabel={args.breadcrumbLabel}
      title={args.title}
      actionLabel={args.actionLabel}
      actionTestId={args.actionTestId}
      onAction={args.onAction}
      topicsLabel={args.topicsLabel}
      topics={args.topics}
      currentTopic={args.currentTopic}
      onSelectTopic={args.onSelectTopic}
      emptyTitle={args.emptyTitle}
      emptyBody={args.emptyBody}
      listReadyTestId={args.listReadyTestId}
      routes={args.routes}
      currentRoute={args.currentRoute}
      onSelectRoute={args.onSelectRoute}
      lead={() => (
        <p class="text textBody">Something to do right away</p>
      )}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const lead = await canvas.findByText('Something to do right away');
    const list = canvas.getByText('No spaces yet');
    await expect(lead.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      list.getBoundingClientRect().top
    );
  },
};
