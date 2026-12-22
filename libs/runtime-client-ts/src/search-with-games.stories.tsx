import { withShippedModeration } from '@libs/moderation-client-ts/moderation-story.example';
import { SearchScreenView } from '@libs/search-client-ts/search-screen-view';
import type { QuickPlay } from '@libs/spaces-client-ts/use-quick-play';
import type { JSX } from '@solidjs/web';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { QuickPlayGames } from './quick-play-games';
import { useGamesNamed } from './search-with-games';

const NOBODY = {
  searching: false,
  needsConnection: false,
  failed: false,
  results: [],
};

type SearchedProps = {
  readonly query: string;
  readonly onPlay: QuickPlay['play'];
};

function Searched(props: SearchedProps): JSX.Element {
  const games = useGamesNamed(
    () => props.query,
    (game, kind) => props.onPlay(game, kind)
  );
  return (
    <SearchScreenView
      query={props.query}
      recentQueries={[]}
      games={games()}
      search={NOBODY}
      renderUserRow={() => null}
      onQueryChange={() => undefined}
      onSelectRecent={() => undefined}
      onClearRecent={() => undefined}
    />
  );
}

const meta = {
  id: 'screens-search-games',
  title: 'Screens/Search/Games',
  component: Searched,
  decorators: [withShippedModeration],
  parameters: { appRouter: true },
  args: { query: 'chess', onPlay: fn() },
  render: (args) => (
    <QuickPlayGames>
      <Searched query={args.query} onPlay={args.onPlay} />
    </QuickPlayGames>
  ),
} satisfies Meta<typeof Searched>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A game answers its own name, so nobody by that name is only a note. */
export const GameByName: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', {
        name: 'Find a person to play Chess',
      })
    );
    await expect(args.onPlay).toHaveBeenCalledWith('chess', 'person');
    await expect(canvas.getByText('No people by that name.')).toBeVisible();
    await expect(canvas.queryByText('No people found')).not.toBeInTheDocument();
  },
};

/** Asking for puzzles lists the games that have them. */
export const Puzzles: Story = {
  args: { query: 'puzzles' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Sokoban puzzle')).toBeVisible();
  },
};
