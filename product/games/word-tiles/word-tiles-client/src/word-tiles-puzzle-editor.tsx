import { t } from '@lingui/core/macro';
import { createSteadySignal } from '@platform/clock-client/steady';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Field } from '@platform/ui-semantic-client/semantic-field';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Selection } from '@platform/ui-semantic-client/semantic-selection';
import { Alert } from '@platform/ui-semantic-client/semantic-state';
import { ComposePosition } from '@product/game-board-ui-client/composition';
import { WordPosition } from '@product/game-board-ui-client/letters';
import type { PuzzleEditorProps } from '@product/game-puzzle-client/puzzle-packs-client';
import {
  cellName,
  parseCell,
} from '@product/word-tiles-shared/word-tiles-board';
import { DEFAULT_LEXICON_KEY } from '@product/word-tiles-shared/word-tiles-lexicon';
import { newPosition } from '@product/word-tiles-shared/word-tiles-position';
import {
  encodePuzzle,
  readPuzzle,
  type WordTilesPuzzle,
} from '@product/word-tiles-shared/word-tiles-puzzle';

import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show } from 'solid-js';
import { useWordTilesLexicon } from './use-word-tiles-lexicon';
import { newCandidate } from './word-tiles-candidate';
import { boardCells } from './word-tiles-cells';

type Brush = { readonly letter: string; readonly blank: boolean } | null;

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

function brushOptions() {
  return [
    { value: 'clear', label: t`Clear a square` },
    ...LETTERS.map((letter) => ({ value: letter, label: letter })),
    ...LETTERS.map((letter) => ({
      value: letter.toLowerCase(),
      label: t`Blank as ${letter}`,
    })),
  ];
}

function painted(board: string, cell: number, brush: Brush): string {
  const cells = board.split('');
  cells[cell] =
    brush === null
      ? '.'
      : brush.blank
        ? brush.letter.toLowerCase()
        : brush.letter;
  return cells.join('');
}

type FieldsProps = {
  puzzle: WordTilesPuzzle;
  disabled: boolean;
  onChange: (next: WordTilesPuzzle) => void;
};

function RackField(props: {
  label: string;
  value: string;
  disabled: boolean;
  id: string;
  change: (rack: string) => void;
}) {
  const [draft, setDraft] = createSteadySignal(() => props.value);
  return (
    <Field
      meaning="text"
      label={props.label}
      value={draft()}
      disabled={props.disabled}
      dataSet={{ testid: props.id }}
      onEdit={(text) => {
        const rack = text
          .toUpperCase()
          .replace(/[^A-Z?]/g, '')
          .slice(0, 7);
        setDraft(rack);
        if (rack) props.change(rack);
      }}
      onLeave={() => setDraft(props.value)}
    />
  );
}

function Fields(props: FieldsProps): JSX.Element {
  const [points, setPoints] = createSteadySignal(() =>
    String(props.puzzle.target)
  );
  return (
    <>
      <Action
        purpose="alternative"
        label={
          props.puzzle.nextRacks
            ? t`Switch to one move`
            : t`Create a three-rack relay`
        }
        disabled={props.disabled}
        run={() =>
          props.onChange({
            ...props.puzzle,
            nextRacks: props.puzzle.nextRacks
              ? undefined
              : ['CATDOGS', 'MOPLUEY'],
          })
        }
      />
      <RackField
        label={t`Rack (up to seven letters, ? for a blank)`}
        id="word-tiles-editor-rack"
        value={props.puzzle.rack}
        disabled={props.disabled}
        change={(rack) => props.onChange({ ...props.puzzle, rack })}
      />
      <FutureRacks draft={props} />
      <Field
        meaning="number"
        label={t`Target points`}
        value={points()}
        disabled={props.disabled}
        dataSet={{ testid: 'word-tiles-editor-target' }}
        onEdit={(text) => {
          setPoints(text);
          const target = Number(text);
          if (Number.isInteger(target) && target > 0 && target <= 2000)
            props.onChange({ ...props.puzzle, target });
        }}
        onLeave={() => setPoints(String(props.puzzle.target))}
      />
    </>
  );
}

function UnreadableDraft(props: {
  onChooseCopy: (() => void) | undefined;
}): JSX.Element {
  return (
    <Section purpose="validation">
      <Alert severity="error">
        {t`This draft cannot be opened. Choose an earlier saved copy to keep editing.`}
      </Alert>
      <Show when={props.onChooseCopy}>
        {(choose) => (
          <Action
            purpose="alternative"
            label={t`Choose a saved copy`}
            run={() => choose()()}
            dataSet={{ testid: 'word-tiles-editor-choose-copy' }}
          />
        )}
      </Show>
    </Section>
  );
}

