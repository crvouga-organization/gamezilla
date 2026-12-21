import {
  type Quoridor,
  quoridorCellName,
  quoridorMustPass,
} from '@libs/quoridor-shared-ts/quoridor';
import { collectReview } from '@libs/quoridor-shared-ts/quoridor-review';
import { t } from '@lingui/core/macro';
import {
  QuoridorInteraction,
  QuoridorPosition,
  QuoridorTurn,
} from '@pkgs/quoridor-board-client-ts/position';
import { useGameCuePort } from '@pkgs/turn-game-client-ts/game-cue-port';
import type {
  GameFrameAction,
  GameFrameBoardSession,
} from '@pkgs/turn-game-shared-ts/game-frame';
import {
  Action,
  Activate,
  Command,
  type Continuation,
  useContinuation,
} from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Supplement } from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Match, Show, Switch } from 'solid-js';
import type { QuoridorTool } from './quoridor-board-cells';
import {
  QuoridorBoardTools,
  QuoridorTargetPicker,
} from './quoridor-board-tools';
import {
  quoridorAnimateMoves,
  quoridorCoordinates,
  quoridorLegalMoves,
} from './quoridor-preferences';
import { TacticReview } from './quoridor-review';
import { createRoutes, RouteControls, WallReview } from './quoridor-routes';
import {
  type BoardViewProps,
  createBoardSelection,
  type QuoridorProps,
} from './quoridor-selection';
import {
  createOptimisticQuoridor,
  createQuoridorTransition,
} from './quoridor-transition';

const TOOLS: readonly QuoridorTool[] = ['move', 'h', 'v'];
function toolLabel(tool: QuoridorTool): string {
  if (tool === 'move') return t`Move pawn`;
  return tool === 'h' ? t`Horizontal wall` : t`Vertical wall`;
}

function moveGuidance(marked: boolean): string {
  return marked
    ? t`Move to a marked square.`
    : t`Move to a square your pawn can reach.`;
}

type SurfaceProps = BoardControls & {
  routes: ReturnType<typeof createRoutes>;
  precise: boolean;
};
function boardLabel(size: Quoridor['size']): string {
  if (size === 5) return t`Quoridor board, five columns and five rows`;
  if (size === 7) return t`Quoridor board, seven columns and seven rows`;
  return t`Quoridor board, nine columns and nine rows`;
}

function PlayingSurface(props: SurfaceProps): JSX.Element {
  const gameCues = useGameCuePort();
  const game = () => props.board.state.game();
  const tool = () => props.board.state.tool();
  const transition = createQuoridorTransition(
    game,
    () => props.board.training !== undefined
  );
  const coordinates = quoridorCoordinates.use();
  const animate = quoridorAnimateMoves.use();
  const legalMoves = quoridorLegalMoves.use();
  return (
    <QuoridorPosition
      revision={props.board.position}
      syncKey={props.board.syncKey}
      dimension={game().size}
      tool={tool()}
      direct={!props.precise}
      lastMove={transition().move}
      onWallPreview={props.selection.setDirectPreview}
      onWall={props.selection.chooseWall}
      onIllegalPawn={() => {
        gameCues.play('refused');
        props.board.state.setRefusal(moveGuidance(legalMoves()));
      }}
      pawn={quoridorCellName(game().pawns[game().turn] ?? 0, game().size)}
      interactive={playable(props.board)}
      onPreview={props.selection.setPreview}
      onDrop={props.selection.activate}
      label={boardLabel(game().size)}
      testId={props.board.testId}
      preferences={{ coordinates, replayMoves: animate }}
      squares={props.routes.cells()}
      canRotate={props.selection.selected() !== null}
      canUndo={props.selection.canUndo()}
      onRotate={props.selection.rotate}
      onUndo={props.selection.undo}
      onCancel={props.selection.cancel}
      overlay={
        <Show when={!props.precise && props.selection.selected() !== null}>
          <BoardWallConfirmation game={props} precise={false} />
        </Show>
      }
    />
  );
}

type BoardControls = {
  board: BoardViewProps;
  selection: ReturnType<typeof createBoardSelection>;
  setPrecise: (precise: boolean) => void;
  continuation: Continuation;
};

function PreciseControls(props: { readonly game: BoardControls }): JSX.Element {
  return (
    <>
      <QuoridorBoardTools
        testId={props.game.board.testId}
        actions={props.game.board.state.actions().map((action) => ({
          ...action,
          run: () => {
            if (action.id === 'mode-h' || action.id === 'mode-v')
              props.game.selection.orient(action.id === 'mode-h' ? 'h' : 'v');
            else action.run();
          },
        }))}
        continuation={props.game.continuation}
        lead={
          <Show when={props.game.selection.canUndo()}>
            <UndoWall game={props.game} />
          </Show>
        }
      />
      <QuoridorTargetPicker
        testId={props.game.board.testId}
        tool={props.game.board.state.tool()}
        cells={props.game.selection.cells()}
        selected={props.game.selection.selected()?.slice(0, 2) ?? null}
        onActivate={props.game.selection.activate}
        onClose={() => {
          props.game.selection.cancel();
          props.game.board.state.setTool('move');
          props.game.setPrecise(false);
          props.game.continuation.resume();
        }}
      />
    </>
  );
}

