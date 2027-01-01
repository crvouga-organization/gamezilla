import { StoryPuzzleBuilder } from '@product/game-puzzle-client/content-builder-story.example';
import type { PuzzleEditorProps } from '@product/game-puzzle-client/puzzle-packs-client';
import { initialSokobanDefinition } from '@product/sokoban-shared/sokoban-board-edits';
import { createSignal } from 'solid-js';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { SokobanEditor } from './sokoban-editor';
import { sokobanGameClient } from './sokoban-game-client';
import { TWO_CRATES } from './sokoban-player.example';

function renderInBuilder(args: PuzzleEditorProps, live = false) {
  const [definition, setDefinition] = createSignal(() => args.definition);
  const authoring = sokobanGameClient.puzzlePacks.authoring;
  const onChange = (next: string) => {
    if (live) setDefinition(next);
    args.onChange(next);
  };
  return (
    <StoryPuzzleBuilder
      title="Two crates"
      description="Push both crates onto the goals on the right."
      difficulty="Easy"
      definition={definition()}
      disabled={args.disabled}
      undoable={live}
      editable={authoring?.editable?.(definition())}
      playable={authoring?.readable?.(definition())}
      stage={
        <SokobanEditor
          definition={definition()}
          disabled={args.disabled}
          onChooseCopy={args.onChooseCopy}
          onChange={onChange}
        />
      }
    />
  );
}

const meta = {
  id: 'screens-games-sokoban-editor',
  title: 'Screens/Space/Boards/Sokoban/Editor',
  component: SokobanEditor,
  tags: ['autodocs'],
  render: (args) => renderInBuilder(args),
  parameters: { appRouter: true, controls: { exclude: ['onChange'] } },
  args: {
    definition: initialSokobanDefinition(),
    disabled: false,
    onChange: fn(),
  },
} satisfies Meta<typeof SokobanEditor>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A new board: one worker, one crate, one goal inside walls. */
export const NewBoard: Story = {};

/** A larger draft with two crates and two goals. */
export const TwoCrates: Story = { args: { definition: TWO_CRATES } };

/** Remove the worker and correct the draft with a different worker position. */
export const EditAndCorrect: Story = {
  args: { definition: TWO_CRATES },
  render: (args) => renderInBuilder(args, true),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByTestId('sokoban-tool-erase'));
    await userEvent.click(canvas.getByTestId('sokoban-square-B4'));
    await expect(
      await canvas.findByTestId('sokoban-correction-needs_worker')
    ).toBeVisible();
    await expect(
      canvas.getByTestId('content-author-board-unplayable')
    ).toBeVisible();
    await userEvent.click(canvas.getByTestId('sokoban-tool-worker'));
    await userEvent.click(canvas.getByTestId('sokoban-square-B3'));
    await expect(await canvas.findByTestId('sokoban-ready')).toBeVisible();
    await expect(
      canvas.queryByTestId('content-author-board-unplayable')
    ).toBeNull();
    await expect(canvas.getByTestId('sokoban-square-B3')).toHaveAttribute(
      'data-identity',
      'three'
    );
  },
};

/** No worker and more goals than crates: the corrections it needs are listed. */
export const NeedsCorrections: Story = {
  args: {
    definition: JSON.stringify({
      format: 1,
      rows: ['######', '#    #', '# $..#', '#    #', '######'],
    }),
  },
};

/** While the shared builder saves, no tool or square can be used. */
export const Disabled: Story = { args: { disabled: true } };

/** A draft this app cannot read points at an earlier saved draft. */
export const Unreadable: Story = {
  args: { definition: 'not a board', onChooseCopy: fn() },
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

/** A crate dropped on a wall is refused, with the reason, and nothing changes. */
export const RefusedPlacement: Story = {
  args: { definition: TWO_CRATES },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByTestId('sokoban-tool-crate'));
    await userEvent.click(canvas.getByTestId('sokoban-square-A1'));
    await expect(
      await canvas.findByTestId('sokoban-edit-refusal')
    ).toHaveTextContent('The worker and crates stand only on floor or goals.');
    await expect(args.onChange).not.toHaveBeenCalled();
  },
};

/**
 * The board shrunk to two columns: the notice names the crates the smaller
 * board removed, and the corrections it now needs are listed.
 */
export const ShrunkBoard: Story = {
  args: { definition: TWO_CRATES },
  render: (args) => renderInBuilder(args, true),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const toggle = canvas.getByTestId('sokoban-size-toggle');
    if (toggle.getAttribute('aria-expanded') !== 'true')
      await userEvent.click(toggle);
    const columns = await canvas.findByRole('textbox', { name: 'Columns' });
    await userEvent.clear(columns);
    await userEvent.type(columns, '2');
    await userEvent.click(canvas.getByTestId('sokoban-resize'));
    await expect(await canvas.findByTestId('sokoban-removed')).toBeVisible();
    await expect(
      await canvas.findByTestId('sokoban-corrections')
    ).toBeVisible();
  },
};
