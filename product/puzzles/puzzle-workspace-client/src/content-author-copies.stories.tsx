import { Continuation } from '@product/ui-records-client/listing';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import {
  ContentAuthorCopiesListView,
  type ContentAuthorCopy,
} from './content-author-copies-list';
import { ContentAuthorScreenView } from './content-author-screen-view';
import {
  AUTHOR_STORY_ARGS,
  AUTHOR_STORY_PACK,
  AUTHOR_STORY_PARAMETERS,
  renderAuthorStory,
  STORY_COPIES,
  StoryCopies,
} from './content-author-story.example';

const meta = {
  id: 'screens-puzzle-packs-builder-copies',
  title: 'Screens/Space/Puzzle Practice/Puzzle Packs/Builder draft copies',
  component: ContentAuthorScreenView,
  render: (args) => renderAuthorStory(args),
  parameters: AUTHOR_STORY_PARAMETERS,
  args: { ...AUTHOR_STORY_ARGS, place: { screen: 'copies' } },
} satisfies Meta<typeof ContentAuthorScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The draft's kept copies, the one being edited marked. */
export const Copies: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('content-use-copy-copy-current')
    ).not.toHaveTextContent('Use copy');
  },
};

/**
 * A new draft has one copy, the one being edited: said so, with nothing
 * to choose yet.
 */
export const OnlyCopy: Story = {
  render: (args) =>
    renderAuthorStory(args, {
      slots: () => ({
        keptCopies: <StoryCopies copies={STORY_COPIES.slice(0, 1)} />,
      }),
    }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('content-copies-explanation')
    ).toHaveTextContent('This is the only copy so far.');
  },
};

/** Another device kept a different copy: choosing one comes first. */
export const Conflicted: Story = {
  args: { conflicted: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const current = await canvas.findByTestId('content-use-copy-copy-current');
    await expect(current).toHaveTextContent('Editing now');
    await expect(current).toHaveTextContent('Use copy');
    await userEvent.click(current);
    const page = within(canvasElement.ownerDocument.body);
    await expect(
      await page.findByText('Keep working from “Count to seven”?')
    ).toBeVisible();
    await userEvent.click(page.getByRole('button', { name: 'Cancel' }));
  },
};

/** A pack's copies, by the titles they were saved under. */
export const Pack: Story = {
  args: AUTHOR_STORY_PACK,
  render: (args) =>
    renderAuthorStory(args, {
      slots: () => ({
        keptCopies: (
          <StoryCopies
            copies={[
              {
                id: 'pack-current',
                title: 'Weekend counts',
                difficulty: '',
                description: 'Three puzzles that get harder.',
                conflicted: false,
                validation: 'unchecked',
              },
              {
                id: 'pack-earlier',
                title: 'Weekend puzzles',
                difficulty: '',
                description: 'Two puzzles to start.',
                conflicted: false,
                validation: 'valid',
              },
            ]}
          />
        ),
      }),
    }),
};

/** Using another copy asks first, saying the other copies stay saved. */
export const ConfirmCopy: Story = {
  args: { conflicted: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId('content-use-copy-copy-earlier')
    );
    const page = within(canvasElement.ownerDocument.body);
    await expect(
      await page.findByText('Keep working from “Count to five”?')
    ).toBeVisible();
  },
};

/**
 * An edit is not saved yet: the other copies wait until it is, only the one
 * being edited stands out.
 */
export const UnsavedChanges: Story = {
  args: { save: { saving: false, dirty: true, error: null } },
  render: (args) =>
    renderAuthorStory(args, {
      slots: () => ({
        keptCopies: (
          <ContentAuthorCopiesListView
            copies={STORY_COPIES}
            currentId={STORY_COPIES[0]?.id ?? ''}
            disabled
            onSelect={fn()}
          />
        ),
      }),
    }),
};

const MANY_COPIES: readonly ContentAuthorCopy[] = [
  ...STORY_COPIES,
  {
    id: 'copy-untitled',
    title: '',
    difficulty: '',
    description: '',
    conflicted: false,
    validation: 'unchecked',
  },
  {
    id: 'copy-needs-changes',
    title: 'Count to seven, the long way round through every number',
    difficulty: 'Medium',
    description:
      'Reach seven exactly, but only one step at a time, and never skip a number on the way there even when a bigger step would land on it.',
    conflicted: false,
    validation: 'invalid',
  },
  {
    id: 'copy-first',
    title: 'Count to three',
    difficulty: 'Easy',
    description: 'The very first try.',
    conflicted: true,
    validation: 'valid',
  },
];

/**
 * Many kept copies, a further page still to read: an untitled one, one that
 * needs changes, long details clipped to two lines.
 */
export const ManyCopies: Story = {
  render: (args) =>
    renderAuthorStory(args, {
      slots: () => ({
        keptCopies: (
          <ContentAuthorCopiesListView
            copies={MANY_COPIES}
            currentId={MANY_COPIES[0]?.id ?? ''}
            disabled={false}
            onSelect={fn()}
            more={
              <Continuation
                page={{ hasMore: () => true, more: fn() }}
                loadedCount={MANY_COPIES.length}
                label="Loading more draft copies"
              />
            }
          />
        ),
      }),
    }),
};
