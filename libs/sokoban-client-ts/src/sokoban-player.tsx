import {
  type PuzzlePlayerProps,
  type PuzzlePreviewProps,
  usePuzzleLibraryNavigation,
} from '@libs/game-puzzle-client-ts/puzzle-content-client';
import { createDeadlockAnalyzer } from '@libs/sokoban-mechanics-shared-ts/sokoban-deadlock';
import { decodeSokobanBoard } from '@libs/sokoban-shared-ts/sokoban-definition';
import {
  decodeSokobanPosition,
  sokobanComplete,
} from '@libs/sokoban-shared-ts/sokoban-position';
import type {
  SokobanBoard,
  SokobanPosition,
} from '@libs/sokoban-shared-ts/sokoban-types';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  WarehousePreview,
  WarehouseRun,
} from '@pkgs/sokoban-board-client-ts/warehouse';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { useSpaceSessionStatus } from '@pkgs/ui-semantic-client-ts/semantic-session';
import { Alert } from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import { createMemo, Match, Show, Switch } from 'solid-js';
import { createSokobanSteering } from './create-sokoban-steering';
import {
  SokobanDeadlockAlert,
  type SokobanFeedback,
  SokobanLive,
  SokobanRefusal,
} from './sokoban-feedback';
import { holdToRepeat, largeBoardView, tapToStep } from './sokoban-preferences';
import { useSokobanWords } from './use-sokoban-words';

type SteeringState = ReturnType<typeof createSokobanSteering>;

function steeringFeedback(
  steering: SteeringState,
  disabled: boolean
): SokobanFeedback {
  const refused = steering.refusal();
  if (disabled && steering.queueOverflow()) return { kind: 'overflow' };
  if (refused) return { kind: 'refusal', ...refused };
  return null;
}

function useDeadlock(props: {
  tour: boolean;
  board: SokobanBoard;
  position: SokobanPosition;
}) {
  const board = createMemo(() => props.board);
  const analyze = createMemo(() => createDeadlockAnalyzer(board()));
  const report = createMemo(() =>
    props.tour
      ? { deadlocked: false, crates: [], kind: null }
      : analyze()(props.position)
  );
  const crates = createMemo(
    () => new Set(report().crates.map((crate) => crate.crateIndex))
  );
  return { report, crates };
}

function Steering(props: {
  tour: boolean;
  board: SokobanBoard;
  position: SokobanPosition;
  disabled: boolean;
  onAction: (action: string) => void;
  onUndo?: (() => void) | undefined;
}): JSX.Element {
  const device = useSpaceSessionStatus();
  const active = createMemo(() => !props.tour && !device?.readOnly);
  const steering = createSokobanSteering({
    readOnly: () => !!device?.readOnly,
    board: () => props.board,
    position: () => props.position,
    disabled: () => props.disabled,
    onAction: (action) => props.onAction(action),
  });
  const deadlock = useDeadlock(props);
  const hold = holdToRepeat.use();
  const steerKey = (
    direction: Parameters<typeof steering.steer>[0],
    repeated = false
  ) => {
    if (!repeated || hold()) steering.steer(direction, repeated);
  };
  const words = useSokobanWords();
  const stepOnTap = tapToStep.use();
  const boardView = largeBoardView.use();
  return (
    <>
      <SokobanLive
        position={props.position}
        complete={sokobanComplete(props.board, props.position)}
      />
      <WarehouseRun
        words={words}
        board={props.board}
        pieces={props.position}
        deadlockedCrates={deadlock.crates()}
        onDirection={steerKey}
        preference={boardView()}
        active={active()}
        feedback={
          <SokobanRefusal
            feedback={steeringFeedback(steering, props.disabled)}
          />
        }
        tapEnabled={stepOnTap() && !device?.readOnly}
        onDrag={steering.drag}
        onTile={(index) => stepOnTap() && steering.tap(index)}
      />
      <SokobanDeadlockAlert
        report={deadlock.report()}
        disabled={props.disabled || !!device?.readOnly}
        onUndo={props.onUndo}
      />
    </>
  );
}

/** Push every crate onto a goal, with swipes, taps or the keyboard. */
export function SokobanPlayer(props: PuzzlePlayerProps): JSX.Element {
  const openLibrary = usePuzzleLibraryNavigation();
  return (
    <SokobanPlayerView
      definition={props.definition}
      state={props.state}
      disabled={props.disabled}
      onAction={props.onAction}
      onUndo={props.onUndo}
      pathPreview={props.pathPreview}
      context={props.context}
      onReturnToLibrary={openLibrary}
    />
  );
}

function UnopenableNotice(props: {
  readonly context: PuzzlePlayerProps['context'];
  readonly onReturnToLibrary: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Alert severity="error" dataSet={{ testid: 'sokoban-unreadable' }}>
      <Switch
        fallback={
          <Trans>This puzzle cannot be opened. Choose another puzzle.</Trans>
        }
      >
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
      <Show when={props.context?.shellOffersWayOn !== true}>
        <Action
          label={t`More puzzles`}
          task="coordinates"
          run={props.onReturnToLibrary}
        />
      </Show>
    </Alert>
  );
}

/** Board presentation; navigation is supplied by the production player container. */
export function SokobanPlayerView(
  props: PuzzlePlayerProps & {
    readonly tour?: boolean;
    readonly onReturnToLibrary: () => void;
  }
): JSX.Element {
  const definition = createMemo(() => props.definition);
  const state = createMemo(() => props.state);
  const board = createMemo(() => decodeSokobanBoard(definition()));
  const input = createMemo(() => {
    const decoded = board();
    if (!decoded.valid) return null;
    const position = decodeSokobanPosition(decoded.value, state());
    return position.valid
      ? { board: decoded.value, position: position.value }
      : null;
  });
  return (
    <Show
      when={input()}
      fallback={
        <UnopenableNotice
          context={props.context}
          onReturnToLibrary={props.onReturnToLibrary}
        />
      }
    >
      {(value) => (
        <Steering
          tour={props.tour === true}
          board={value().board}
          position={value().position}
          disabled={props.disabled}
          onAction={props.onAction}
          onUndo={props.onUndo}
        />
      )}
    </Show>
  );
}

/** The board as built, pieces where they start; draft boards may be incomplete. */
export function SokobanPreview(props: PuzzlePreviewProps): JSX.Element {
  const { t } = useLingui();
  const words = useSokobanWords();
  const board = createMemo(() => {
    const decoded = decodeSokobanBoard(props.definition);
    return decoded.valid ? decoded.value : null;
  });
  return (
    <Show
      when={board()}
      fallback={
        <Alert
          severity="error"
          dataSet={{ testid: 'sokoban-preview-unreadable' }}
        >
          {t`This puzzle cannot be shown.`}
        </Alert>
      }
    >
      {(value) => <WarehousePreview board={value()} words={words} />}
    </Show>
  );
}
