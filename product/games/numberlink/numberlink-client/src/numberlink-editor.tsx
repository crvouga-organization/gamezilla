import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Field, Quantity } from '@platform/ui-semantic-client/semantic-field';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Selection } from '@platform/ui-semantic-client/semantic-selection';
import { Alert } from '@platform/ui-semantic-client/semantic-state';
import { Confirmation } from '@platform/ui-semantic-client/semantic-surface';
import { useCreateId, useRandom } from '@platform/uuid-client/solid';
import { ComposePosition } from '@product/game-board-ui-client/composition';
import { PathPuzzle } from '@product/game-board-ui-client/paths';
import type { PuzzleEditorProps } from '@product/game-puzzle-client/puzzle-packs-client';
import type {
  EndpointPair,
  NumberlinkDefinition,
} from '@product/numberlink-shared/numberlink-types';
import { PAIR_COLORS } from '@product/numberlink-shared/numberlink-types';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { NumberlinkBoardOptions } from './numberlink-board-options';
import { NumberlinkPlacementTarget } from './numberlink-placement-target';
import { TerrainTools } from './numberlink-terrain-tools';
import {
  type NumberlinkEditorInputs,
  useNumberlinkEditor,
} from './use-numberlink-editor';

type Editor = ReturnType<typeof useNumberlinkEditor>;

function PairTools(props: {
  editor: Editor;
  pair: EndpointPair;
  disabled: boolean;
}): JSX.Element {
  const { t } = useLingui();
  const names = () => ({
    red: t`Red`,
    orange: t`Orange`,
    yellow: t`Yellow`,
    green: t`Green`,
    blue: t`Blue`,
    purple: t`Purple`,
  });
  return (
    <Section purpose="form">
      <Field
        meaning="digits"
        label={t`Pair label`}
        value={props.pair.label}
        limit={3}
        disabled={props.disabled}
        onEdit={(label) =>
          props.editor.editPair({
            ...props.pair,
            label: label.replace(/\D/g, ''),
          })
        }
        dataSet={{ testid: 'numberlink-pair-label' }}
      />
      <Selection
        purpose="answer"
        label={t`Pair color`}
        options={PAIR_COLORS.map((color) => ({
          value: color,
          label: names()[color],
        }))}
        value={props.pair.color}
        disabled={props.disabled}
        change={(color) => props.editor.editPair({ ...props.pair, color })}
      />
    </Section>
  );
}

function RemovalConfirmation(props: {
  editor: Editor;
  all: boolean;
  close: () => void;
}): JSX.Element {
  return (
    <Confirmation
      consequence="destructive"
      visible={props.all || props.editor.removing() !== null}
      onCancel={props.close}
      title={
        props.all ? (
          <Trans>Clear every endpoint?</Trans>
        ) : (
          <Trans>Remove this pair?</Trans>
        )
      }
      message={
        <Trans>
          This changes your working draft. Published editions keep their
          endpoints.
        </Trans>
      }
      confirmLabel={
        props.all ? <Trans>Clear endpoints</Trans> : <Trans>Remove pair</Trans>
      }
      onConfirm={() => {
        const id = props.editor.removing();
        if (props.all) props.editor.clear();
        else if (id !== null) props.editor.remove(id);
        props.close();
      }}
    />
  );
}

function BoardSize(props: {
  editor: Editor;
  board: NumberlinkDefinition;
  disabled: boolean;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <>
      <Quantity
        meaning="count"
        label={t`Columns`}
        testId="numberlink-columns"
        value={props.board.width}
        min={2}
        max={20}
        disabled={props.disabled}
        onChange={(n) => props.editor.resize('width', n)}
      />
      <Quantity
        meaning="count"
        label={t`Rows`}
        testId="numberlink-rows"
        value={props.board.height}
        min={2}
        max={20}
        disabled={props.disabled}
        onChange={(n) => props.editor.resize('height', n)}
      />
    </>
  );
}

function selectedCellIndex(
  editor: Editor,
  board: NumberlinkDefinition
): number | undefined {
  if (editor.tools.tool() !== 'pair') return editor.tools.pending();
  const cell = editor.pair()?.endpoints[editor.endpoint()];
  return cell === undefined ? undefined : cell.y * board.width + cell.x;
}

function createPlacementGesture(editor: () => Editor) {
  let source: number | undefined;
  let draft: NumberlinkDefinition | null = null;
  let destination: number | undefined;
  const [target, showTarget] = createSignal<number>();
  function setTarget(index: number | undefined) {
    destination = index;
    showTarget(index);
  }
  function reset() {
    source = undefined;
    setTarget(undefined);
  }
  function release(tap: boolean) {
    const from = source;
    const to = destination;
    reset();
    if (from === undefined || draft !== editor().board()) return;
    if (tap) editor().place(from);
    else if (to !== undefined && to !== from) editor().move(to, from);
  }
  return {
    target,
    start(index: number) {
      draft = editor().board();
      source = index;
      setTarget(index);
    },
    move(index: number) {
      const from = source;
      if (from === undefined || !draft || editor().tools.tool() !== 'pair')
        return;
      const width = draft.width;
      if (
        draft.pairs.some((pair) =>
          pair.endpoints.some((c) => c.y * width + c.x === from)
        )
      )
        setTarget(index);
    },
    release,
    reset,
  };
}

