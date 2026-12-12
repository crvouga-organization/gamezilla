import type { PuzzleEditorProps } from '@libs/game-puzzle-client-ts/puzzle-content-client';
import type {
  EndpointPair,
  NumberlinkDefinition,
} from '@libs/numberlink-shared-ts/numberlink-types';
import { PAIR_COLORS } from '@libs/numberlink-shared-ts/numberlink-types';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { EditorWorkbench } from '@pkgs/ui-root-client-ts/editor-workbench';
import { XIcon } from '@pkgs/ui-root-client-ts/icons';
import { NumberStepper } from '@pkgs/ui-root-client-ts/number-stepper';
import { Action } from '@pkgs/ui-root-client-ts/semantic-action';
import { Alert } from '@pkgs/ui-root-client-ts/semantic-alert';
import { Confirmation } from '@pkgs/ui-root-client-ts/semantic-confirmation';
import { Field } from '@pkgs/ui-root-client-ts/semantic-field';
import { Selection } from '@pkgs/ui-root-client-ts/semantic-selection';
import { StackVertical } from '@pkgs/ui-root-client-ts/stack';
import { useCreateId } from '@pkgs/uuid-client-ts/solid';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { NumberlinkBoard } from './numberlink-board';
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
    <StackVertical gap="md">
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
    </StackVertical>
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
        icon={XIcon}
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
  return (
    <>
      <NumberStepper
        label={t`Columns`}
        dataSet={{ testid: 'numberlink-columns' }}
        value={props.board.width}
        min={2}
        max={20}
        disabled={props.disabled}
        onChange={(n) => props.editor.resize('width', n)}
      />
      <NumberStepper
        label={t`Rows`}
        dataSet={{ testid: 'numberlink-rows' }}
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
      <NumberlinkBoard
        definition={props.board}
        state={{ paths: [] }}
        disabled={props.disabled}
        onActivate={props.editor.place}
        editing
        onTraceStart={gesture.start}
        onTraceMove={gesture.move}
        onTraceEnd={() => gesture.release(false)}
        onTraceCancel={(reason) =>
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
    <EditorWorkbench
      narrowOrder="canvas-first"
      canvas={
        <EditorCanvas
          editor={props.editor}
          board={props.board}
          disabled={props.disabled}
        />
      }
      tools={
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
  return <NumberlinkEditorView {...props} createId={createId} />;
}

function UnreadableDraft(props: {
  onChooseCopy: (() => void) | undefined;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <StackVertical gap="sm" align="start">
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
    </StackVertical>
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
