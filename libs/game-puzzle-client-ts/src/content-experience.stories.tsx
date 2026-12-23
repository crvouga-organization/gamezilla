import type { WatchedContentAttempt } from '@libs/game-puzzle-shared-ts/content-trail-selection';
import type { ContentSection } from '@libs/puzzle-draft-client-ts/content-places';
import type {
  PuzzleContentClient,
  RoomPuzzlePack,
} from '@libs/puzzle-draft-client-ts/puzzle-content-client';
import { StoryCountingPreview } from '@libs/puzzle-workspace-client-ts/content-story.example';
import { SpacesNavProvider } from '@libs/spaces-client-ts/spaces-nav-context';
import { createRouter, memoryHistory } from '@solidjs/router';
import { Show, untrack } from 'solid-js';
import { expect, fn, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { ContentExperience } from './content-experience';
import {
  COUNTING,
  COUNTING_CLIENT,
  COUNTING_CONTENT,
} from './content-story-counting.example';
import type { StoryTables } from './content-story-engine.example';
import { StoryDevice } from './content-story-game.example';
import { StorySpace, spaceTables } from './content-story-space.example';

type ExperienceStoryProps = {
  readonly role: 'host' | 'guest' | 'unknown' | null;
  readonly section: ContentSection;
  readonly tables?: StoryTables | undefined;
  readonly watched?: WatchedContentAttempt | null | undefined;
  readonly room?: RoomPuzzlePack | undefined;
};

const ROOM: RoomPuzzlePack = {
  title: 'Count together',
  description: 'Everyone in the space counts on one board.',
  items: [
    { id: 1, title: 'Count to 5', hint: 'One or two steps at a time.' },
    { id: 2, title: 'Count to 7', hint: 'One or two steps at a time.' },
  ],
  selected: 1,
  solved: [],
  complete: false,
  status: 'Two people are counting.',
  disabled: false,
  occupied: true,
  seat: 0,
  vacant: 1,
  canUndo: true,
  canRestart: true,
  Board: () => <StoryCountingPreview definition="target:5" />,
  select: fn(),
  take: fn(),
  leave: fn(),
  undo: fn(),
  restart: fn(),
};

function clientWith(room: RoomPuzzlePack | undefined): PuzzleContentClient {
  return room === undefined
    ? COUNTING_CLIENT
    : { ...COUNTING_CLIENT, useRoomPack: () => room };
}

function ExperienceStory(props: ExperienceStoryProps) {
  const client = clientWith(untrack(() => props.room));
  const Router = createRouter({
    routes: [
      {
        path: '*',
        component: () => (
          <ContentExperience
            gameId={COUNTING}
            title="Counting"
            content={COUNTING_CONTENT}
            client={client}
            section={props.section}
            onBack={() => undefined}
          />
        ),
      },
    ],
    history: memoryHistory(),
  });
  const game = () => <Router>{(route) => route.children}</Router>;
  return (
    <StoryDevice
      tables={{ ...spaceTables(props.role ?? 'unknown'), ...props.tables }}
    >
      <Show
        when={props.role !== null}
        fallback={<SpacesNavProvider>{game()}</SpacesNavProvider>}
      >
        <StorySpace watched={props.watched}>{game()}</StorySpace>
      </Show>
    </StoryDevice>
  );
}

const meta = {
  id: 'screens-puzzle-packs-in-a-space',
  title: 'Screens/Space/Puzzle packs/In a space',
  component: ContentExperience,
  render: (args) => (
    <ExperienceStory
      role={args.role}
      section={args.section}
      tables={args.tables}
      watched={args.watched}
      room={args.room}
    />
  ),
  parameters: {
    appRouter: true,
    appViewport: true,
    controls: { disable: true },
  },
  args: { role: 'guest', section: 'play' },
} satisfies Meta<ExperienceStoryProps>;
export default meta;
type Story = StoryObj<Omit<typeof meta, 'component'>>;

const stillReading: StoryTables = {
  puzzle_content_documents: () => null,
  puzzle_content_attempts: () => null,
};

/** The packs are still being read from the device. */
export const LoadingPacks: Story = {
  args: { role: null, tables: stillReading },
};

/** Whether the person hosts this space is not known yet. */
export const LoadingRole: Story = { args: { role: 'unknown' } };

/** A guest before the host starts a puzzle. */
export const WaitingForHost: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByTestId(
        'content-puzzle-waiting-for-host'
      )
    ).toBeVisible();
  },
};

/** A guest while the host is in the puzzle builder. */
export const HostBuilding: Story = {
  ...WaitingForHost,
  args: { section: 'build' },
};

/** A guest while the host looks through past puzzles. */
export const HostInHistory: Story = {
  ...WaitingForHost,
  args: { section: 'history' },
};

/** A guest watches the puzzle the host is playing. */
export const WatchingHost: Story = {
  args: {
    watched: {
      game: COUNTING,
      attemptId: 'host-attempt',
      sourceId: 'count-to-7',
      packRevisionId: 'first-counts',
      positionId: 'host-position',
      definition: 'target:7',
      state: '4',
      title: 'Count to 7',
      difficulty: 'Medium',
      description: 'One or two steps at a time.',
      complete: false,
      packComplete: false,
      playtest: false,
      hintsUsed: 0,
      pack: { title: 'First counts', position: 2, total: 3 },
    },
  },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByTestId('content-attempt-watching')
    ).toBeVisible();
  },
};

/** The host plays the puzzle the whole space shares. */
export const SharedPuzzleHost: Story = { args: { role: 'host', room: ROOM } };

/** A guest watches the shared puzzle, with a seat still free to join. */
export const SharedPuzzleGuest: Story = {
  args: { room: { ...ROOM, seat: -1 } },
};
