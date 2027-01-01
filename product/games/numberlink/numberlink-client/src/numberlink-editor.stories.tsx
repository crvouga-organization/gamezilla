import { IdProvider } from '@platform/uuid-client/solid';
import { StoryPuzzleBuilder } from '@product/game-puzzle-client/content-builder-story.example';
import { createSignal } from 'solid-js';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { NumberlinkEditorView } from './numberlink-editor';
import { initialNumberlinkDefinition } from './numberlink-editor-actions';
import { numberlinkGameClient } from './numberlink-game-client';
import { FIVE_BY_FIVE } from './numberlink-player.example';
import type { NumberlinkEditorInputs } from './use-numberlink-editor';

function renderInBuilder(args: NumberlinkEditorInputs, live = false) {
  const [definition, setDefinition] = createSignal(() => args.definition);
  const authoring = numberlinkGameClient.puzzlePacks.authoring;
  return (
    <StoryPuzzleBuilder
      title="Numberlink drawing"
      description="Join every pair without crossing a path."
      difficulty="Medium"
      definition={definition()}
      disabled={args.disabled}
      editable={authoring?.editable?.(definition())}
      playable={authoring?.readable?.(definition())}
      stage={
        <NumberlinkEditorView
          definition={definition()}
          disabled={args.disabled}
          onChange={live ? setDefinition : args.onChange}
          onChooseCopy={args.onChooseCopy}
          createId={args.createId}
        />
      }
    />
  );
}

async function activate(cell: HTMLElement): Promise<void> {
  cell.focus();
  await userEvent.keyboard('{Enter}');
}

async function chooseTerrain(canvasElement: HTMLElement, name: string) {
  const canvas = within(canvasElement);
  const more = await canvas.findByRole('button', { name: 'More tools' });
  await userEvent.click(more);
  const tool = await canvas.findByRole('radio', { name });
  await userEvent.click(tool);
  await userEvent.click(more);
  await expect(tool).toBeChecked();
  await expect(tool).toBeVisible();
}

const meta = {
  id: 'screens-games-numberlink-editor',
  title: 'Screens/Space/Boards/Numberlink/Editor',
  component: NumberlinkEditorView,
  decorators: [
    (Story) => (
      <IdProvider createId={() => 'story-pair'} random={() => 0.37}>
        <Story />
      </IdProvider>
    ),
  ],
  tags: ['autodocs'],
  render: (args) => renderInBuilder(args),
  parameters: {
    appRouter: true,
    controls: { exclude: ['onChange', 'createId'] },
  },
  args: {
    definition: initialNumberlinkDefinition(),
    disabled: false,
    onChange: fn(),
    createId: () => 'pair-new',
  },
} satisfies Meta<typeof NumberlinkEditorView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A new drawing: three pairs on a three-by-three board. */
export const NewDrawing: Story = {};

/** A larger draft: five pairs, the first chosen for editing. */
export const FiveByFive: Story = {
  args: { definition: JSON.stringify(FIVE_BY_FIVE) },
};

/** Editing feeds accepted placements back into the real builder stage. */
export const EditEndpoints: Story = {
  ...FiveByFive,
  render: (args) => renderInBuilder(args, true),
};

/** Keyboard users can reach the extra tools in the same radio group. */
export const MoreTools: Story = {
  ...EditEndpoints,
  play: async ({ canvasElement }) => {
    const tools = within(
      within(canvasElement).getByTestId('numberlink-edit-area')
    );
    await userEvent.click(tools.getByRole('button', { name: 'More tools' }));
    tools.getByRole('radio', { name: 'Move endpoints' }).focus();
    await userEvent.keyboard('{ArrowRight}{ArrowRight}');
    const wall = tools.getByRole('radio', { name: 'Wall' });
    await expect(wall).toHaveFocus();
    await expect(wall).toBeChecked();
  },
};

/** The selected portal stays available beside the everyday tools. */
export const PortalPair: Story = {
  ...EditEndpoints,
  args: {
    definition: JSON.stringify({
      ...FIVE_BY_FIVE,
      pairs: FIVE_BY_FIVE.pairs.slice(0, 2),
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.queryByRole('radio', { name: 'Portal pair' })
    ).toBeNull();
    await chooseTerrain(canvasElement, 'Portal pair');
    await activate(canvas.getByTestId('numberlink-board-cell-1'));
    await expect(
      canvas.getByTestId('numberlink-placement-target')
    ).toHaveTextContent('Pick an exit. B1 or Esc cancels.');
  },
};

/** The selected endpoint stays identifiable independently of focus and pair color. */
export const SelectedSecondEndpoint: Story = {
  ...FiveByFive,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await activate(canvas.getByTestId('numberlink-board-cell-13'));
    await expect(
      canvas.getByTestId('numberlink-board-cell-13')
    ).toHaveAttribute('aria-current', 'true');
    await expect(
      canvas.getByTestId('numberlink-placement-target')
    ).toHaveTextContent('D3');
  },
};