function EditorCanvas(props: {
  editor: Editor;
  board: NumberlinkDefinition;
  disabled: boolean;
}): JSX.Element {
  const gesture = createPlacementGesture(() => props.editor);
  return (
    <Section purpose="unit">
      <NumberlinkPlacementTarget editor={props.editor} board={props.board} />
      <PathPuzzle
        task="edit"
        definition={props.board}
        disabled={props.disabled}
        onActivate={props.editor.place}
        cancelPlacement={() => {
          const first = props.editor.tools.pending();
          if (first === undefined) return false;
          props.editor.place(first);
          return true;
        }}
        begin={gesture.start}
        extend={gesture.move}
        finish={() => gesture.release(false)}
        interrupt={(reason) =>
          reason === 'stationary' ? gesture.release(true) : gesture.reset()
        }
        selectedCell={
          gesture.target() ?? selectedCellIndex(props.editor, props.board)
        }
      />
    </Section>
  );
}

function SelectedPair(props: {
  editor: Editor;
  disabled: boolean;
}): JSX.Element {
  return (
    <Show when={props.editor.tools.tool() === 'pair'}>
      <Show when={props.editor.pair()}>
        {(pair) => (
          <PairTools
            editor={props.editor}
            pair={pair()}
            disabled={props.disabled}
          />
        )}
      </Show>
    </Show>
  );
}

function EditorTools(props: {
  editor: Editor;
  board: NumberlinkDefinition;
  disabled: boolean;
}): JSX.Element {
  const random = useRandom();
  const [clearing, setClearing] = createSignal(false);
  return (
    <>
      <TerrainTools
        controls={props.editor.tools}
        board={props.board}
        selectedLabel={props.editor.pair()?.label}
        disabled={props.disabled}
      />
      <SelectedPair editor={props.editor} disabled={props.disabled} />
      <BoardSize
        editor={props.editor}
        board={props.board}
        disabled={props.disabled}
      />
      <NumberlinkBoardOptions
        board={props.board}
        disabled={props.disabled}
        chooseCells={props.editor.tools.shape}
        chooseEdges={props.editor.tools.wrap}
        generate={() => props.editor.generate(random)}
        clear={() => setClearing(true)}
      />
      <RemovalConfirmation
        editor={props.editor}
        all={clearing()}
        close={() => {
          setClearing(false);
          props.editor.setRemoving(null);
        }}
      />
    </>
  );
}

function NumberlinkWorkbench(props: {
  editor: Editor;
  board: NumberlinkDefinition;
  disabled: boolean;
}): JSX.Element {
  return (
    <ComposePosition
      operation="define"
      board={
        <EditorCanvas
          editor={props.editor}
          board={props.board}
          disabled={props.disabled}
        />
      }
      rules={
        <EditorTools
          editor={props.editor}
          board={props.board}
          disabled={props.disabled}
        />
      }
    />
  );
}

/** Shared authoring owns saving, history, validation, playtesting and publication. */
export function NumberlinkEditor(props: PuzzleEditorProps): JSX.Element {
  const createId = useCreateId();
  return (
    <NumberlinkEditorView
      definition={props.definition}
      disabled={props.disabled}
      onChange={props.onChange}
      onChooseCopy={props.onChooseCopy}
      createId={createId}
    />
  );
}

function UnreadableDraft(props: {
  onChooseCopy: (() => void) | undefined;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="validation">
      <Alert severity="error">
        <Trans>
          This draft cannot be opened. Choose an earlier saved copy to keep
          editing.
        </Trans>
      </Alert>
      <Show when={props.onChooseCopy}>
        {(choose) => (
          <Action
            purpose="alternative"
            label={t`Choose a saved copy`}
            run={() => choose()()}
            dataSet={{ testid: 'numberlink-editor-choose-copy' }}
          />
        )}
      </Show>
    </Section>
  );
}

/**
 * The Numberlink builder's own tools, presentational: board size and
 * coverage, the endpoints on the board, and each pair's label, color and
 * endpoints. New pairs take their id from `createId`.
 */
export function NumberlinkEditorView(
  props: NumberlinkEditorInputs
): JSX.Element {
  const editor = useNumberlinkEditor(props);
  return (
    <Show
      when={editor.board()}
      fallback={<UnreadableDraft onChooseCopy={props.onChooseCopy} />}
    >
      {(board) => (
        <NumberlinkWorkbench
          editor={editor}
          board={board()}
          disabled={props.disabled}
        />
      )}
    </Show>
  );
}
