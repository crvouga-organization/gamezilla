import {
  type Quoridor,
  quoridorCellName,
  quoridorDistance,
} from '@libs/quoridor-shared-ts/quoridor';
import {
  routeMargins,
  routePreview,
  routeSquares,
  trialRounds,
} from '@libs/quoridor-shared-ts/quoridor-training';
import { t } from '@lingui/core/macro';
import {
  participantMark,
  quoridorPlayerName,
  RouteChart,
  type Square,
} from '@pkgs/quoridor-board-client-ts/position';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { createMemo, createSignal, For, Show } from 'solid-js';
import type {
  BoardViewProps,
  createBoardSelection,
} from './quoridor-selection';

function routeSteps(game: Quoridor, player: number) {
  const steps = new Map<string, number>();
  for (const cell of routeSquares(game, player))
    steps.set(
      quoridorCellName(cell, game.size),
      quoridorDistance(game, player, cell)
    );
  return steps;
}

export function createRoutes(
  board: BoardViewProps,
  selection: ReturnType<typeof createBoardSelection>
) {
  const [player, setPlayer] = createSignal<number | null>(null);
  const game = board.state.game;
  const preview = createMemo(() =>
    player() === null ? game() : routePreview(game(), selection.previewAction())
  );
  const mark = createRouteMarker();
  const cells = createMemo(() => {
    const seat = player();
    if (seat === null) return selection.cells();
    const steps = routeSteps(preview(), seat);
    const name = quoridorPlayerName(game(), seat);
    return selection.cells().map((cell) => {
      const count = steps.get(cell.id);
      if (count === undefined) return cell;
      return mark(cell, count, name);
    });
  });
  const distance = (seat: number) => {
    const from = quoridorDistance(game(), seat);
    const to = quoridorDistance(preview(), seat);
    return from === to ? String(from) : `${from}→${to}`;
  };
  return { player, setPlayer, cells, distance };
}

export function RouteControls(props: {
  board: BoardViewProps;
  routes: ReturnType<typeof createRoutes>;
  selected: boolean;
}) {
  const game = () => props.board.state.game();
  const history = createMemo(() =>
    props.routes.player() === null ? [] : routeMargins(game())
  );
  const lead = () => history().at(-1) ?? 0;
  const canUndo = () =>
    props.board.interactive &&
    !props.selected &&
    props.board.training &&
    trialRounds(game(), props.board.training.start) > 0;

  return (
    <>
      <Section purpose="pair">
        <Show
          when={props.routes.player() !== null}
          fallback={
            <Action
              scope="item"
              purpose="alternative"
              label={t`Compare routes`}
              dataSet={{ testid: 'compare-routes' }}
              run={() => props.routes.setPlayer(0)}
            />
          }
        >
          <For each={game().pawns.map((_, i) => i)}>
            {(seat) => (
              <RouteButton routes={props.routes} game={game()} seat={seat} />
            )}
          </For>
        </Show>
        <Show when={canUndo()}>
          <Action
            scope="item"
            purpose="support"
            label={t`Undo round`}
            dataSet={{ testid: 'undo-round' }}
            run={() => props.board.onAction('undo')}
          />
        </Show>
      </Section>
      <Show when={props.routes.player() !== null}>
        <Show when={history().length > 1}>
          <Narrative purpose="distance">{t`South’s lead over the nearest rival (steps): ${lead()}`}</Narrative>
          <RouteChart leads={history()} />
        </Show>
        <Narrative purpose="distance">{t`Steps left, ignoring pawns. Tap the selected route to hide.`}</Narrative>
      </Show>
    </>
  );
}

function RouteButton(props: {
  routes: ReturnType<typeof createRoutes>;
  game: Quoridor;
  seat: number;
}) {
  return (
    <Action
      scope="item"
      purpose={props.routes.player() === props.seat ? 'alternative' : 'support'}
      label={`${participantMark(props.seat)} ${props.routes.distance(props.seat)}`}
      name={t`${quoridorPlayerName(props.game, props.seat)} distance ${props.routes.distance(props.seat)}`}
      selected={props.routes.player() === props.seat}
      dataSet={{ testid: `route-${props.seat}` }}
      run={() =>
        props.routes.setPlayer(
          props.routes.player() === props.seat ? null : props.seat
        )
      }
    />
  );
}

function createRouteMarker() {
  const markers = new WeakMap<
    Square,
    { count: number; name: string; marked: Square }
  >();
  return (cell: Square, count: number, name: string) => {
    const saved = markers.get(cell);
    if (saved?.count === count && saved.name === name) return saved.marked;
    const marked = { ...cell, route: { name, distance: count } };
    markers.set(cell, { count, name, marked });
    return marked;
  };
}