function brushFor(value: string): Brush {
  if (value === 'clear') return null;
  return { letter: value.toUpperCase(), blank: value !== value.toUpperCase() };
}

function paintedPuzzle(
  puzzle: WordTilesPuzzle,
  id: string,
  brush: Brush
): WordTilesPuzzle | null {
  const cell = parseCell(id);
  if (cell === null) return null;
  return { ...puzzle, board: painted(puzzle.board, cell, brush) };
}

function editorCells(puzzle: WordTilesPuzzle, disabled: boolean) {
  const frame = { ...newPosition(2, puzzle.lexicon), board: puzzle.board };
  return boardCells(frame, newCandidate('', null), false).map((cell) => ({
    ...cell,
    enabled: !disabled,
  }));
}

type EditorContentProps = {
  readonly puzzle: WordTilesPuzzle;
  readonly disabled: boolean;
  readonly brush: string;
  readonly onBrushChange: (value: string) => void;
  readonly onChange: (next: WordTilesPuzzle) => void;
};

function EditorContent(props: EditorContentProps): JSX.Element {
  const cells = createMemo(() => editorCells(props.puzzle, props.disabled));
  return (
    <ComposePosition
      operation="paint"
      palette={
        <Selection
          purpose="answer"
          label={t`Square tool`}
          options={brushOptions()}
          value={props.brush}
          disabled={props.disabled}
          change={(value) => props.onBrushChange(value)}
          dataSet={{ testid: 'word-tiles-editor-brush' }}
        />
      }
      board={
        <WordPosition
          task="edit"
          testId="word-tiles-editor"
          cells={cells()}
          change={(id) => {
            const next = paintedPuzzle(props.puzzle, id, brushFor(props.brush));
            if (next !== null) props.onChange(next);
          }}
        />
      }
      instructions={
        <Section purpose="form">
          <Fields
            puzzle={props.puzzle}
            disabled={props.disabled}
            onChange={props.onChange}
          />
          <Narrative purpose="metadata">
            {t`Board tiles must join up through the centre square ${cellName(112)} and spell words from the list.`}
          </Narrative>
        </Section>
      }
    />
  );
}

/** The game's own builder tools, loading the word list board words are checked against. */
export function WordTilesPuzzleEditor(props: PuzzleEditorProps): JSX.Element {
  useWordTilesLexicon(() => DEFAULT_LEXICON_KEY);
  return (
    <WordTilesPuzzleEditorView
      definition={props.definition}
      disabled={props.disabled}
      onChange={props.onChange}
      onChooseCopy={props.onChooseCopy}
    />
  );
}

/**
 * The game's own builder tools, presentational: the rack, the target, the
 * square tool and the board it paints. The shared builder owns saving,
 * history, validation and publication.
 */
export function WordTilesPuzzleEditorView(
  props: PuzzleEditorProps
): JSX.Element {
  const puzzle = createMemo(() => readPuzzle(props.definition));
  const [brush, setBrush] = createSignal('clear');
  const change = (next: WordTilesPuzzle) => props.onChange(encodePuzzle(next));
  const valid = createMemo(() => {
    const read = puzzle();
    return read.valid ? read.value : null;
  });
  return (
    <Show
      when={valid()}
      fallback={<UnreadableDraft onChooseCopy={props.onChooseCopy} />}
    >
      {(read) => (
        <EditorContent
          puzzle={read()}
          disabled={props.disabled}
          brush={brush()}
          onBrushChange={(value) => setBrush(value)}
          onChange={change}
        />
      )}
    </Show>
  );
}

function FutureRacks(props: { readonly draft: FieldsProps }) {
  return (
    <Show when={props.draft.puzzle.nextRacks}>
      {(racks) => (
        <>
          <RackField
            label={t`Second rack`}
            id="word-tiles-editor-second"
            value={racks()[0]}
            disabled={props.draft.disabled}
            change={(rack) =>
              props.draft.onChange({
                ...props.draft.puzzle,
                nextRacks: [rack, racks()[1]],
              })
            }
          />
          <RackField
            label={t`Third rack`}
            id="word-tiles-editor-third"
            value={racks()[1]}
            disabled={props.draft.disabled}
            change={(rack) =>
              props.draft.onChange({
                ...props.draft.puzzle,
                nextRacks: [racks()[0], rack],
              })
            }
          />
          <Narrative purpose="annotation">{t`Play once per rack. Words stay on the board. All racks and board tiles share one bag. Reach the combined target in a playtest to publish.`}</Narrative>
        </>
      )}
    </Show>
  );
}
