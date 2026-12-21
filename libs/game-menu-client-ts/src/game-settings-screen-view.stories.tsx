import type { JSX } from '@solidjs/web';
import { untrack } from 'solid-js';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { type GamePreference, gamePreferences } from './game-preferences';
import {
  GamePreferencesDevice,
  type SavedPreference,
} from './game-preferences-device';
import {
  GamePreferenceRows,
  useGamePreferencesReset,
} from './game-settings-controls';
import {
  type GameSettingsRowView,
  GameSettingsScreenView,
  type GameSettingsScreenViewProps,
} from './game-settings-screen-view';

const race = gamePreferences('race');
const coordinates = race.toggle('coordinates', {
  title: () => 'Show coordinates',
  caption: () => 'Letters and numbers on the board edge.',
  default: true,
});
const pieces = race.choice('pieces', {
  title: () => 'Piece style',
  caption: () => 'How the pieces are drawn.',
  default: 'classic',
  options: [
    { key: 'classic', label: () => 'Classic' },
    { key: 'modern', label: () => 'Modern' },
    { key: 'letters', label: () => 'Letters' },
  ],
});
const confirmMoves = race.toggle('confirm-moves', {
  title: () => 'Confirm each move',
  caption: () => 'Ask before a move is played.',
  default: false,
});
const animation = race.toggle('animation', {
  title: () => 'Animate pieces',
  default: true,
});

type StorySection = {
  readonly key: string;
  readonly title: string;
  readonly preferences: readonly GamePreference[];
};

const BOARD: StorySection = {
  key: 'board',
  title: 'Board',
  preferences: [coordinates, pieces],
};
const MOVES: StorySection = {
  key: 'moves',
  title: 'Moves',
  preferences: [confirmMoves, animation],
};

const DEVELOPER: GameSettingsRowView = {
  key: 'developer',
  title: 'Developer',
  caption: 'Puzzle import tools.',
  testId: 'race-settings-developer',
  opens: { screen: 'settings/developer' },
};

const IMPORT: GameSettingsRowView = {
  key: 'import',
  title: 'Import puzzles',
  caption: 'Load a puzzle file into this game.',
  testId: 'race-developer-import',
  opens: { screen: 'settings/developer/import' },
};

type StoryArgs = GameSettingsScreenViewProps & {
  readonly groups: readonly StorySection[];
  readonly saved: readonly SavedPreference[];
};

function SettingsOnDevice(props: { readonly args: StoryArgs }): JSX.Element {
  const defaults = untrack(() =>
    useGamePreferencesReset(
      props.args.groups.flatMap((group) => group.preferences)
    )
  );
  return (
    <GameSettingsScreenView
      place={props.args.place}
      title={props.args.title}
      subtitle={props.args.subtitle}
      rows={props.args.rows}
      onOpen={props.args.onOpen}
      onBack={props.args.onBack}
      onReset={defaults.changed() ? defaults.reset : undefined}
      sections={props.args.groups.map((group) => ({
        key: group.key,
        title: group.title,
        controls: (
          <GamePreferenceRows
            gameId="race"
            place={{ screen: `${props.args.place.screen}/${group.key}` }}
            preferences={group.preferences}
            states={defaults.states}
          />
        ),
      }))}
    />
  );
}

const meta = {
  id: 'screens-game-home-settings',
  title: 'Screens/Space/Game home/Settings',
  component: GameSettingsScreenView,
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: { exclude: ['rows', 'place', 'sections', 'groups', 'saved'] },
  },
  args: {
    place: { screen: 'settings' },
    title: 'Settings',
    subtitle: 'These settings apply on this device only.',
    rows: [],
    groups: [BOARD, MOVES],
    saved: [],
    onOpen: fn(),
    onBack: fn(),
  },
  render: (args) => (
    <GamePreferencesDevice saved={args.saved}>
      <SettingsOnDevice args={args} />
    </GamePreferencesDevice>
  ),
} satisfies Meta<StoryArgs>;
export default meta;
type Story = StoryObj<typeof meta>;

/**
 * The settings' first screen: every setting the game declared, grouped under
 * the names it gave them, each showing its current value and changed in place.
 */
export const Root: Story = {};

/** A group of groups, opened by its row: named by that row, with rows leading onward. */
export const NestedGroup: Story = {
  args: {
    place: { screen: 'settings/developer' },
    title: 'Developer',
    subtitle: 'Puzzle import tools.',
    groups: [],
    rows: [IMPORT],
  },
};

/**
 * A group gated by a permission the person lacks is left out; the settings
 * they may change remain.
 */
export const PermissionHiddenRows: Story = {
  args: { groups: [BOARD] },
};

/** A group with nothing the person may change says so, with the way out. */
export const EmptyGroup: Story = {
  args: {
    place: { screen: 'settings/developer' },
    title: 'Developer',
    subtitle: 'Puzzle import tools.',
    groups: [],
    rows: [],
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Go back' })
    );
    await expect(args.onBack).toHaveBeenCalled();
  },
};

/** Long names and captions wrap inside their sections and rows. */
export const LongContent: Story = {
  args: {
    title: 'Settings for the extended tournament edition',
    subtitle:
      'Everything that changes how this game looks and sounds, kept on this device and never shared with the other players.',
    groups: [
      {
        ...BOARD,
        title: 'Board appearance during tournament play and in every review',
      },
    ],
    rows: [
      {
        ...DEVELOPER,
        title: 'Developer tools for puzzle authors and tournament organisers',
        caption:
          'Import puzzle files, check them against the rules and publish them to the people in this space.',
      },
    ],
  },
};

/** Settings above a row that leads onward; pressing the row opens the place it names. */
export const OpenRow: Story = {
  args: { rows: [DEVELOPER] },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('race-settings-developer'));
    await expect(args.onOpen).toHaveBeenCalledWith({
      screen: 'settings/developer',
    });
  },
};

/** One group of preferences: switches for on or off, a segmented control for a pick. */
export const Preferences: Story = {
  args: { groups: [BOARD] },
};

/** A switch turns a preference off at once, and the segmented control picks another option. */
export const ChangePreferences: Story = {
  ...Preferences,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const toggle = await canvas.findByTestId('race-board-coordinates-switch');
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(toggle);
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(
      await canvas.findByTestId('race-board-pieces-control-modern')
    );
    await expect(
      await canvas.findByTestId('race-board-pieces-control-modern')
    ).toHaveAttribute('aria-checked', 'true');
    await expect(
      await canvas.findByTestId('game-settings-reset')
    ).toBeVisible();
  },
};

/** Settings saved away from the game's defaults offer the way back to them. */
export const ChangedFromDefaults: Story = {
  args: {
    saved: [
      [coordinates, false],
      [pieces, 'letters'],
      [confirmMoves, true],
    ],
  },
};

/** Resetting puts every setting shown back as the game ships it, and the offer goes away. */
export const ResetToDefaults: Story = {
  ...ChangedFromDefaults,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const toggle = await canvas.findByTestId('race-board-coordinates-switch');
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(await canvas.findByTestId('game-settings-reset'));
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await expect(
      await canvas.findByTestId('race-board-pieces-control-classic')
    ).toHaveAttribute('aria-checked', 'true');
    await expect(canvas.queryByTestId('game-settings-reset')).toBeNull();
  },
};
