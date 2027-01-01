import type { GameOptionGroup } from '@platform/turn-game-shared/game-frame';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { FrameStory } from './game-frame-board.example';
import { FRAME_NO_PLAY } from './game-frame-empty';
import {
  BOT_SEAT,
  FRAME_CONFIGURING as CONFIGURING,
  HOST_CHOICES,
  HOST_CLOCK_ONLY,
  HOST_OPTIONS,
  HOST_SEAT,
  INVITED_SEAT,
  OPEN_SEAT,
} from './game-frame-setup-story.example';
import {
  AVERY,
  FRAME_CONTROLS_EXCLUDE,
  frameArgs,
  JORDAN,
  RULE_OPTIONS,
  setup,
  setupSeat,
  status,
} from './game-frame-story.example';
import { PlayFriendScreenView } from './session-screen-view';
import { inputWithin } from './story-field.example';

const SCORING: GameOptionGroup = {
  kind: 'choice',
  id: 'scoring',
  label: () => 'Scoring',
  default: 'first',
  options: [
    { value: 'first', label: () => 'First line wins' },
    { value: 'most', label: () => 'Most lines wins' },
  ],
  read: () => 'most',
  encode: (value) => `scoring:${value}`,
};
const FALLING: GameOptionGroup = {
  kind: 'choice',
  id: 'arena',
  label: () => 'Board',
  default: 'classic',
  options: [
    { value: 'classic', label: () => 'Classic' },
    { value: 'wide', label: () => 'Wide' },
  ],
  read: () => 'classic',
  encode: (value) => `arena:${value}`,
};

const OPTIONS = {
  ...HOST_OPTIONS,
  groups: [FALLING, ...RULE_OPTIONS, SCORING],
};

const PLAYERS = ['casey', 'drew', 'jordan_plays', 'morgan', 'robin', 'sam'];
const MANY_CHOICES = {
  ...HOST_CHOICES,
  invitees: PLAYERS.map((plainName, index) => ({
    person: `0b6a1c52-0000-4000-8000-00000000010${String(index)}`,
    plainName,
    disabled: false,
  })),
};

const meta = {
  id: 'screens-game-sessions-setup-details',
  title: 'Screens/Space/Game sessions/Setup details',
  component: PlayFriendScreenView,
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: { exclude: FRAME_CONTROLS_EXCLUDE },
  },
  args: { ...frameArgs(), ...CONFIGURING },
  render: (args) => <FrameStory session={args} />,
} satisfies Meta<typeof PlayFriendScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

const pageOf = (canvasElement: HTMLElement) =>
  within(canvasElement.ownerDocument.body);

async function press(canvasElement: HTMLElement, testId: string) {
  await userEvent.click(await pageOf(canvasElement).findByTestId(testId));
}

/** The host's inline settings: the clock, the sides and the game's own rules. */
export const SettingsOpen: Story = {
  args: { setup: setup([HOST_SEAT, setupSeat(JORDAN)], { options: OPTIONS }) },
  play: async ({ canvasElement }) => {
    await expect(
      await pageOf(canvasElement).findByTestId('game-session-setup-clock')
    ).toBeVisible();
  },
};

/** An unfinished edit leaves the table's saved time in effect. */
export const ClockInvalid: Story = {
  ...SettingsOpen,
  play: async ({ canvasElement }) => {
    const page = pageOf(canvasElement);
    const minutes = inputWithin(
      await page.findByTestId('game-session-minutes')
    );
    await userEvent.clear(minutes);
    const saved = await page.findByText(
      'Start game uses 5 min + 3 sec per move.'
    );
    await expect(minutes).toHaveFocus();
    await expect(minutes).toHaveAccessibleDescription(
      /Enter a whole number from 1 to 180\. Start game uses 5 min \+ 3 sec per move\./
    );
    const scroll = minutes.closest('[data-component="ScrollView"]');
    if (!scroll) throw new Error('The clock needs a scrolling setup area');
    const bounds = scroll.getBoundingClientRect();
    for (const item of [
      minutes,
      page.getByText('Enter a whole number from 1 to 180.'),
      page.getByTestId('game-session-increment'),
      saved,
    ]) {
      const box = item.getBoundingClientRect();
      await expect(box.top).toBeGreaterThanOrEqual(bounds.top);
      await expect(box.bottom).toBeLessThanOrEqual(bounds.bottom + 1);
    }
    await expect(page.getByTestId('game-session-start')).toBeEnabled();
  },
};

