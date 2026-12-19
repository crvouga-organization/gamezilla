import type { PuzzleEditorProps } from '@libs/game-puzzle-client-ts/puzzle-content-client';
import { canGenerate } from '@libs/numberlink-shared-ts/numberlink-generate';
import type {
  EndpointPair,
  NumberlinkDefinition,
} from '@libs/numberlink-shared-ts/numberlink-types';
import { PAIR_COLORS } from '@libs/numberlink-shared-ts/numberlink-types';
import { ComposePosition } from '@pkgs/game-board-ui-client-ts/composition';
import { PathPuzzle } from '@pkgs/game-board-ui-client-ts/paths';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Field, Quantity } from '@pkgs/ui-semantic-client-ts/semantic-field';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Selection } from '@pkgs/ui-semantic-client-ts/semantic-selection';
import { Alert } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { Confirmation } from '@pkgs/ui-semantic-client-ts/semantic-surface';
import { useCreateId, useRandom } from '@pkgs/uuid-client-ts/solid';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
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

function RemoveEndpoints(props: {
  editor: Editor;
  disabled: boolean;
}): JSX.Element {
  const [all, setAll] = createSignal(false);
  const close = () => {
    setAll(false);
    props.editor.setRemoving(null);
  };
  return (
    <>
      <Action
        scope="turn"
        purpose="alternative"
        task="clear"
        label={<Trans>Clear endpoints</Trans>}
        disabled={props.disabled || props.editor.board()?.pairs.length === 0}
        run={() => setAll(true)}
      />
      <Confirmation
        consequence="destructive"
        visible={all() || props.editor.removing() !== null}
        onCancel={close}
        title={
          all() ? (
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
          all() ? <Trans>Clear endpoints</Trans> : <Trans>Remove pair</Trans>
        }
        onConfirm={() => {
          const id = props.editor.removing();
          if (all()) props.editor.clear();
          else if (id !== null) props.editor.remove(id);
          close();
        }}
      />
    </>
  );
}

function BoardSettings(props: {
  editor: Editor;
  board: NumberlinkDefinition;
  disabled: boolean;
}): JSX.Element {
  const { t } = useLingui();
  const random = useRandom();
  return (
    <>
      <Show when={canGenerate(props.board)}>
        <Action
          purpose="alternative"
          label={t`Generate random puzzle`}
          disabled={props.disabled}
          run={() => props.editor.generate(random)}
        />
      </Show>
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
    <>
      <PathPuzzle
        task="edit"
        definition={props.board}
        disabled={props.disabled}
        onActivate={props.editor.place}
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
      <Show when={props.editor.error()}>
        {(error) => <Alert severity="error">{error()}</Alert>}
      </Show>
    </>
  );
}

function EditorTools(props: {
  editor: Editor;
  board: NumberlinkDefinition;
  disabled: boolean;
}): JSX.Element {
  return (
    <>
      <TerrainTools
        controls={props.editor.tools}
        board={props.board}
        selectedLabel={props.editor.pair()?.label}
        disabled={props.disabled}
      />
      <Show when={props.editor.tools.tool() === 'pair'}>
        <Show when={props.editor.pair()}>
          {(pair) => (
            <>
              <NumberlinkPlacementTarget
                pair={pair()}
                endpoint={props.editor.endpoint()}
              />
              <PairTools
                editor={props.editor}
                pair={pair()}
                disabled={props.disabled}
              />
            </>
          )}
        </Show>
      </Show>
      <RemoveEndpoints editor={props.editor} disabled={props.disabled} />
      <BoardSettings
        editor={props.editor}
        board={props.board}
        disabled={props.disabled}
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