function CoordinatesButton(props: {
  readonly game: BoardControls;
}): JSX.Element {
  return (
    <Activate
      intent="choose-coordinates"
      name={t`Coordinates`}
      continuation={props.game.continuation}
      testId={`${props.game.board.testId}-coordinates`}
      disabled={!playable(props.game.board)}
      run={() => {
        props.game.selection.cancel();
        props.game.setPrecise(true);
        props.game.continuation.resume();
      }}
    />
  );
}

function UndoWall(props: { readonly game: BoardControls }) {
  return (
    <Command
      intent="undo-wall"
      label={t`Undo wall change`}
      dataSet={{ testid: `${props.game.board.testId}-wall-undo` }}
      run={props.game.selection.undo}
    />
  );
}

function playable(board: BoardViewProps): boolean {
  return (
    board.interactive &&
    board.state.game().winner === null &&
    !board.state.mustPass()
  );
}

function BoardReview(props: {
  board: QuoridorProps;
  game: Quoridor;
}): JSX.Element {
  const review = createMemo(() =>
    collectReview(props.game, props.board.playedMoves, {
      completedReplay: props.board.completedReplay,
    })
  );
  return (
    <>
      <TacticReview
        tactics={review().tactics}
        Board={PracticeBoard}
        testId={props.board.testId}
      />
      <WallReview changes={review().changes} testId={props.board.testId} />
    </>
  );
}

function reviewing(board: BoardViewProps): boolean {
  return (
    (board.completedReplay ?? board.state.game().winner !== null) &&
    !board.interactive &&
    !board.training
  );
}

function BoardFooter(props: BoardControls & { precise: boolean }): JSX.Element {
  return (
    <Switch
      fallback={
        <QuoridorInteraction task="access">
          <CoordinatesButton game={props} />
        </QuoridorInteraction>
      }
    >
      <Match when={reviewing(props.board)}>{null}</Match>
      <Match when={props.board.state.mustPass()}>
        <QuoridorBoardTools
          testId={props.board.testId}
          actions={props.board.state.actions()}
        />
      </Match>
      <Match when={props.precise && playable(props.board)}>
        <PreciseControls game={props} />
        <Show when={props.selection.selected() !== null}>
          <BoardWallConfirmation game={props} precise />
        </Show>
      </Match>
    </Switch>
  );
}

function BoardWallConfirmation(
  props: { readonly game: BoardControls } & { precise: boolean }
): JSX.Element {
  const selected = (): string => props.game.selection.selected() ?? '';
  const refocus = (): void => {
    if (props.precise) props.game.continuation.resume();
  };
  const edge = () =>
    Number(selected()[1]) > Math.floor(props.game.board.state.game().size / 2)
      ? 'bottom'
      : 'top';
  return (
    <WallConfirmation
      edge={edge()}
      testId={props.game.board.testId}
      enabled={props.game.selection.selectedRefusal() === null}
      precise={props.precise}
      cancel={() => {
        props.game.selection.cancel();
        refocus();
      }}
      commit={() => {
        props.game.selection.commit();
        refocus();
      }}
    />
  );
}

function BoardNotes(props: BoardControls & { precise: boolean }): JSX.Element {
  const legalMoves = quoridorLegalMoves.use();
  const refusal = (): string => props.selection.refusal();
  const guidance = () => {
    if (props.selection.previewAction()) return props.selection.message();
    if (!props.board.state.game().remaining[props.board.state.game().turn])
      return props.selection.message();
    return t`Press a gap to preview a wall.`;
  };
  return (
    <>
      <Supplement
        purpose="announcement"
        id={`${props.board.testId}-wall-status`}
        testId={`${props.board.testId}-wall-status`}
      >
        {props.selection.message() ||
          (props.precise || props.board.state.tool() !== 'move'
            ? toolGuidance(props.board.state.tool(), legalMoves())
            : legalMoves()
              ? t`Tap a marked square to move. Hold a gap to preview a wall. Tab to Coordinates for keyboard play.`
              : t`Tap a reachable square to move. Hold a gap to preview a wall. Tab to Coordinates for keyboard play.`)}
      </Supplement>
      <Show when={!props.precise && playable(props.board) && !refusal()}>
        <Show when={guidance()} keyed>
          {(note) => (
            <Narrative purpose="distance" meaning="inactive" repeated>
              {note}
            </Narrative>
          )}
        </Show>
      </Show>
      <Show when={refusal() !== ''}>
        <Narrative purpose="distance" meaning="failure" repeated>
          {refusal()}
        </Narrative>
      </Show>
    </>
  );
}

