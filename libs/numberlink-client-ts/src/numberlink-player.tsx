import type {
  PuzzlePlayerProps,
  PuzzlePreviewProps,
} from '@libs/game-puzzle-client-ts/puzzle-content-client';
import { parseNumberlinkAction } from '@libs/numberlink-shared-ts/numberlink-action';
import { decodeNumberlinkDefinition } from '@libs/numberlink-shared-ts/numberlink-definition';
import { severedTails } from '@libs/numberlink-shared-ts/numberlink-drawing';
import {
  applyNumberlinkAction,
  connectedPairs,
  decodeNumberlinkState,
} from '@libs/numberlink-shared-ts/numberlink-state';
import type {
  NumberlinkDefinition,
  NumberlinkState,
} from '@libs/numberlink-shared-ts/numberlink-types';
import { PathPuzzle } from '@pkgs/game-board-ui-client-ts/paths';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { useSpaceSessionStatus } from '@pkgs/ui-semantic-client-ts/semantic-session';
import { Alert } from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import { createEffect, createMemo, Show } from 'solid-js';
import { createNumberlinkDrawing } from './create-numberlink-drawing';
import {
  finishAtEndPreference,
  flashBlockedPreference,
  showCutPathsPreference,
} from './numberlink-preferences';

function createRemoteDrawing(props: {
  definition: NumberlinkDefinition;
  state: NumberlinkState;
  pathPreview: PuzzlePlayerProps['pathPreview'];
}) {
  return createMemo(() => {
    const text = props.pathPreview?.action;
    if (text == null) return null;
    const action = parseNumberlinkAction(text);
    if (action === null || action.cells.length === 0) return null;
    const preview = applyNumberlinkAction(
      props.definition,
      props.state,
      action
    );
    return preview.valid
      ? { pairId: action.pairId, state: preview.value }
      : null;
  });
}

function Drawing(props: {
  definition: NumberlinkDefinition;
  state: NumberlinkState;
  disabled: boolean;
  onAction: (action: string) => void;
  pathPreview: PuzzlePlayerProps['pathPreview'];
}): JSX.Element {
  const finishAtEnd = finishAtEndPreference.use();
  const showCutPaths = showCutPathsPreference.use();
  const flashBlocked = flashBlockedPreference.use();
  const drawing = createNumberlinkDrawing({
    definition: () => props.definition,
    state: () => props.state,
    disabled: () => props.disabled,
    sharing: () => !!props.pathPreview,
    finishAtEnd,
    onAction: (action) => props.onAction(JSON.stringify(action)),
  });
  createEffect(drawing.gesture, (action) => {
    props.pathPreview?.show(
      action === null ? null : () => JSON.stringify(action)
    );
  });
  const remote = createRemoteDrawing(props);
  const drawingPair = createMemo(() => remote()?.pairId ?? drawing.scenePair());
  const state = () => remote()?.state ?? drawing.preview();
  const joined = createMemo(() => connectedPairs(props.definition, state()), {
    equals: (a, b) =>
      a.length === b.length && a.every((pair, index) => pair === b[index]),
  });
  const severed = createMemo(() => {
    if (!showCutPaths()) return undefined;
    const preview = remote();
    return preview === null
      ? drawing.severed()
      : severedTails(props.state, preview.state);
  });
  return (
    <PathPuzzle
      task="solve"
      liveStroke={remote() ? undefined : drawing.liveStroke}
      labelState={remote()?.state ?? drawing.labelState()}
      definition={props.definition}
      state={state()}
      joined={joined()}
      severed={severed()}
      drawingPair={drawingPair()}
      rejected={flashBlocked() ? drawing.rejected() : undefined}
      disabled={props.disabled}
      begin={drawing.begin}
      extend={drawing.extend}
      finish={drawing.finish}
      interrupt={drawing.release}
      onActivate={drawing.activate}
      tip={drawing.tip}
      clear={drawing.clear}
      cancel={drawing.abandon}
    />
  );
}

function createNumberlinkInput(props: PuzzlePlayerProps) {
  const serializedDefinition = createMemo(() => props.definition);
  const definition = createMemo(() =>
    decodeNumberlinkDefinition(serializedDefinition())
  );
  const serializedState = createMemo(() => props.state);
  return createMemo(() => {
    const board = definition();
    if (!board.valid) return null;
    const state = decodeNumberlinkState(board.value, serializedState());
    return state.valid ? { definition: board.value, state: state.value } : null;
  });
}

/** Join matching numbered endpoints while filling the board with paths. */
export function NumberlinkPlayer(props: PuzzlePlayerProps): JSX.Element {
  const device = useSpaceSessionStatus();
  const disabled = createMemo(() => props.disabled || !!device?.readOnly);
  const input = createNumberlinkInput(props);
  return (
    <Show
      when={input()}
      fallback={
        <Alert severity="error">
          <Trans>
            This puzzle cannot be opened. Return to its overview and choose a
            saved edition.
          </Trans>
        </Alert>
      }
    >
      {(value) => (
        <Drawing
          definition={value().definition}
          state={value().state}
          disabled={disabled()}
          onAction={props.onAction}
          pathPreview={props.pathPreview}
        />
      )}
    </Show>
  );
}

/** Show the numbered endpoints of a Numberlink puzzle before starting it. */
export function NumberlinkPreview(props: PuzzlePreviewProps): JSX.Element {
  const input = createMemo(() => {
    const board = decodeNumberlinkDefinition(props.definition);
    return board.valid ? board.value : null;
  });
  return (
    <Show
      when={input()}
      fallback={
        <Alert
          severity="error"
          dataSet={{ testid: 'numberlink-preview-unreadable' }}
        >
          <Trans>This puzzle cannot be shown.</Trans>
        </Alert>
      }
    >
      {(board) => (
        <PathPuzzle
          definition={board()}
          task="inspect"
          state={{ paths: [] }}
          joined={[]}
        />
      )}
    </Show>
  );
}