/** A guest reads the same rules, which only the host may change. */
export const SettingsForGuest: Story = {
  args: {
    viewerSide: 'black',
    play: FRAME_NO_PLAY,
    setup: setup(
      [
        setupSeat(AVERY, { host: true, ready: true }),
        setupSeat(JORDAN, { visiting: true, own: true, canLeave: true }),
      ],
      { options: { ...OPTIONS, editable: false, clock: null } }
    ),
  },
  play: async ({ canvasElement }) => {
    await expect(
      await pageOf(canvasElement).findByText('The host chooses these.')
    ).toBeVisible();
  },
};

/** Choosing who sits down: the space has enough people to search among them. */
export const FindPlayer: Story = {
  args: {
    setup: setup([
      HOST_SEAT,
      setupSeat(OPEN_SEAT, { choices: MANY_CHOICES, canSit: true }),
    ]),
  },
  play: async ({ canvasElement }) => {
    await press(canvasElement, 'game-session-black-choices');
    await userEvent.type(
      inputWithin(
        await pageOf(canvasElement).findByTestId('game-session-black-search')
      ),
      'mor'
    );
    await expect(
      pageOf(canvasElement).queryByText('casey')
    ).not.toBeInTheDocument();
  },
};

/** The host opens the empty seat: sitting there moves them off their own. */
export const MoveToOpenSeat: Story = {
  args: {
    setup: setup([
      HOST_SEAT,
      setupSeat(OPEN_SEAT, { choices: HOST_CHOICES, canSit: true }),
    ]),
  },
  play: async ({ canvasElement }) => {
    await press(canvasElement, 'game-session-black-choices');
    await expect(
      await pageOf(canvasElement).findByTestId('game-session-black-claim')
    ).toHaveTextContent('You move from Red circle');
  },
};

/** Nobody in the space has the name searched for. */
export const FindPlayerEmpty: Story = {
  ...FindPlayer,
  play: async ({ canvasElement }) => {
    await press(canvasElement, 'game-session-black-choices');
    await userEvent.type(
      inputWithin(
        await pageOf(canvasElement).findByTestId('game-session-black-search')
      ),
      'zoe'
    );
    await expect(
      await pageOf(canvasElement).findByText('No matching players')
    ).toBeVisible();
  },
};

/** The invited seat opened: the invitation can be taken back. */
export const RevokeInvitation: Story = {
  args: { setup: setup([HOST_SEAT, INVITED_SEAT]) },
  play: async ({ canvasElement }) => {
    await press(canvasElement, 'game-session-black-choices');
    await expect(
      await pageOf(canvasElement).findByTestId('game-session-black-revoke')
    ).toBeVisible();
  },
};

/** The host can share an open seat before starting a timed game. */
export const InviteToTimedGame: Story = {
  args: {
    onShare: fn(),
    status: status({
      lineup: 'Red circle: avery. Yellow diamond: Open seat.',
      description: 'Waiting for a friend to join.',
      actor: 'none',
      minutes: 5,
      increment: 0,
    }),
    setup: setup([HOST_SEAT, setupSeat(OPEN_SEAT, { choices: HOST_CHOICES })], {
      options: { ...HOST_CLOCK_ONLY, clock: { minutes: 5, increment: 0 } },
      start: {
        reason: { kind: 'open-seats', count: 1 },
        hostStarts: false,
        readiness: { ready: true, blocked: false },
        canStart: true,
      },
    }),
  },
  play: async ({ canvas, args }) => {
    await expect(canvas.queryByTestId('game-session-start')).toBeNull();
    const share = canvas.getByTestId('game-session-share-table');
    await expect(share).toHaveAccessibleName('Invite a friend');
    await userEvent.click(share);
    await expect(args.onShare).toHaveBeenCalledTimes(1);
  },
};

/** A bot fills the other seat at a friend's table, and the host may leave their own. */
export const BotAtFriendTable: Story = {
  args: { setup: setup([HOST_SEAT, BOT_SEAT]) },
  play: async ({ canvasElement }) => {
    await press(canvasElement, 'game-session-white-choices');
    await expect(
      await pageOf(canvasElement).findByTestId('game-session-white-release')
    ).toBeVisible();
  },
};

/** The other seat is kept for a player who has not arrived. */
export const ReservedSeat: Story = {
  args: {
    setup: setup([
      { ...HOST_SEAT, reserved: true },
      setupSeat(OPEN_SEAT, { reserved: true }),
    ]),
  },
};
