import { games } from '@product/game-ui-client/testing/examples/game-ids';
import {
  AVERY,
  JORDAN,
  MORGAN,
  ROBIN,
  SAM,
} from '@product/spaces-client/spaces-story.example';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { inputWithin } from './story-field.example';
import { TournamentView } from './tournament-route';
import {
  arena,
  fixtureGame,
  STORY_NOW,
  TournamentStory,
  type TournamentStoryArgs,
  tournament,
} from './tournament-story.example';

const MINUTE = 60_000;

const meta = {
  id: 'screens-history-tournaments',
  title: 'Screens/Space/History/Tournaments',
  component: TournamentView,
  render: (args) => <TournamentStory args={args} />,
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: { exclude: ['entries', 'games', 'current'] },
  },
  args: {
    entries: [],
    games: [],
    current: null,
    host: true,
    fourSeats: false,
    me: AVERY.id,
    synced: true,
    pending: false,
    error: '',
    onSend: fn(),
    onSelect: fn(),
    onShare: fn(),
  },
} satisfies Meta<TournamentStoryArgs>;
export default meta;
type Story = StoryObj<Omit<typeof meta, 'component'>>;

const press = async (canvasElement: HTMLElement, testId: string) =>
  userEvent.click(await within(canvasElement).findByTestId(testId));

/** The host sets up a round robin: every pair plays once, under any rules and clock. */
export const NewRoundRobin: Story = {};

/** An Arena asks how long it runs, and the scoring rules are open to read. */
export const NewArena: Story = {
  play: async ({ canvasElement, args }) => {
    await press(canvasElement, 'tournament-format-arena');
    await press(canvasElement, 'tournament-duration-30');
    await press(canvasElement, 'tournament-create');
    await expect(args.onSend).toHaveBeenCalledWith({
      operation: 'create',
      format: 'arena',
      durationMinutes: 30,
      game: games.connectFour,
    });
    await press(canvasElement, 'tournament-rules');
  },
};

/** A Swiss tournament with its own rules, start delay and clock. */
export const NewCustomSwiss: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await press(canvasElement, 'tournament-format-swiss');
    await press(canvasElement, 'tournament-settings');
    await press(canvasElement, 'tournament-rules-fixed');
    await press(canvasElement, 'game-session-option-target-increase');
    await press(canvasElement, 'tournament-delay-custom');
    await press(canvasElement, 'tournament-time-custom');
    await expect(
      canvas.getByRole('button', { name: 'Reset game rules' })
    ).toBeVisible();
    await press(canvasElement, 'tournament-create');
    await expect(args.onSend).toHaveBeenCalledWith({
      operation: 'create',
      format: 'swiss',
      options: ['target-5'],
      delayMinutes: 30,
      game: games.connectFour,
      clock: { minutes: 5, increment: 0 },
    });
  },
};

/** An Arena for a game of four: resigning one game ends the run. */
export const NewFourPlayerArena: Story = {
  args: { fourSeats: true },
  play: async ({ canvasElement }) => {
    await press(canvasElement, 'tournament-format-arena');
    await press(canvasElement, 'tournament-rules');
    const rule = await within(canvasElement.ownerDocument.body).findByText(
      /Resigning ends your Arena run/
    );
    await waitFor(() => expect(rule).toBeVisible());
  },
};

/** Shared scoring, a start wait of zero and an endless clock are each refused where they were typed. */
export const NewInvalidSettings: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await press(canvasElement, 'tournament-settings');
    await press(canvasElement, 'tournament-rules-fixed');
    await press(canvasElement, 'game-session-option-scoring-team');
    await press(canvasElement, 'tournament-delay-custom');
    const delay = inputWithin(
      await canvas.findByTestId('tournament-delay-minutes')
    );
    await userEvent.clear(delay);
    await userEvent.type(delay, '0');
    await press(canvasElement, 'tournament-time-custom');
    const minutes = inputWithin(
      await canvas.findByTestId('friend-custom-minutes')
    );
    await userEvent.clear(minutes);
    await userEvent.type(minutes, '999');
    await expect(
      await canvas.findByTestId('tournament-rules-error')
    ).toBeVisible();
    await expect(canvas.getByTestId('tournament-create')).toBeDisabled();
  },
};

/** Someone who may not host sees what a tournament is and who can open one. */
export const NoneYetAsGuest: Story = {
  args: { host: false, me: JORDAN.id },
};

/** The host can start under the agreed rules or invite more friends. */
export const RegistrationReady: Story = {
  args: {
    entries: [
      tournament({
        options: ['target-5'],
        clock: { minutes: 5, increment: 3 },
      }),
    ],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId('tournament-start')).toBeEnabled();
    await expect(canvas.getByTestId('tournament-share')).toBeEnabled();
    await expect(canvas.getByTestId('tournament-manage')).toHaveAttribute(
      'aria-expanded',
      'false'
    );
  },
};

