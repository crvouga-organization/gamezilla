import type {
  PuzzlePlayerProps,
  PuzzlePreviewProps,
} from '@libs/game-puzzle-client-ts/puzzle-content-client';
import { parseNumberlinkAction } from '@libs/numberlink-shared-ts/numberlink-action';
import { decodeNumberlinkDefinition } from '@libs/numberlink-shared-ts/numberlink-definition';
import { severedTails } from '@libs/numberlink-shared-ts/numberlink-drawing';
import { analyzeNumberlinkTopology } from '@libs/numberlink-shared-ts/numberlink-path-validation';
import {
  applyNumberlinkAction,
  connectedPairs,
  decodeNumberlinkState,
  numberlinkComplete,
} from '@libs/numberlink-shared-ts/numberlink-state';
import type {
  NumberlinkAction,
  NumberlinkDefinition,
  NumberlinkState,
} from '@libs/numberlink-shared-ts/numberlink-types';
import { PathPuzzle } from '@pkgs/game-board-ui-client-ts/paths';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import {
  type GameCuePort,
  GameCuePortProvider,
} from '@pkgs/turn-game-client-ts/game-cue-port';
import { useSpaceSessionStatus } from '@pkgs/ui-semantic-client-ts/semantic-session';
import { Alert } from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import { createEffect, createMemo, createSignal, Show } from 'solid-js';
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

function findExternalHintStep(
  definition: NumberlinkDefinition,
  previous: NumberlinkState,
  next: NumberlinkState
): { readonly pairId: string; readonly cellIndex: number } | null {
  let prevTotal = 0;
  for (const path of previous.paths) prevTotal += path.cells.length;
  let nextTotal = 0;
  for (const path of next.paths) nextTotal += path.cells.length;
  if (nextTotal <= prevTotal) return null;
  const prevByPair = new Map(
    previous.paths.map((path) => [path.pairId, path.cells])
  );
  let match: { readonly pairId: string; readonly cellIndex: number } | null =
    null;
  for (const path of next.paths) {
    const before = prevByPair.get(path.pairId);
    if (before !== undefined && path.cells.length <= before.length) continue;
    const tip = path.cells.at(-1);
    if (tip === undefined || match !== null) return null;
    match = {
      pairId: path.pairId,
      cellIndex: tip.y * definition.width + tip.x,
    };
  }
  return match;
}

function actionMatchesPath(
  action: NumberlinkAction,
  state: NumberlinkState
): boolean {
  const path = state.paths.find((entry) => entry.pairId === action.pairId);
  if (action.cells.length === 0) return path === undefined;
  if (path === undefined || path.cells.length !== action.cells.length)
    return false;
  return action.cells.every((cell, i) => {
    const at = path.cells[i];
    return at !== undefined && at.x === cell.x && at.y === cell.y;
  });
}

function createExternalHintTracker(props: {
  definition: NumberlinkDefinition;
  state: NumberlinkState;
  onAction: (action: string) => void;
}) {
  const [hinted, setHinted] = createSignal<{
    readonly pairId: string;
    readonly cellIndex: number;
  } | null>(null);
  let pendingOwnAction: NumberlinkAction | null = null;
  let lastDefinition: NumberlinkDefinition | undefined;
  let lastState: NumberlinkState | undefined;
  const emitAction = (action: NumberlinkAction): void => {
    setHinted(null);
    pendingOwnAction = action;
    props.onAction(JSON.stringify(action));
  };
  createEffect(
    () => [props.definition, props.state] as const,
    ([definition, nextState]) => {
      if (
        lastDefinition === undefined ||
        lastState === undefined ||
        definition !== lastDefinition
      ) {
        lastDefinition = definition;
        lastState = nextState;
        pendingOwnAction = null;
        setHinted(null);
        return;
      }
      if (nextState === lastState) return;
      const own =
        pendingOwnAction !== null &&
        actionMatchesPath(pendingOwnAction, nextState);
      pendingOwnAction = null;
      const detected = own
        ? null
        : findExternalHintStep(definition, lastState, nextState);
      lastState = nextState;
      setHinted(detected);
    }
  );
  return {
    hinted,
    clear: () => setHinted(null),
    emitAction,
  };
}

