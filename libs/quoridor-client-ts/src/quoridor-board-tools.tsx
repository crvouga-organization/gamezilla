import { quoridorCellName } from '@libs/quoridor-shared-ts/quoridor';
import { t } from '@lingui/core/macro';
import {
  QuoridorInteraction,
  type Square,
  squareDescription,
} from '@pkgs/quoridor-board-client-ts/position';
import type { GameFrameAction } from '@pkgs/turn-game-shared-ts/game-frame';
import type {
  ActionTask,
  Continuation,
} from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Action, Activate } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Selection } from '@pkgs/ui-semantic-client-ts/semantic-selection';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { type QuoridorTool, quoridorBoundary } from './quoridor-board-cells';
import type {
  BoardViewProps,
  createBoardSelection,
} from './quoridor-selection';

function taskFor(action: GameFrameAction): ActionTask {
  if (action.intent === 'pass') return 'skip';
  if (action.intent === 'take-control') return 'play';
  return action.intent;
}

/** The same tools in every host, directly beside the working board. */
export function QuoridorBoardTools(props: {
  testId: string;
  actions: readonly GameFrameAction[];
  /** Held by whichever tool is pressed, so focus can return to the active tool. */
  continuation?: Continuation | undefined;
  lead?: JSX.Element | undefined;
}): JSX.Element {
  return (
    <QuoridorInteraction task="choices" testId={props.testId + '-tools'}>
      {props.lead}
      <For keyed={false} each={props.actions}>
        {(action) => (
          <Action
            scope={action().intent === 'pass' ? 'choice' : 'item'}
            purpose={action().intent === 'pass' ? 'primary' : 'alternative'}
            label={action().intent === 'move' ? t`Move` : action().label}
            name={action().label}
            task={taskFor(action())}
            disabled={!action().enabled}
            selected={action().selected}
            dataSet={{ testid: `${props.testId}-${action().id}` }}
            continuation={action().selected ? props.continuation : undefined}
            run={action().run}
          />
        )}
      </For>
    </QuoridorInteraction>
  );
}

export function quoridorTargetOptions(
  testId: string,
  tool: QuoridorTool,
  cells: readonly Square[]
) {
  return cells
    .filter((cell) => cell.enabled)
    .map((cell) => ({
      value: cell.id,
      label:
        tool === 'move'
          ? squareDescription(cell)
          : quoridorBoundary(`${cell.id}${tool}`),
      searchText: cell.id,
      dataSet: { testid: `${testId}-precise-${cell.id}` },
    }));
}

/** Full-size coordinate choices supplement the whole board's smaller touch cells. */
export function QuoridorTargetPicker(props: {
  testId: string;
  tool: QuoridorTool;
  cells: readonly Square[];
  selected: string | null;
  onActivate: (cell: string) => void;
  onClose: () => void;
}): JSX.Element {
  return (
    <QuoridorInteraction task="target">
      <Section purpose="field">
        <Selection
          purpose="coordinate"
          accessibleName={
            props.tool === 'move'
              ? t`Move to a coordinate`
              : props.tool === 'h'
                ? t`Wall starts above a square`
                : t`Wall starts to the right of a square`
          }
          placeholder={
            props.tool === 'move'
              ? t`Choose destination`
              : t`Choose wall anchor`
          }
          question={
            props.tool === 'move'
              ? t`Choose destination`
              : t`Choose wall anchor`
          }
          value={props.selected ?? ''}
          lookup={props.tool !== 'move'}
          inputDataSet={{ testid: `${props.testId}-precise-target` }}
          options={quoridorTargetOptions(props.testId, props.tool, props.cells)}
          change={props.onActivate}
        />
      </Section>
      <Activate
        intent="finish-coordinates"
        name={t`Done`}
        run={props.onClose}
      />
    </QuoridorInteraction>
  );
}

export type BoardControls = {
  board: BoardViewProps;
  selection: ReturnType<typeof createBoardSelection>;
  setPrecise: (precise: boolean) => void;
  continuation: Continuation;
};

export function playable(board: BoardViewProps): boolean {
  return (
    board.interactive &&
    board.state.game().winner === null &&
    !board.state.mustPass()
  );
}

