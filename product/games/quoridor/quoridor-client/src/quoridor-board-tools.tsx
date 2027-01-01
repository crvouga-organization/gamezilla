import { t } from '@lingui/core/macro';
import type { GameFrameAction } from '@platform/turn-game-shared/game-frame';
import type {
  ActionTask,
  Continuation,
} from '@platform/ui-semantic-client/semantic-action';
import {
  Action,
  Activate,
  useContinuation,
} from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Selection } from '@platform/ui-semantic-client/semantic-selection';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import {
  participantMark,
  QuoridorInteraction,
  quoridorPlayerName,
  type Square,
  squareDescription,
} from '@product/quoridor-board-client/position';
import type { Quoridor } from '@product/quoridor-shared/quoridor-geometry';
import { QUORIDOR_SIDES } from '@product/quoridor-shared/quoridor-rules';
import { trialRounds } from '@product/quoridor-shared/quoridor-training';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show } from 'solid-js';
import { type QuoridorTool, quoridorBoundary } from './quoridor-board-cells';
import type {
  BoardViewProps,
  createBoardSelection,
} from './quoridor-selection';

type RoutePickerProps = {
  readonly game: Quoridor;
  readonly entry?: Continuation | undefined;
  readonly routes: {
    readonly player: () => number | null;
    readonly compare: () => void;
    readonly distance: (seat: number) => { value: string; name: string };
    readonly previewing: () => boolean;
    readonly setPlayer: (seat: number | null) => void;
  };
  readonly children: JSX.Element;
};

type RouteList = Pick<RoutePickerProps, 'game' | 'routes'>;

export function createRoundUndo(props: {
  board: BoardViewProps;
  selected: boolean;
}) {
  const canUndo = () =>
    props.board.interactive &&
    !props.selected &&
    props.board.training &&
    trialRounds(props.board.state.game(), props.board.training.start) > 0;
  const UndoRound = () => (
    <Show when={canUndo()}>
      <Action
        scope="item"
        purpose="support"
        label={t`Undo round`}
        dataSet={{ testid: 'undo-round' }}
        run={() => props.board.onAction('undo')}
      />
    </Show>
  );
  return { canUndo, UndoRound };
}

function RouteSeats(props: RouteList & { lessonFocus?: Continuation }) {
  return (
    <For each={props.game.pawns.map((_, seat) => seat)}>
      {(seat) => {
        const selected = () => props.routes.player() === seat;
        const player = () => quoridorPlayerName(props.game, seat);
        const distance = createMemo(() => props.routes.distance(seat));
        return (
          <Action
            scope={props.lessonFocus ? 'item' : 'choice'}
            purpose={selected() ? 'alternative' : 'support'}
            label={
              props.lessonFocus
                ? `${participantMark(seat)} ${distance().value}`
                : t`${player()} · ${distance().value}`
            }
            name={distance().name}
            selected={selected()}
            continuation={selected() ? props.lessonFocus : undefined}
            dataSet={{ testid: `route-${seat}` }}
            run={() => props.routes.setPlayer(selected() ? null : seat)}
          />
        );
      }}
    </For>
  );
}

export function LessonRoutes(
  props: RouteList & { open: boolean; inspect: () => void }
) {
  const current = useContinuation();
  return (
    <Show
      when={props.routes.player() !== null}
      fallback={
        <Action
          scope="item"
          purpose="alternative"
          label={t`Routes`}
          name={t`Compare routes`}
          dataSet={{ testid: 'compare-routes' }}
          run={props.routes.compare}
        />
      }
    >
      <RouteSeats
        game={props.game}
        routes={props.routes}
        lessonFocus={current}
      />
      <QuoridorInteraction
        task="route-details"
        open={props.open}
        resumeRoute={current.resume}
      >
        <Action
          scope="choice"
          purpose="support"
          opens="dialog"
          label={t`Details`}
          name={t`Route details`}
          dataSet={{ testid: 'route-details' }}
          run={props.inspect}
        />
      </QuoridorInteraction>
    </Show>
  );
}

function routeExplanation(previewing: boolean) {
  return previewing
    ? t`Steps before and after this wall, ignoring pawns.`
    : t`Steps left to the goal, ignoring pawns.`;
}