function createDrawingModel(props: {
  definition: NumberlinkDefinition;
  state: NumberlinkState;
  disabled: boolean;
  onAction: (action: string) => void;
  pathPreview: PuzzlePlayerProps['pathPreview'];
}) {
  const finishAtEnd = finishAtEndPreference.use();
  const showCutPaths = showCutPathsPreference.use();
  const flashBlocked = flashBlockedPreference.use();
  const hint = createExternalHintTracker(props);
  const drawing = createNumberlinkDrawing({
    definition: () => props.definition,
    state: () => props.state,
    disabled: () => props.disabled,
    sharing: () => !!props.pathPreview,
    finishAtEnd,
    onAction: (action) => hint.emitAction(action),
  });
  createEffect(drawing.gesture, (action) => {
    props.pathPreview?.show(
      action === null ? null : () => JSON.stringify(action)
    );
  });
  const remote = createRemoteDrawing(props);
  const drawingPair = createMemo(() => remote()?.pairId ?? drawing.scenePair());
  const state = () => remote()?.state ?? drawing.preview();
  const topology = createMemo(() =>
    analyzeNumberlinkTopology(
      props.definition,
      remote()?.state ?? drawing.labelState()
    )
  );
  const solved = createMemo(() =>
    numberlinkComplete(props.definition, props.state)
  );
  const severed = createMemo(() => {
    if (!showCutPaths()) return undefined;
    const preview = remote();
    return preview === null
      ? drawing.severed()
      : severedTails(props.state, preview.state);
  });
  return {
    flashBlocked,
    hint,
    drawing,
    remote,
    drawingPair,
    state,
    topology,
    solved,
    severed,
  };
}

function Drawing(props: {
  definition: NumberlinkDefinition;
  state: NumberlinkState;
  disabled: boolean;
  onAction: (action: string) => void;
  pathPreview: PuzzlePlayerProps['pathPreview'];
}): JSX.Element {
  const m = createDrawingModel(props);
  const begin = (index: number) => {
    m.hint.clear();
    m.drawing.begin(index);
  };
  const activate = (index: number) => {
    m.hint.clear();
    m.drawing.activate(index);
  };
  return (
    <PathPuzzle
      task="solve"
      liveStroke={m.remote() ? undefined : m.drawing.liveStroke}
      labelState={m.remote()?.state ?? m.drawing.labelState()}
      definition={props.definition}
      state={m.state()}
      joined={connectedPairs(props.definition, m.state())}
      severed={m.severed()}
      drawingPair={m.drawingPair()}
      rejected={m.flashBlocked() ? m.drawing.rejected() : undefined}
      deadEndCells={m.topology().deadEndCells}
      unreachableCells={m.topology().unreachableCells}
      blockedPairs={m.topology().blockedPairIds}
      hintedCell={m.hint.hinted()?.cellIndex}
      hintedPair={m.hint.hinted()?.pairId}
      solved={m.solved()}
      disabled={props.disabled}
      begin={begin}
      extend={m.drawing.extend}
      finish={m.drawing.finish}
      interrupt={m.drawing.release}
      onActivate={activate}
      tip={m.drawing.tip}
      clear={m.drawing.clear}
      cancel={m.drawing.abandon}
    />
  );
}

function createNumberlinkInput(props: PuzzlePlayerProps) {
  const definition = createMemo(() =>
    decodeNumberlinkDefinition(props.definition)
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

export type NumberlinkCueListener = (
  cue: Parameters<GameCuePort['play']>[0],
  rate: number | undefined
) => void;

/** Observe Numberlink board sound cues without depending on turn-game internals. */
export function NumberlinkCueProvider(props: {
  onCue: NumberlinkCueListener;
  children: JSX.Element;
}): JSX.Element {
  return (
    <GameCuePortProvider
      port={{
        play: (cue, options) => {
          props.onCue(cue, options?.playbackRate);
        },
      }}
    >
      {props.children}
    </GameCuePortProvider>
  );
}