/**
 * A turn is spent on the pawn or on a wall: the choice stays in sight under
 * the board, and gives way to the pending wall's decision.
 */
export function TurnChoice(props: {
  readonly game: BoardControls;
}): JSX.Element {
  const state = () => props.game.board.state;
  const walls = (): number => {
    const game = state().game();
    return game.remaining[game.turn] ?? 0;
  };
  const choose = (tool: 'move' | 'h'): void => {
    props.game.selection.cancel();
    state().setTool(tool);
    state().setRefusal('');
  };
  return (
    <QuoridorInteraction task="turn">
      <Show when={playable(props.game.board)}>
        <Show
          when={props.game.selection.selected() === null}
          fallback={<WallDecision game={props.game} precise={false} />}
        >
          <Action
            scope="item"
            purpose="alternative"
            label={t`Move pawn`}
            selected={state().tool() === 'move'}
            dataSet={{ testid: `${props.game.board.testId}-turn-move` }}
            run={() => choose('move')}
          />
          <Action
            scope="item"
            purpose="alternative"
            label={walls() > 0 ? t`Place wall` : t`No walls left`}
            disabled={walls() === 0}
            selected={state().tool() !== 'move'}
            dataSet={{ testid: `${props.game.board.testId}-turn-wall` }}
            run={() => {
              if (state().tool() === 'move') choose('h');
            }}
          />
        </Show>
      </Show>
    </QuoridorInteraction>
  );
}

type BoardEdge = 'top' | 'bottom';

function farEdge(game: BoardControls): BoardEdge {
  const position = game.board.state.game();
  const rank = (cell: string): number => Number(cell[1]);
  const pawns = position.pawns.map((pawn) =>
    rank(quoridorCellName(pawn, position.size))
  );
  const wall = game.selection.selected();
  if (wall !== null && rank(wall) <= 2) return 'top';
  if (wall !== null && rank(wall) >= position.size - 2) return 'bottom';
  const far: BoardEdge =
    (pawns[position.turn] ?? 1) > position.size / 2 ? 'bottom' : 'top';
  const near: BoardEdge = far === 'top' ? 'bottom' : 'top';
  const holdsPawn = (edge: BoardEdge): boolean =>
    pawns.includes(edge === 'top' ? position.size : 1);
  return holdsPawn(far) && !holdsPawn(near) ? near : far;
}

/** Why the last press changed nothing, said on the board where it was pressed. */
export function BoardRefusal(props: {
  readonly game: BoardControls;
}): JSX.Element {
  return (
    <Show when={props.game.selection.refusal()} keyed>
      {(reason) => (
        <QuoridorInteraction task="notice" edge={farEdge(props.game)}>
          <Narrative purpose="distance" meaning="failure" repeated>
            {reason}
          </Narrative>
        </QuoridorInteraction>
      )}
    </Show>
  );
}

/** Nothing is spent until the previewed wall is placed; it can be turned or dropped first. */
export function WallDecision(props: {
  readonly game: BoardControls;
  readonly precise: boolean;
}): JSX.Element {
  const testId = () => props.game.board.testId;
  const refocus = (): void => {
    if (props.precise) props.game.continuation.resume();
  };
  return (
    <QuoridorInteraction
      task="wall"
      input={props.precise ? 'coordinate' : 'board'}
    >
      <Show when={!props.precise}>
        <Action
          scope="item"
          purpose="support"
          label={t`Rotate`}
          name={t`Rotate wall`}
          dataSet={{ testid: `${testId()}-wall-rotate` }}
          run={props.game.selection.rotate}
        />
      </Show>
      <Action
        scope="item"
        purpose="support"
        label={t`Cancel`}
        dataSet={{ testid: `${testId()}-wall-cancel` }}
        run={() => {
          props.game.selection.cancel();
          refocus();
        }}
      />
      <Action
        scope="item"
        label={t`Place wall`}
        disabled={props.game.selection.selectedRefusal() !== null}
        dataSet={{ testid: `${testId()}-wall-commit` }}
        run={() => {
          props.game.selection.commit();
          refocus();
        }}
      />
    </QuoridorInteraction>
  );
}
