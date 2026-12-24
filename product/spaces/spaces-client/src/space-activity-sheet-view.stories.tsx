import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import {
  type SpaceActivityDay,
  type SpaceActivityRow,
  SpaceActivitySheetView,
} from './space-activity-sheet-view';
import { withSpaceScreenBehind } from './space-screen-behind.example';

type RowKind = 'people' | 'games';

type StoryRow = SpaceActivityRow & { readonly kind: RowKind };

type ExampleEvent = Pick<StoryRow, 'kind' | 'event'>;

const JOINED: ExampleEvent = { kind: 'people', event: 'arrived' };
const LEFT: ExampleEvent = { kind: 'people', event: 'left' };
const AWAY: ExampleEvent = { kind: 'people', event: 'away' };
const BACK: ExampleEvent = { kind: 'people', event: 'back' };
const RENAMED: ExampleEvent = { kind: 'people', event: 'renamed' };
const CHOSE: ExampleEvent = { kind: 'games', event: 'chose' };
const BOT_GAME: ExampleEvent = { kind: 'games', event: 'bot-game' };
const SEATED: ExampleEvent = { kind: 'games', event: 'seated' };
const INVITED: ExampleEvent = { kind: 'games', event: 'invited' };
const READY: ExampleEvent = { kind: 'games', event: 'ready' };
const STARTED: ExampleEvent = { kind: 'games', event: 'started' };
const MOVED: ExampleEvent = { kind: 'games', event: 'moved' };
const WON: ExampleEvent = { kind: 'games', event: 'won' };

function row(
  id: string,
  text: string,
  time: string,
  look: ExampleEvent
): StoryRow {
  return { id, text, time, ...look };
}

const TODAY: readonly StoryRow[] = [
  row('t1', 'avery won the game', '9:12 PM', WON),
  row('t2', 'jordan_plays played Qxf7#', '9:11 PM', MOVED),
  row('t3', 'morgan stepped away', '9:04 PM', AWAY),
  row('t4', 'The game started', '8:47 PM', STARTED),
  row('t5', 'jordan_plays is ready', '8:46 PM', READY),
  row('t6', 'jordan_plays took a seat', '8:45 PM', SEATED),
  row('t7', 'avery chose Chess', '8:44 PM', CHOSE),
  row('t8', 'morgan joined', '8:41 PM', JOINED),
  row('t9', 'jordan_plays joined', '8:40 PM', JOINED),
];

const YESTERDAY: readonly StoryRow[] = [
  row('y1', 'robin_42 left', '11:30 PM', LEFT),
  row('y2', 'avery set up a game against a bot', '10:02 PM', BOT_GAME),
  row('y3', 'avery renamed the space to Friday game night', '9:58 PM', RENAMED),
  row('y4', 'robin_42 is back', '9:20 PM', BACK),
];

function days(kind?: RowKind): readonly SpaceActivityDay[] {
  const keep = (rows: readonly StoryRow[]) =>
    rows.filter((each) => kind === undefined || each.kind === kind);
  return [
    { key: 'today', label: 'Today', rows: keep(TODAY) },
    { key: 'yesterday', label: 'Yesterday', rows: keep(YESTERDAY) },
  ].filter((day) => day.rows.length > 0);
}

const LONG_NAME = 'a_really_long_username_that_goes';

const meta = {
  id: 'screens-space-activity',
  title: 'Screens/Space/Space home/Activity',
  component: SpaceActivitySheetView,
  tags: ['autodocs'],
  decorators: [withSpaceScreenBehind],
  parameters: { appRouter: true, controls: { exclude: ['days'] } },
  args: {
    days: days(),
    filter: 'all',
    earlier: 0,
    onFilter: fn(),
    onShowEarlier: fn(),
    onClose: fn(),
  },
} satisfies Meta<typeof SpaceActivitySheetView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Everything that happened in the space, newest first, grouped under days. */
export const Populated: Story = {};

/** A brand-new space: nothing has happened yet. */
export const Empty: Story = { args: { days: [] } };

/** Only people coming and going, under the People filter. */
export const PeopleOnly: Story = {
  args: { filter: 'people', days: days('people') },
};

/** Only the games: choices, seats, moves and results, under the Games filter. */
export const GamesOnly: Story = {
  args: { filter: 'games', days: days('games') },
};

/** A long-running space: the newest hundred show, with Show earlier under them. */
export const WithEarlier: Story = {
  args: { earlier: 214 },
  play: async ({ args, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const sheet = await body.findByRole('dialog', { name: 'Space activity' });
    await userEvent.click(
      within(sheet).getByRole('button', { name: 'Show earlier' })
    );
    await expect(args.onShowEarlier).toHaveBeenCalledTimes(1);
  },
};

/** Long names and long moves wrap inside the timeline. */
export const LongContent: Story = {
  args: {
    days: [
      {
        key: 'today',
        label: 'Today',
        rows: [
          row('l1', `${LONG_NAME} joined`, '9:40 PM', JOINED),
          row(
            'l2',
            'avery renamed the space to The extremely long and very descriptive name of a space about board games',
            '9:38 PM',
            RENAMED
          ),
          row(
            'l3',
            `${LONG_NAME} invited jordan_plays to the game`,
            '9:35 PM',
            INVITED
          ),
          ...TODAY,
        ],
      },
    ],
  },
};