/** Cancelling affects everyone. Going back leaves the host free to start. */
export const RegistrationAsHost: Story = {
  args: RegistrationReady.args ?? {},
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await press(canvasElement, 'tournament-manage');
    await press(canvasElement, 'tournament-close');
    const dialog = await page.findByRole('dialog', {
      name: 'Cancel registration for everyone?',
    });
    await expect(
      within(dialog).getByRole('button', {
        name: 'Cancel for everyone',
      })
    ).toBeVisible();
    await expect(canvas.getByTestId('tournament-start')).toBeDisabled();
    await expect(canvas.getByTestId('tournament-leave')).toBeDisabled();
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Go back' })
    );
    await waitFor(() =>
      expect(canvas.getByTestId('tournament-close')).toHaveFocus()
    );
    await expect(canvas.getByTestId('tournament-start')).toBeEnabled();
    await expect(canvas.getByTestId('tournament-leave')).toBeEnabled();
    await expect(args.onSend).not.toHaveBeenCalled();
    await press(canvasElement, 'tournament-close');
    await expect(await page.findByTestId('tournament-confirm')).toBeVisible();
  },
};

/** A guest can join while places are left; play waits for a start time. */
export const RegistrationAsGuest: Story = {
  args: {
    entries: [
      tournament({
        format: 'swiss',
        clock: { minutes: 0, increment: 0 },
        startsAt: STORY_NOW + 45 * MINUTE,
      }),
    ],
    host: false,
    me: SAM.id,
  },
  play: async ({ canvasElement, args }) => {
    await expect(
      within(canvasElement).queryByTestId('tournament-manage')
    ).toBeNull();
    await press(canvasElement, 'tournament-join');
    await expect(args.onSend).toHaveBeenCalledWith({
      operation: 'join',
      id: 'autumn-cup',
    });
  },
};

/** The start time has passed and the players wait for the host. */
export const RegistrationStartDue: Story = {
  args: {
    entries: [tournament({ startsAt: STORY_NOW - MINUTE })],
    host: false,
    me: JORDAN.id,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByText(/Waiting for the host to start/)
    ).toBeVisible();
    await expect(canvas.queryByTestId('tournament-start')).toBeNull();
    await expect(canvas.getByTestId('tournament-leave')).toBeEnabled();
  },
};

/** The rules a tournament was fixed to no longer exist in this version of the game. */
export const RulesUnavailable: Story = {
  args: { entries: [tournament({ options: ['target-9'] })] },
};

const cup = tournament({ first: 0 });

/** Round robin under way: the table, the games still to pair and the results to review. */
export const RoundRobinUnderWay: Story = {
  args: {
    entries: [cup],
    games: [
      fixtureGame(cup, 'cup-1', [AVERY.id, JORDAN.id]),
      fixtureGame(cup, 'cup-2', [MORGAN.id, ROBIN.id], { winner: 'draw' }),
    ],
  },
};

/** Only the viewer's own games: their score, what is left and the seat they had. */
export const RoundRobinMyGames: Story = {
  args: RoundRobinUnderWay.args ?? {},
  play: async ({ canvasElement, args }) => {
    await press(canvasElement, 'tournament-my-games');
    await expect(
      await within(canvasElement).findByTestId('tournament-my-summary')
    ).toHaveTextContent('3 points · 1 played · 2 to play');
    await press(canvasElement, 'tournament-fixture');
    await expect(args.onSelect).toHaveBeenCalled();
  },
};

/** A tournament game is on the table: open it, and change nothing until it ends. */
export const RoundRobinLiveGame: Story = {
  args: {
    ...RoundRobinUnderWay.args,
    current: fixtureGame(cup, 'cup-3', [AVERY.id, MORGAN.id], {
      status: 'active',
      endedAt: null,
      outcome: '',
    }),
  },
};

const swiss = tournament({
  id: 'swiss',
  format: 'swiss',
  first: 0,
  players: [AVERY.id, JORDAN.id, MORGAN.id, ROBIN.id, SAM.id],
});

/** A Swiss round with an odd player out, who gets a bye worth three points. */
export const SwissRoundWithBye: Story = {
  args: {
    entries: [swiss],
    games: [fixtureGame(swiss, 'swiss-1', [AVERY.id, JORDAN.id])],
    host: false,
    me: SAM.id,
  },
  play: async ({ canvasElement }) => {
    await press(canvasElement, 'tournament-my-games');
    await expect(
      await within(canvasElement).findByTestId('tournament-my-summary')
    ).toHaveTextContent('Bye this round (+3)');
  },
};

const running = arena();
const played = fixtureGame(running, 'arena-1', [AVERY.id, JORDAN.id]);

/** An Arena with ten minutes left: who plays next, and a way to take a break. */
export const ArenaUnderWay: Story = {
  args: { entries: [running], games: [played] },
};

/** Pairings are paused for the viewer and for so many others that nobody can be paired. */
export const ArenaPaused: Story = {
  args: {
    entries: [
      arena({
        pauseRevision: 3,
        pauses: [AVERY, JORDAN, MORGAN].map((player) => ({
          person: player.id,
          first: 1,
          limit: null,
        })),
      }),
    ],
    games: [played],
  },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByTestId('tournament-arena-resume')
    ).toBeVisible();
  },
};

