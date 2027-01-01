import { KvProvider } from '@platform/kv-client/solid';
import type { GameSetupBoardProps } from '@platform/turn-game-shared/game-presentation';
import { Region } from '@platform/ui-semantic-client/semantic-section';
import {
  parseFleet,
  randomFleet,
} from '@product/battleship-shared/battleship-fleet';
import { battleshipRules } from '@product/battleship-shared/battleship-rules';
import {
  GameFrameOptions,
  GameSetupPlace,
} from '@product/game-session-client/game-frame-table.example';
import { createSignal, untrack } from 'solid-js';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { sideName } from './battleship-copy';
import { battleshipFrame } from './battleship-frame';
import { BattleshipSetupBoard } from './battleship-setup-board';
import {
  checkSetupScreenOnPhone,
  fleetDevice,
} from './battleship-setup-placement.example';

const FULL_FLEET =
  'fleet:carrier@a1h;battleship@a3v;cruiser@c3v;submarine@e3v;destroyer@g3v';

const meta = {
  id: 'screens-games-battleship-setup',
  title: 'Screens/Space/Boards/Battleship/Fleet setup',
  component: BattleshipSetupBoard,
  tags: ['autodocs'],
  render: (args) => setupScreen(args, false),
  parameters: {
    appRouter: true,
    controls: { exclude: ['onChange'] },
  },
  args: {
    setup: '',
    side: 'white',
    locked: false,
    onChange: fn(),
    testId: 'game-session-setup',
  },
} satisfies Meta<typeof BattleshipSetupBoard>;
export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Nothing placed: the whole board, as in every big Battleship game, with the
 * Carrier chosen first, across, and every cell taking its bow.
 */
export const Empty: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const bow = canvas.getByTestId('game-session-setup-cell-a1');
    await userEvent.click(bow);
    await expect(bow).toHaveAccessibleName('A1: Carrier');
  },
};

/** Two ships placed; the next unplaced ship is chosen and the count says how far along. */
export const Partial: Story = {
  args: { setup: 'fleet:carrier@a1h;battleship@a3v' },
  play: async ({ canvasElement }) => {
    const cell = within(canvasElement).getByTestId(
      'game-session-setup-cell-a1'
    );
    await expect(
      within(canvasElement).queryByText(/Tap water to place/)
    ).toBeNull();
    const bounds = cell.getBoundingClientRect();
    await expect(Math.min(bounds.width, bounds.height)).toBeGreaterThanOrEqual(
      24
    );
  },
};

/** All five ships placed: the fleet is ready to be locked in. */
export const Complete: Story = {
  args: { setup: FULL_FLEET },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const grid = await canvas.findByTestId('game-session-setup-grid');
    await expect(grid.closest('[data-game-board-stage]')).not.toBeNull();
    await expect(canvas.getByTestId('game-session-seat-near')).toBeVisible();
    await expect(canvas.getByText('jordan_plays')).toBeVisible();
    if (window.innerWidth < 640) await checkSetupScreenOnPhone(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await expect(page.queryByText(/Tap a ship to rotate it/)).toBeNull();
    await userEvent.click(canvas.getByTestId('game-session-setup-help'));
    await expect(
      await page.findByText(/Tap a ship to rotate it/)
    ).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await expect(canvas.getByTestId('game-session-setup-help')).toHaveAttribute(
      'aria-expanded',
      'false'
    );
  },
};

/** A ready fleet is locked: it says so, and no ship can be chosen or moved. */
export const Locked: Story = { args: { setup: FULL_FLEET, locked: true } };

/**
 * A placed ship chosen again: the Destroyer, already at G3 down, can be moved by tapping water.
 */
export const PlacedShipChosen: Story = {
  args: { setup: FULL_FLEET },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    canvas.getByTestId('game-session-setup-cell-g3').focus();
    await userEvent.keyboard(' ');
    await expect(
      await canvas.findByTestId('game-session-setup-guidance')
    ).toBeVisible();
    await expect(args.onChange).not.toHaveBeenCalled();
  },
};

/** A Carrier with its bow at J1 would run off the board: refused, with the reason. */
export const RefusedOffBoard: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId('game-session-setup-cell-j1')
    );
    await expect(
      await canvas.findByTestId('game-session-setup-refusal')
    ).toHaveTextContent('run off the board');
    await expect(args.onChange).not.toHaveBeenCalled();
  },
};

