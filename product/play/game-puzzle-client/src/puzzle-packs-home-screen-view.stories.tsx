import { expect, userEvent, waitFor, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { PuzzlePacksHomeScreenView } from './puzzle-packs-home-screen-view';
import {
  COUNT_TO_SEVEN,
  COUNTING_STARTER,
  CREATE_DENIAL,
  LIBRARY_STORY_ARGS,
  LIBRARY_STORY_EMPTY,
  LIBRARY_STORY_PARAMETERS,
  withLibraryConnection,
} from './puzzle-packs-library-story.example';
import {
  MANY_STARTER_PACKS,
  NextPagePacksExample,
  PagedPacksExample,
} from './puzzle-packs-paging.example';

const meta = {
  id: 'screens-puzzle-packs-home',
  title: 'Screens/Space/Puzzle Practice/Puzzle Packs/Home',
  component: PuzzlePacksHomeScreenView,
  tags: ['autodocs'],
  parameters: LIBRARY_STORY_PARAMETERS,
  args: LIBRARY_STORY_ARGS,
} satisfies Meta<typeof PuzzlePacksHomeScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Puzzle Packs shows progress through each pack and packs published by others. */
export const Populated: Story = {};

/** A size typed on a keyboard finds a pack well beyond the first screen. */
export const FindPack: Story = {
  args: { bundledPacks: MANY_STARTER_PACKS },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const field = await canvas.findByRole('searchbox', {
      name: 'Search packs and puzzles',
    });
    const top = field.getBoundingClientRect().top;
    await expect(canvas.getByTestId('content-pack-continue')).toBeVisible();
    await userEvent.type(field, '14x14 grid');
    await expect(canvas.queryByTestId('content-pack-continue-card')).toBeNull();
    await expect(field).toHaveFocus();
    await expect(field.getBoundingClientRect().top).toBeCloseTo(top, 0);
    await expect(canvas.queryByText('From other players')).toBeNull();
    await userEvent.click(await canvas.findByText('Grid 14×14'));
    await expect(args.onOpenEdition).toHaveBeenCalledWith('bundled-grid-10');
  },
};

/** A search miss offers a way back to the full list without starting a puzzle. */
export const NoMatches: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(await canvas.findByRole('searchbox'), 'fourteen');
    await expect(
      await canvas.findByText('No matching packs or puzzles')
    ).toBeVisible();
    await expect(canvas.queryByTestId('content-pack-continue-card')).toBeNull();
    await userEvent.click(canvas.getByRole('button', { name: 'Clear search' }));
    await expect(canvas.getByRole('searchbox')).toHaveValue('');
    await expect(
      await canvas.findByTestId('content-pack-continue')
    ).toBeVisible();
  },
};

/** The stored library has not been read yet: one activity indicator. */
export const Loading: Story = { args: { status: 'loading' } };

/** Nothing at all yet: no packs and nothing published, so the one empty state with its art and the first thing to do. */
export const Empty: Story = {
  args: { ...LIBRARY_STORY_EMPTY, bundledPacks: [] },
};

/** The empty state's button opens Build puzzles. */
export const BuildFirst: Story = {
  args: { ...LIBRARY_STORY_EMPTY, bundledPacks: [] },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId('content-library-build-first')
    );
    await expect(args.onOpen).toHaveBeenCalledWith({ screen: 'creations' });
  },
};

/** Nothing to play and someone who may not build: the empty state without a button it could not honour. */
export const EmptySignedOut: Story = {
  args: {
    ...LIBRARY_STORY_EMPTY,
    bundledPacks: [],
    createDenial: CREATE_DENIAL,
  },
};

/** A first visit: only the shipped packs; no empty art under a list that has rows. */
export const StarterPacksOnly: Story = { args: LIBRARY_STORY_EMPTY };

/** Friends can reach their shared board without paging through solo puzzles. */
export const SolveTogether: Story = {
  args: {
    ...LIBRARY_STORY_EMPTY,
    bundledPacks: [
      ...MANY_STARTER_PACKS,
      {
        id: 'room-puzzles',
        document_id: 'room-puzzles',
        shared: true,
        kind: 'pack',
        title: 'Twin lanes',
        description: 'Move both crates',
        difficulty: '',
        progress: { completed: 1, total: 2 },
      },
    ],
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const room = await canvas.findByTestId('content-bundled-room-puzzles');
    await expect(room).toHaveTextContent('Solve with friends');
    await expect(room).toHaveTextContent('Twin lanes');
    await expect(room.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      canvas.getByTestId('content-starter-packs').getBoundingClientRect().top
    );
    await userEvent.click(room);
    await expect(args.onOpenEdition).toHaveBeenCalledWith('room-puzzles');
  },
};