function PracticeBoard(
  props: Pick<
    BoardViewProps,
    'position' | 'interactive' | 'onAction' | 'testId'
  >
): JSX.Element {
  const state = createPlayingState(props);
  return (
    <QuoridorBoardView
      position={props.position}
      interactive={state.interactive()}
      onAction={state.commitAction}
      testId={props.testId}
      syncKey={0}
      state={state}
      hideControls={!props.interactive}
    />
  );
}

function QuoridorBoardView(
  props: BoardViewProps & { hideControls?: boolean; review?: JSX.Element }
): JSX.Element {
  const game = (): Quoridor => props.state.game();
  const selection = createBoardSelection(props);
  const routes = createRoutes(props, selection);
  const [precise, setPrecise] = createSignal(false);
  const continuation = useContinuation();
  return (
    <QuoridorTurn
      mode={game().mode}
      training={
        <RouteControls
          review={
            <Show when={!props.hideControls && reviewing(props)}>
              {props.review}
            </Show>
          }
          board={props}
          routes={routes}
          selected={selection.selected() !== null}
        />
      }
      board={
        <PlayingSurface
          routes={routes}
          board={props}
          selection={selection}
          setPrecise={setPrecise}
          continuation={continuation}
          precise={precise()}
        />
      }
      commands={
        <Show when={!props.hideControls}>
          <BoardFooter
            board={props}
            selection={selection}
            setPrecise={setPrecise}
            continuation={continuation}
            precise={precise()}
          />
        </Show>
      }
      guidance={
        <Show when={!props.hideControls}>
          <BoardNotes
            board={props}
            selection={selection}
            setPrecise={setPrecise}
            continuation={continuation}
            precise={precise()}
          />
        </Show>
      }
    />
  );
}

function createPlayingState(
  props: Pick<QuoridorProps, 'position' | 'interactive' | 'onAction'> & {
    readonly syncKey?: number | undefined;
  }
): BoardViewProps['state'] & {
  readonly commitAction: (action: string) => void;
  readonly interactive: () => boolean;
} {
  const { game, interactive, commitAction } = createOptimisticQuoridor(props);
  const [tool, setTool] = createSignal((): QuoridorTool => {
    game();
    return 'move';
  });
  const [refusal, setRefusal] = createSignal(() => {
    game();
    return '';
  });
  const mustPass = createMemo(() => quoridorMustPass(game()));
  const live = (): boolean => interactive() && game().winner === null;
  const toolActions = (): readonly GameFrameAction[] =>
    TOOLS.map((each) => ({
      id: `mode-${each}`,
      label: toolLabel(each),
      intent:
        each === 'move'
          ? 'move'
          : each === 'h'
            ? 'place-horizontal'
            : 'place-vertical',
      enabled:
        live() && (each === 'move' || (game().remaining[game().turn] ?? 0) > 0),
      selected: tool() === each,
      run: () => {
        setTool(each);
        setRefusal('');
      },
    }));
  const pass = (): GameFrameAction => ({
    id: 'action-pass',
    label: t`No legal move or wall — pass turn`,
    intent: 'pass',
    enabled: interactive(),
    run: () => commitAction('pass'),
  });
  return {
    game,
    tool,
    refusal,
    setRefusal,
    setTool,
    mustPass,
    actions: () => (mustPass() ? [pass()] : toolActions()),
    commitAction,
    interactive,
  };
}
export function createQuoridorBoard(
  props: QuoridorProps
): GameFrameBoardSession<JSX.Element> {
  const state = createPlayingState(props);
  return {
    Board: () => (
      <QuoridorBoardView
        position={props.position}
        interactive={state.interactive()}
        syncKey={props.syncKey}
        onAction={state.commitAction}
        testId={props.testId}
        training={props.training}
        review={<BoardReview board={props} game={state.game()} />}
        completedReplay={props.completedReplay}
        state={state}
      />
    ),
    actions: () => [],
  };
}

/** The board with its adjacent tools and precise coordinate picker. */
export function QuoridorBoard(props: QuoridorProps): JSX.Element {
  return createQuoridorBoard(props).Board();
}

function WallConfirmation(props: {
  testId: string;
  enabled: boolean;
  precise: boolean;
  edge: 'top' | 'bottom';
  cancel: () => void;
  commit: () => void;
}): JSX.Element {
  return (
    <QuoridorInteraction
      task="wall"
      input={props.precise ? 'coordinate' : 'board'}
      edge={props.edge}
    >
      <Action
        scope="item"
        purpose="support"
        label={t`Cancel`}
        dataSet={{ testid: `${props.testId}-wall-cancel` }}
        run={props.cancel}
      />
      <Action
        scope="item"
        label={t`Place wall`}
        disabled={!props.enabled}
        dataSet={{ testid: `${props.testId}-wall-commit` }}
        run={props.commit}
      />
    </QuoridorInteraction>
  );
}

function toolGuidance(tool: QuoridorTool, marked: boolean): string {
  if (tool === 'move') return moveGuidance(marked);
  return tool === 'h'
    ? t`Tap a square: preview a wall above it.`
    : t`Tap a square: preview a wall to its right.`;
}