/** Leaving an Arena for good asks first and says the points are kept. */
export const ArenaWithdrawConfirm: Story = {
  args: { ...ArenaUnderWay.args, host: false },
  play: async ({ canvasElement, args }) => {
    await press(canvasElement, 'tournament-arena-withdraw');
    await press(canvasElement, 'tournament-arena-stay');
    await press(canvasElement, 'tournament-arena-withdraw');
    await expect(
      within(canvasElement).getByTestId('tournament-arena-confirm')
    ).toBeVisible();
    await expect(args.onSend).not.toHaveBeenCalled();
  },
};

/** So many players withdrew that no more games can be paired; the results stand. */
export const ArenaTooFewPlayers: Story = {
  args: {
    entries: [
      arena({
        withdrawals: [JORDAN, MORGAN, ROBIN].map((player) => ({
          person: player.id,
          first: 1,
        })),
      }),
    ],
    games: [played],
  },
};

const finished = tournament({
  id: 'summer-cup',
  first: 0,
  limit: 3,
  players: [AVERY.id, JORDAN.id, MORGAN.id],
  createdAt: STORY_NOW - 14 * 24 * 60 * MINUTE,
});
const finishedGames = [
  fixtureGame(finished, 'summer-1', [AVERY.id, JORDAN.id]),
  fixtureGame(finished, 'summer-2', [AVERY.id, MORGAN.id], {
    winner: 'black',
  }),
  fixtureGame(finished, 'summer-3', [JORDAN.id, MORGAN.id]),
];

/** Past tournaments under the form for the next one; opening one shows its final table. */
export const PastTournaments: Story = {
  args: { entries: [finished], games: finishedGames },
};

/** A guest browsing completed events from different weeks and rosters. */
export const BrowseArchive: Story = {
  args: {
    host: false,
    entries: [
      finished,
      ...Array.from({ length: 12 }, (_, index) =>
        tournament({
          id: 'past-' + index,
          first: 0,
          limit: 0,
          players:
            index % 3 === 0
              ? [AVERY.id, ROBIN.id, JORDAN.id, SAM.id]
              : index % 2
                ? [JORDAN.id, MORGAN.id, SAM.id]
                : [AVERY.id, ROBIN.id],
          format: index % 3 ? undefined : 'swiss',
          createdAt: finished.createdAt - (index + 1) * 7 * 24 * 60 * MINUTE,
        })
      ),
    ],
    games: finishedGames,
  },
};

/** The final standings of a past tournament. */
export const FinalStandings: Story = {
  args: PastTournaments.args ?? {},
  play: async ({ canvasElement }) => {
    await press(canvasElement, 'tournament-archive');
    await expect(
      await within(canvasElement).findByTestId('tournament-status')
    ).toHaveTextContent('Final standings · 3/3');
  },
};

/** The space turned the last change down and says what to check. */
export const UpdateRefused: Story = {
  args: {
    entries: [tournament()],
    error:
      'Could not update this tournament. Check the roster and space permissions, then try again.',
  },
};

/** The device is offline: the roster reads, and nothing can be changed. */
export const Offline: Story = {
  args: { entries: [tournament()], synced: false },
};

/** The link control opens the space's sharing choices while registration is open. */
export const InviteFriends: Story = {
  args: {
    entries: [
      tournament({ players: [AVERY.id], clock: { minutes: 5, increment: 3 } }),
    ],
  },
  play: async ({ canvasElement, args }) => {
    const start = await within(canvasElement).findByTestId('tournament-start');
    await expect(start).toBeDisabled();
    await expect(start).toHaveAccessibleDescription(
      'Waiting for one more player.'
    );
    await press(canvasElement, 'tournament-share');
    await expect(args.onShare).toHaveBeenCalled();
  },
};

/** The host can fill the roster by invitation without taking a seat. */
export const OrganizingWithoutPlaying: Story = {
  args: { entries: [tournament({ players: [] })] },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId('tournament-join')).toBeEnabled();
    await expect(canvas.getByTestId('tournament-start')).toBeDisabled();
    await press(canvasElement, 'tournament-share');
    await expect(args.onShare).toHaveBeenCalledOnce();
    await expect(args.onSend).not.toHaveBeenCalled();
  },
};

const odd = tournament({ first: 0, players: [AVERY.id, JORDAN.id, MORGAN.id] });
/** Three friends take turns sitting out, with no points for a round-robin bye. */
export const RoundRobinWithBye: Story = {
  args: {
    entries: [odd],
    games: [fixtureGame(odd, 'first', [AVERY.id, JORDAN.id])],
  },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByTestId('tournament-round')
    ).toHaveTextContent('Round 2 of 3 · Bye (0)');
  },
};

/** A departure keeps the first result and leaves one playable table. */
export const RoundRobinAfterDeparture: Story = {
  args: {
    entries: [{ ...odd, withdrawals: [{ person: JORDAN.id, first: 1 }] }],
    games: [
      fixtureGame(odd, 'first', [AVERY.id, JORDAN.id], { winner: 'black' }),
    ],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      (await canvas.findAllByTestId('tournament-standing'))[0]
    ).toHaveTextContent('Withdrawn');
    await expect(canvas.getAllByTestId('tournament-pairing')).toHaveLength(1);
  },
};