/** Choosing a cell places the chosen ship with its bow there. */
export const PlaceAShip: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId('game-session-setup-cell-b2')
    );
    await expect(args.onChange).toHaveBeenCalledWith('fleet:carrier@b2h');
    const bow = canvas.getByTestId('game-session-setup-cell-b2');
    const stern = canvas.getByTestId('game-session-setup-cell-f2');
    await expect(bow).toHaveAttribute('data-edge-left', 'true');
    await expect(bow).toHaveAttribute('data-edge-right', 'false');
    await expect(stern).toHaveAttribute('data-edge-right', 'true');
  },
};

/** Place every ship, recover an overlap, then rearrange the completed fleet. */
export const ArrangeFullFleet: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const click = async (suffix: string) =>
      userEvent.click(
        await canvas.findByTestId(`game-session-setup-${suffix}`)
      );
    const progress = await canvas.findByTestId('game-session-setup-progress');
    await click('cell-a1');
    await expect(progress).toHaveTextContent('1 of 5 ships placed');
    await click('cell-j1');
    await expect(
      await canvas.findByTestId('game-session-setup-refusal')
    ).toBeVisible();
    await expect(progress).toHaveTextContent('1 of 5 ships placed');
    await expect(
      await canvas.findByTestId('game-session-setup-cell-a1')
    ).toHaveAccessibleName('A1: Carrier');
    await click('ship-battleship');
    await click('cell-a3');
    await expect(
      canvas.queryByTestId('game-session-setup-refusal')
    ).not.toBeInTheDocument();
    await click('cell-c3');
    await click('cell-e3');
    await click('cell-g3');
    await expect(progress).toHaveTextContent('All five ships placed');
    await expect(
      await canvas.findByTestId('game-session-setup-cell-g4')
    ).toHaveAccessibleName('G4: Destroyer');
    canvas.getByTestId('game-session-setup-cell-g3').focus();
    await userEvent.keyboard('{Delete}');
    await expect(progress).toHaveTextContent('4 of 5 ships placed');
    await expect(
      await canvas.findByTestId('game-session-setup-cell-g4')
    ).toHaveAccessibleName('G4: open water');
    await click('cell-i7');
    await expect(progress).toHaveTextContent('All five ships placed');
    await expect(
      await canvas.findByTestId('game-session-setup-cell-i8')
    ).toHaveAccessibleName('I8: Destroyer');
  },
};

/** Rotate turns the chosen ship before it is placed, and the guidance says which way it lies. */
export const RotateBeforePlacing: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId('game-session-setup-rotate')
    );
    await expect(
      canvas.getByTestId('game-session-setup-guidance')
    ).toHaveTextContent('Carrier: 5 cells down.');
    await userEvent.click(canvas.getByTestId('game-session-setup-cell-b2'));
    await expect(args.onChange).toHaveBeenCalledWith('fleet:carrier@b2v');
  },
};

/** Undo takes back the last change, whatever made it: here a misplaced Battleship. */
export const UndoAMistake: Story = {
  args: { setup: 'fleet:carrier@a1h' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const progress = await canvas.findByTestId('game-session-setup-progress');
    const undo = canvas.getByRole('button', { name: 'Undo' });
    await expect(undo).toBeDisabled();
    await userEvent.click(canvas.getByTestId('game-session-setup-cell-g9'));
    await expect(progress).toHaveTextContent('2 of 5 ships placed');
    await userEvent.click(undo);
    await expect(progress).toHaveTextContent('1 of 5 ships placed');
    await expect(
      canvas.getByTestId('game-session-setup-cell-g9')
    ).toHaveAccessibleName('G9: open water');
  },
};

/** More tools opens the ready-made layouts, the two reflections and the saved fleet. */
export const MoreTools: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const more = await canvas.findByRole('button', { name: 'More tools' });
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(more);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Perimeter fleet' })
    );
    await expect(
      canvas.getByTestId('game-session-setup-progress')
    ).toHaveTextContent('All five ships placed');
    await expect(
      canvas.getByRole('button', { name: 'Mirror sideways' })
    ).toBeEnabled();
  },
};

