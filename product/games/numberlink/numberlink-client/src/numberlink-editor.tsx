import { useClockContext } from '@platform/clock-client/solid';
import { createWallFramePort } from '@platform/clock-client/wall';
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
import { formatNotationCell } from '@product/numberlink-shared/numberlink-notation-records';
import type {
  EndpointPair,
  NumberlinkDefinition,
} from '@product/numberlink-shared/numberlink-types';
import { PAIR_COLORS } from '@product/numberlink-shared/numberlink-types';
import type { JSX } from '@solidjs/web';
import { createSignal, onCleanup, onSettled, Show } from 'solid-js';
import { NumberlinkBoardOptions } from './numberlink-board-options';
import { NumberlinkPlacementTarget } from './numberlink-placement-target';
import { TerrainTools, ToolActions } from './numberlink-terrain-tools';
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
    <Section purpose="bar">
      <Section purpose="field">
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
      </Section>
      <Section purpose="field">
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
    </Section>
  );
}

function RemovalConfirmation(props: { editor: Editor }): JSX.Element {
  const { t } = useLingui();
  const all = () => props.editor.removing() === 'all';
  const dismiss = () => {
    if (all()) {
      onSettled(() => {
        props.editor.tools.optionsAction.resume();
      });
    }
    props.editor.setRemoving(null);
  };
  const message = () => {
    const pair = props.editor.removing();
    if (pair === null) return '';
    if (pair === 'all')
      return t`This removes every pair and all waypoints from your draft. Published editions stay the same.`;
    const first = formatNotationCell(pair.endpoints[0]);
    const second = formatNotationCell(pair.endpoints[1]);
    return t`This removes both endpoints (${first} and ${second}) and any waypoints for this pair. Published editions stay the same.`;
  };
  return (
    <Confirmation
      consequence="destructive"
      visible={props.editor.removing() !== null}
      onCancel={dismiss}
      title={
        all() ? (
          <Trans>Clear every endpoint?</Trans>
        ) : (
          <Trans>Remove this pair?</Trans>
        )
      }
      message={message()}
      confirmLabel={
        all() ? <Trans>Clear endpoints</Trans> : <Trans>Remove pair</Trans>
      }
      onConfirm={() => {
        const target = props.editor.removing();
        dismiss();
        if (target === 'all') props.editor.clear();
        else if (target) props.editor.remove(target.id);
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
    <Section purpose="bar">
      <Section purpose="field">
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
      </Section>
      <Section purpose="field">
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
      </Section>
    </Section>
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

function createEditorTap(editor: () => Editor) {
  const { frame, timers, clock } = useClockContext();
  const paint = frame ?? createWallFramePort(timers, clock);
  let pending: number | undefined;
  const cancel = () => {
    if (pending !== undefined) paint.cancel(pending);
    pending = undefined;
  };
  onCleanup(cancel);
  const tap = (index: number) => {
    const draft = editor().board();
    if (editor().tools.tool() !== 'erase' || !paint.synchronizedWithPaint) {
      editor().place(index);
      return;
    }
    const afterReleasePaint = () => {
      pending = undefined;
      if (draft === editor().board() && editor().tools.tool() === 'erase')
        editor().place(index);
    };
    pending = paint.request(() => {
      pending = paint.request(afterReleasePaint);
    });
  };
  return { tap, cancel };
}

function createPlacementGesture(editor: () => Editor) {
  const activation = createEditorTap(editor);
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
    if (tap) activation.tap(from);
    else if (to !== undefined && to !== from) editor().move(to, from);
  }
  return {
    target,
    start(index: number) {
      activation.cancel();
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

type WorkbenchProps = {
  editor: Editor;
  board: NumberlinkDefinition;
  disabled: boolean;
};

function EditingArea(props: WorkbenchProps): JSX.Element {
  const actions = () => (
    <ToolActions
      controls={props.editor.tools}
      board={props.board}
      selectedLabel={props.editor.pair()?.label}
    />
  );
  return (
    <Section
      purpose="playArea"
      reviewing={
        props.editor.removing() !== null || props.editor.tools.adjusting()
      }
      testId="numberlink-edit-area"
      board={() => (
        <Section purpose="sequence">
          <Show when={props.editor.tools.options()}>
            {actions()}
            <BoardSize
              editor={props.editor}
              board={props.board}
              disabled={props.disabled}
            />
          </Show>
          <EditorCanvas
            editor={props.editor}
            board={props.board}
            disabled={props.disabled}
          />
          <Show when={!props.editor.tools.options()}>
            {actions()}
            <TerrainTools
              controls={props.editor.tools}
              disabled={props.disabled}
            />
          </Show>
        </Section>
      )}
    />
  );
}

function EditorTools(props: WorkbenchProps): JSX.Element {
  const random = useRandom();
  return (
    <>
      <Show when={props.editor.tools.options()}>
        <TerrainTools controls={props.editor.tools} disabled={props.disabled} />
        <NumberlinkBoardOptions
          board={props.board}
          disabled={props.disabled}
          chooseCells={props.editor.tools.shape}
          chooseEdges={props.editor.tools.wrap}
          generate={() => props.editor.generate(random)}
          clear={() => props.editor.setRemoving('all')}
        />
      </Show>
      <SelectedPair editor={props.editor} disabled={props.disabled} />
      <RemovalConfirmation editor={props.editor} />
    </>
  );
}

function NumberlinkWorkbench(props: WorkbenchProps): JSX.Element {
  return (
    <ComposePosition
      operation="define"
      board={
        <EditingArea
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
            purpose="primary"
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