/** A long list of packs, scrolled to its end with nothing more to load: no spinner. */
export const EndOfList: Story = {
  args: { bundledPacks: MANY_STARTER_PACKS },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByTestId('content-starter-packs');
    await expect(canvas.queryByTestId('content-more-published')).toBeNull();
  },
};

/** More published puzzles and packs wait on a further page: a spinner ends the list. */
export const MorePages: Story = {
  args: { more: { owned: false, attempts: false, published: true } },
};

/** The next page is arriving under a list that has rows: the spinner, never the empty art. */
export const LoadingMore: Story = {
  tags: ['settles-elsewhere'],
  render: () => <NextPagePacksExample />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('content-more-published')
    ).toBeVisible();
    await expect(canvas.queryByText('No published puzzles yet')).toBeNull();
  },
};

/** Scrolling loads each page ahead of the end; the spinner goes after the last page. */
export const LoadsAsYouScroll: Story = {
  render: () => <PagedPacksExample />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByTestId('content-more-published');
    await waitFor(async () => {
      const spinner = canvas.queryByTestId('content-more-published');
      spinner?.scrollIntoView();
      await expect(spinner).toBeNull();
    });
    await expect(canvas.queryByText('No published puzzles yet')).toBeNull();
  },
};

/** Syncing failed while online: the packs stay playable, reconnect retries. */
export const Failed: Story = {
  decorators: [
    withLibraryConnection({
      online: true,
      lastError: 'The server did not answer. Your changes are kept.',
    }),
  ],
};

/** Offline: the shipped packs and saved work stay on the device. */
export const Offline: Story = {
  decorators: [withLibraryConnection({ online: false, lastError: null })],
};

/** A published puzzle could not be started: why, with its retry, floating over the screen. */
export const PlayFailed: Story = {
  args: { playFailure: 'The attempt could not be saved. Try starting again.' },
};

/** Long pack names and descriptions wrap inside their rows. */
export const LongContent: Story = {
  args: {
    bundledPacks: [
      {
        ...COUNTING_STARTER,
        id: 'bundled-long',
        document_id: 'bundled-long',
        kind: 'pack',
        title: 'A starter pack whose name runs well past the end of its row',
        description:
          'A long description that keeps going to show how the caption behaves when an author writes a paragraph.',
        difficulty: '',
      },
    ],
    published: [
      {
        ...COUNT_TO_SEVEN,
        title:
          'Count all the way to ninety-nine without overshooting even once',
        description:
          'A long description that keeps going to show how the caption behaves when an author writes a paragraph instead of a sentence.',
        difficulty: 'Very difficult',
      },
    ],
  },
};

/** Pressing a pack opens its grid of puzzles. */
export const OpenPack: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const pack = COUNTING_STARTER;
    await userEvent.click(
      await canvas.findByTestId(`content-bundled-${pack.document_id}`)
    );
    await expect(args.onOpenEdition).toHaveBeenCalledWith(pack.id);
  },
};

/** Pressing a published puzzle on its own goes straight to its board. */
export const PlayPublished: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId(`content-published-${COUNT_TO_SEVEN.id}`)
    );
    await expect(args.onPlay).toHaveBeenCalledWith(COUNT_TO_SEVEN.id);
  },
};

/** Bringing the spinner into view asks for the next page. */
export const LoadMore: Story = {
  args: { more: { owned: false, attempts: false, published: true } },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const spinner = await canvas.findByTestId('content-more-published');
    spinner.scrollIntoView();
    await waitFor(() => expect(args.onMorePublished).toHaveBeenCalled());
  },
};

/** A pack left partway through a puzzle: that puzzle leads, at the board it was left on. */
export const ContinueInPack: Story = {
  args: {
    bundledPacks: [
      {
        ...COUNTING_STARTER,
        resume: {
          revisionId: COUNT_TO_SEVEN.id,
          title: 'Count to seven',
          preview: 'target:7',
        },
      },
    ],
  },
};