/** A device save can fail without preventing confirmation of the match fleet. */
export const FleetSaveFailed = {
  args: { setup: FULL_FLEET },
  render: (args: GameSetupBoardProps) => {
    const device = fleetDevice(
      fn(() => Promise.resolve()).mockRejectedValueOnce(
        new Error('Storage full')
      )
    );
    return <KvProvider value={device}>{setupScreen(args, false)}</KvProvider>;
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'More tools' })
    );
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Save fleet' })
    );
    const retry = await canvas.findByRole('button', { name: 'Retry save' });
    await expect(retry).toHaveFocus();
    await expect(retry).toHaveAccessibleDescription(/on this device/);
    await expect(canvas.getByRole('alert')).toBeVisible();
    await expect(canvas.getByTestId('game-session-setup-choose')).toBeEnabled();
    await expect(args.onChange).not.toHaveBeenCalled();
  },
} satisfies Story;

function setupScreen(args: GameSetupBoardProps, bot: boolean) {
  const [fleet, setFleet] = createSignal(() => untrack(() => args.setup));
  const [confirmed, setConfirmed] = createSignal(false);
  const locked = () => args.locked || confirmed();
  function change(value: string) {
    setFleet(value);
    args.onChange(value);
  }
  return (
    <GameSetupPlace
      title="Battleship"
      gameId="battleship"
      sideLabel={sideName}
      bot={bot}
      locked={locked()}
      goal="Hide your fleet, then sink every ship of theirs first."
      complete={parseFleet(fleet()) !== null}
      onChooseSetup={() => {
        setConfirmed(true);
        return Promise.resolve();
      }}
      onRandomSetup={() => {
        change(randomFleet(() => 0.5));
        return Promise.resolve();
      }}
      setupBoard={
        <BattleshipSetupBoard
          side={args.side}
          locked={locked()}
          testId={args.testId}
          setup={fleet()}
          onChange={change}
        />
      }
    />
  );
}

/** The first bot screen shows the editable fleet and game commands together. */
export const OnTheSetupScreen: Story = {
  args: { setup: FULL_FLEET },
  render: (args) => setupScreen(args, true),
  play: async ({ canvasElement }) => {
    if (window.innerWidth >= 640) return;
    await checkSetupScreenOnPhone(canvasElement);
  },
};

/** Ships still to place during play setup: the fleet cannot be confirmed until it is whole. */
export const SetupScreenFleetIncomplete: Story = {
  args: { setup: 'fleet:carrier@a1h;battleship@a3v' },
  render: (args) => setupScreen(args, true),
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByTestId('game-session-setup-choose')
    ).toBeDisabled();
  },
};

export const FleetBuilder: Story = {
  render: (args) => {
    const [position, setPosition] = createSignal('bs:1:');
    const [fleet, setFleet] = createSignal(FULL_FLEET);
    function configure(choice: string) {
      const next = battleshipRules.configuration?.apply(position(), choice);
      if (next) {
        setPosition(next);
        setFleet(randomFleet(() => 0.39, next));
      }
      return Promise.resolve();
    }
    return (
      <Region purpose="preparation">
        <GameFrameOptions
          options={battleshipFrame.options}
          position={position()}
          editable
          apply={configure}
        />
        <BattleshipSetupBoard
          side={args.side}
          locked={false}
          testId={args.testId}
          position={position()}
          setup={fleet()}
          onChange={setFleet}
        />
      </Region>
    );
  },

  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const picker = within(canvasElement.ownerDocument.body);
    const chooseFleet = async (fleet: string) => {
      await userEvent.click(canvas.getByTestId('game-session-option-fleet'));
      await userEvent.click(
        await picker.findByTestId('game-session-option-fleet-' + fleet)
      );
    };
    await chooseFleet('8.432');
    await expect(canvas.queryByTestId('game-session-setup-cell-i1')).toBeNull();
    await expect(
      canvas.getByTestId('game-session-setup-cell-h8')
    ).toBeVisible();
    await chooseFleet('10.4332221111');
    await expect(
      canvas.getByTestId('game-session-option-spacing')
    ).toHaveAttribute('data-value', 'no-touch');
    await chooseFleet('12.543322211');
    await expect(
      canvas.getByTestId('game-session-setup-cell-l12')
    ).toBeVisible();
    await userEvent.click(
      canvas.getByTestId('game-session-option-hull1-increase')
    );
    await expect(
      canvas.getByTestId('game-session-option-hull1-value')
    ).toHaveTextContent('3');
  },
};
