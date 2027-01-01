import { createSteadyEffect } from '@platform/clock-client/steady';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { Alert } from '@platform/ui-semantic-client/semantic-state';
import { PathPuzzle, PathSymbols } from '@product/game-board-ui-client/paths';
import {
  type PuzzlePackPlayerProps,
  type PuzzlePreviewProps,
  usePuzzleLibraryNavigation,
} from '@product/game-puzzle-client/puzzle-packs-client';
import { parseNumberlinkAction } from '@product/numberlink-shared/numberlink-action';
import { decodeNumberlinkDefinition } from '@product/numberlink-shared/numberlink-definition';
import { severedTails } from '@product/numberlink-shared/numberlink-drawing';
import { readNumberlinkInput } from '@product/numberlink-shared/numberlink-puzzle-packs';
import {
  applyNumberlinkAction,
  connectedPairs,
} from '@product/numberlink-shared/numberlink-state';
import type {
  NumberlinkDefinition,
  NumberlinkState,
} from '@product/numberlink-shared/numberlink-types';
import type { JSX } from '@solidjs/web';
import { createMemo, Match, onCleanup, Show, Switch } from 'solid-js';
import { createNumberlinkDrawing } from './create-numberlink-drawing';
import {
  finishAtEndPreference,
  flashBlockedPreference,
  showCutPathsPreference,
} from './numberlink-preferences';

export { NumberlinkReview } from './numberlink-replay';

function createRemoteDrawing(props: {
  definition: NumberlinkDefinition;
  state: NumberlinkState;
  pathPreview: PuzzlePackPlayerProps['pathPreview'];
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

function encodePreview(action: unknown) {
  return action === null ? null : () => JSON.stringify(action);
}

function shareDrawing(
  props: Pick<PuzzlePackPlayerProps, 'pathPreview'>,
  drawing: ReturnType<typeof createNumberlinkDrawing>
) {
  let clear: (() => void) | undefined;
  createSteadyEffect(
    () => ({ show: props.pathPreview?.show, action: drawing.gesture() }),
    ({ show, action }, previous) => {
      clear = action && show ? () => show(null) : undefined;
      if (previous && previous.show !== show) {
        previous.show?.(null);
        if (action !== null) drawing.cancel();
        return;
      }
      show?.(encodePreview(action));
    }
  );
  onCleanup(() => clear?.());
}

function Drawing(props: {
  definition: NumberlinkDefinition;
  state: NumberlinkState;
  disabled: boolean;
  onAction: (action: string) => void;
  pathPreview: PuzzlePackPlayerProps['pathPreview'];
}): JSX.Element {
  const finishAtEnd = finishAtEndPreference.use();
  const showCutPaths = showCutPathsPreference.use();
  const flashBlocked = flashBlockedPreference.use();
  const drawing = createNumberlinkDrawing({
    definition: () => props.definition,
    state: () => props.state,
    disabled: () => props.disabled,
    sharing: () => !!props.pathPreview,
    showCutPaths,
    finishAtEnd,
    onAction: (action) => props.onAction(JSON.stringify(action)),
    onPreview: (action) => props.pathPreview?.show(encodePreview(action)),
  });
  shareDrawing(props, drawing);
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
      tapPath={drawing.gesture}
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
      extendSegment={drawing.extendSegment}
      finish={drawing.finish}
      interrupt={drawing.release}
      onActivate={drawing.activate}
      tip={drawing.tip}
      clear={drawing.clear}
      cancel={drawing.abandon}
    />
  );
}

function MorePuzzles(): JSX.Element {
  const { t } = useLingui();
  const openLibrary = usePuzzleLibraryNavigation();
  return (
    <Action
      purpose="primary"
      label={t`More puzzles`}
      task="coordinates"
      run={openLibrary}
    />
  );
}

function UnopenableNotice(props: {
  readonly context: PuzzlePackPlayerProps['context'];
}): JSX.Element {
  const { t } = useLingui();
  const action = () => {
    const run = props.context?.kind === 'pack' && props.context.onOpenPack;
    return run ? { label: t`Pack overview`, run } : undefined;
  };
  return (
    <Alert
      severity="error"
      action={action()}
      dataSet={{ testid: 'numberlink-unreadable' }}
    >
      <Switch
        fallback={
          <Trans>This puzzle cannot be opened. Choose another puzzle.</Trans>
        }
      >
        <Match when={action()}>
          <Trans>
            This puzzle cannot be opened. Choose another in this pack.
          </Trans>
        </Match>
        <Match when={props.context?.kind === 'pack'}>
          <Trans>
            This puzzle cannot be opened. Choose another from Pack overview.
          </Trans>
        </Match>
        <Match when={props.context?.kind === 'playtest'}>
          <Trans>
            This draft cannot be opened. Go back to the builder to fix it.
          </Trans>
        </Match>
      </Switch>
      <Show when={props.context?.shellOffersWayOn === false}>
        <MorePuzzles />
      </Show>
    </Alert>
  );
}

/** Join matching numbered endpoints while filling the board with paths. */
export function NumberlinkPlayer(props: PuzzlePackPlayerProps): JSX.Element {
  const device = useSpaceSessionStatus();
  const disabled = createMemo(
    () => props.disabled || props.readOnly === true || !!device?.readOnly
  );
  const definition = createMemo(() => props.definition);
  const state = createMemo(() => props.state);
  const input = createMemo(() => readNumberlinkInput(definition(), state()));
  return (
    <Show
      when={input()}
      fallback={<UnopenableNotice context={props.context} />}
    >
      {(value) => (
        <>
          <Drawing
            definition={value().definition}
            state={value().state}
            disabled={disabled()}
            onAction={props.onAction}
            pathPreview={props.pathPreview}
          />
          <Show when={!disabled()}>
            <PathSymbols definition={value().definition} />
          </Show>
        </>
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