export function LessonHistory(props: {
  routes: RoutePickerProps['routes'];
  visible: boolean;
  close: () => void;
  children: JSX.Element;
}) {
  const selection = () => props.routes.distance(props.routes.player() ?? 0);
  return (
    <>
      <Show when={!props.visible}>{props.children}</Show>
      <Narrative purpose="distance">{t`Steps left, ignoring pawns. Tap the selected route to hide.`}</Narrative>
      <Surface
        purpose="commands"
        visible={props.visible}
        title={t`Route details`}
        onClose={props.close}
        closeDataSet={{ testid: 'close-route-details' }}
      >
        <Section purpose="description">
          <Narrative purpose="distance">{selection().name}</Narrative>
          <Narrative purpose="distance">
            {routeExplanation(props.routes.previewing())}
          </Narrative>
          <Show when={props.visible}>{props.children}</Show>
          <Action purpose="primary" label={t`Done`} run={props.close} />
        </Section>
      </Surface>
    </>
  );
}

function routeSummary(routes: RoutePickerProps['routes']) {
  const seat = routes.player();
  if (seat === null) return { label: t`Routes`, name: t`Compare routes` };
  const { value, name } = routes.distance(seat);
  return {
    label: `${participantMark(seat)} ${value}`,
    name: t`Compare routes. ${name}`,
  };
}

export function RoutePicker(props: RoutePickerProps) {
  const [open, setOpen] = createSignal(false);
  const player = () => props.routes.player();
  const summary = createMemo(() => routeSummary(props.routes));
  return (
    <>
      <Action
        scope="choice"
        purpose="alternative"
        opens="dialog"
        label={summary().label}
        name={summary().name}
        continuation={open() ? undefined : props.entry}
        selected={player() !== null}
        dataSet={{ testid: 'compare-routes' }}
        run={() => {
          if (player() === null) props.routes.compare();
          setOpen(true);
        }}
      />
      <Surface
        purpose="commands"
        visible={open() && player() !== null}
        title={t`Compare routes`}
        onClose={() => setOpen(false)}
        closeDataSet={{ testid: 'close-routes' }}
      >
        <Section purpose="description">
          <Narrative purpose="distance">
            {routeExplanation(props.routes.previewing())}
          </Narrative>
          <RouteSeats game={props.game} routes={props.routes} />
          {props.children}
          <Section purpose="decisions" scope="task">
            <Action
              purpose="support"
              label={t`Hide`}
              name={t`Hide route`}
              dataSet={{ testid: 'hide-route' }}
              run={() => props.routes.setPlayer(null)}
            />
            <Action
              purpose="primary"
              label={t`Show route`}
              name={t`Show route on board`}
              dataSet={{ testid: 'show-route' }}
              run={() => setOpen(false)}
            />
          </Section>
        </Section>
      </Surface>
    </>
  );
}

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
      triggerLabel: cell.id,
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
          label={props.tool === 'move' ? t`Move` : t`Wall`}
          placeholder={t`Pick`}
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

function wallsToPlace(board: BoardViewProps): number {
  const game = board.state.game();
  const player =
    board.viewer && !playable(board)
      ? QUORIDOR_SIDES.indexOf(board.viewer)
      : game.turn;
  return game.remaining[player] ?? 0;
}

function CoordinatesButton(props: {
  readonly game: BoardControls;
}): JSX.Element {
  return (
    <QuoridorInteraction task="access">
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
    </QuoridorInteraction>
  );
}

/**
 * A turn is spent on the pawn or on a wall: the choice stays in sight under
 * the board, also while a seated player waits for the turn, and gives way to
 * the pending wall's decision.
 */
export function TurnChoice(props: {
  readonly game: BoardControls;
}): JSX.Element {
  const state = () => props.game.board.state;
  const ready = () => playable(props.game.board);
  const walls = () => wallsToPlace(props.game.board);
  const choose = (tool: 'move' | 'h'): void => {
    props.game.selection.cancel();
    state().setTool(tool);
    state().setRefusal('');
  };
  return (
    <QuoridorInteraction task="turn">
      <Show when={ready() || props.game.board.viewer}>
        <Show
          when={!ready() || props.game.selection.selected() === null}
          fallback={<WallDecision game={props.game} precise={false} />}
        >
          <Action
            scope="item"
            purpose="alternative"
            label={t`Move pawn`}
            disabled={!ready()}
            selected={state().tool() === 'move'}
            dataSet={{ testid: `${props.game.board.testId}-turn-move` }}
            run={() => choose('move')}
          />
          <Action
            scope="item"
            purpose="alternative"
            label={walls() > 0 ? t`Place wall` : t`No walls left`}
            disabled={!ready() || walls() === 0}
            selected={state().tool() !== 'move'}
            dataSet={{ testid: `${props.game.board.testId}-turn-wall` }}
            run={() => {
              if (state().tool() === 'move') choose('h');
            }}
          />
          <CoordinatesButton game={props.game} />
        </Show>
      </Show>
    </QuoridorInteraction>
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
          continuation={props.game.continuation}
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
        purpose="primary"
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