/** An empty draft opens on the New pair tool and says how to place the first pair. */
export const NoPairs: Story = {
  ...EditEndpoints,
  args: { definition: JSON.stringify({ ...FIVE_BY_FIVE, pairs: [] }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole('radio', { name: 'New pair' })
    ).toBeChecked();
    await userEvent.click(canvas.getByTestId('numberlink-tool-help'));
    await expect(
      await within(canvasElement.ownerDocument.body).findByTestId(
        'numberlink-tool-hint'
      )
    ).toHaveTextContent('Choose two free tiles for the new pair.');
    await userEvent.keyboard('{Escape}');
    await expect(
      canvas.getByTestId('content-author-board-unplayable')
    ).toHaveTextContent('Fix the board');
    await expect(canvas.queryByRole('button', { name: 'Playtest' })).toBeNull();
    await chooseTerrain(canvasElement, 'Color waypoint');
    await expect(
      canvas.getByTestId('numberlink-placement-target')
    ).toHaveTextContent('No pairs yet.');
    await userEvent.click(canvas.getByRole('radio', { name: 'New pair' }));
  },
};

/** While the shared builder saves, nothing can be changed. */
export const Disabled: Story = { args: { disabled: true } };

/** A draft this app cannot read points at an earlier saved draft. */
export const Unreadable: Story = {
  args: { definition: 'not a drawing', onChooseCopy: fn() },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const recover = canvas.getByRole('button', { name: 'Choose a saved copy' });
    await expect(recover).toBeVisible();
    await expect(canvas.queryByTestId('content-author-standing')).toBeNull();
    await expect(canvas.queryByTestId('content-author-next')).toBeNull();
    await expect(canvas.queryByTestId('content-preview')).toBeNull();
    await expect(canvas.queryByTestId('content-open-publish')).toBeNull();
    await expect(
      canvas.queryByTestId('content-author-board-unplayable')
    ).toBeNull();
    await userEvent.click(recover);
    await expect(args.onChooseCopy).toHaveBeenCalledOnce();
    await expect(args.onChange).not.toHaveBeenCalled();
  },
};

/** Selecting an occupied cell leaves the draft unchanged. */
export const SelectPair: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await activate(await canvas.findByTestId('numberlink-board-cell-3'));
    await expect(canvas.getByTestId('numberlink-board-cell-3')).toHaveAttribute(
      'aria-current',
      'true'
    );
    await expect(args.onChange).not.toHaveBeenCalled();
  },
};

/** Removing a pair asks first: the confirmation is part of the screen. */
export const ConfirmRemovePair: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('radio', { name: 'Erase' }));
    await activate(canvas.getByTestId('numberlink-board-cell-0'));
    await expect(
      await within(canvasElement.ownerDocument.body).findByText(
        'Remove this pair?'
      )
    ).toBeVisible();
  },
};

async function openBoardOptions(canvasElement: HTMLElement): Promise<void> {
  const canvas = within(canvasElement);
  const toggle = await canvas.findByTestId('numberlink-options-toggle');
  if (toggle.getAttribute('aria-expanded') !== 'true')
    await userEvent.click(toggle);
  const hexagons = await canvas.findByRole('radio', { name: 'Hexagons' });
  await waitFor(() => expect(hexagons).toBeVisible());
  canvas.getByTestId('numberlink-columns').scrollIntoView({
    block: 'nearest',
    behavior: 'instant',
  });
}

/** Clearing every endpoint asks first, naming what it changes. */
export const ConfirmClearEndpoints: Story = {
  args: { definition: JSON.stringify(FIVE_BY_FIVE) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openBoardOptions(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Clear endpoints' })
    );
    await expect(
      await within(canvasElement.ownerDocument.body).findByText(
        'Clear every endpoint?'
      )
    ).toBeVisible();
  },
};

/**
 * The rarely changed settings, opened: grid size, shape, wrapping edges, a
 * generated starting puzzle and clearing the board.
 */
export const BoardOptions: Story = {
  ...FiveByFive,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole('spinbutton')).toBeNull();
    await openBoardOptions(canvasElement);
    await expect(
      canvas.getByRole('spinbutton', { name: 'Columns' })
    ).toBeVisible();
    await expect(
      canvas.getByRole('spinbutton', { name: 'Rows' })
    ).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Clear endpoints' })
    ).toBeEnabled();
  },
};

/** A new pair half placed: the first tile is marked and the hint asks for its partner. */
export const NewPairFirstTile: Story = {
  ...EditEndpoints,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await chooseTerrain(canvasElement, 'Cutout');
    await activate(canvas.getByTestId('numberlink-board-cell-0'));
    await expect(await canvas.findByRole('alert')).toHaveTextContent(
      'Choose an empty cell'
    );
    await userEvent.click(canvas.getByRole('radio', { name: 'New pair' }));
    await expect(canvas.queryByRole('alert')).toBeNull();
    const first = canvas.getByTestId('numberlink-board-cell-1');
    const prompt = canvas.getByTestId('numberlink-placement-target');
    await activate(first);
    await expect(prompt).toHaveTextContent(
      'Pick a partner. B1 or Esc cancels.'
    );
    await userEvent.keyboard('{ArrowRight}{Escape}');
    await expect(first).not.toHaveAttribute('aria-current');
    await expect(prompt).toHaveTextContent('Pick the first tile');
    await userEvent.keyboard('{ArrowLeft}{Enter}');
    await expect(first).toHaveAttribute('aria-current', 'true');
    await expect(prompt).toHaveTextContent(
      'Pick a partner. B1 or Esc cancels.'
    );
  },
};

/** A placement the board refuses says why, beside the board. */
export const RefusedPlacement: Story = {
  ...EditEndpoints,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await chooseTerrain(canvasElement, 'Cutout');
    await activate(canvas.getByTestId('numberlink-board-cell-0'));
    await expect(await canvas.findByRole('alert')).toHaveTextContent(
      'Choose an empty cell without features.'
    );
  },
};
