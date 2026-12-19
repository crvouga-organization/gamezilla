import {
  type Quoridor,
  quoridorCellName,
  quoridorDistance,
} from '@libs/quoridor-shared-ts/quoridor';
import {
  type RouteTrial,
  routePreview,
  routeSquares,
  trialRounds,
} from '@libs/quoridor-shared-ts/quoridor-training';
import { t } from '@lingui/core/macro';
import { present } from '@pkgs/assert-root-shared-ts/present';
import {
  participantMark,
  quoridorPlayerName,
  type Square,
} from '@pkgs/quoridor-board-client-ts/position';
import { Action, Command } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { createMemo, createSignal, For, Show } from 'solid-js';
import { quoridorBoundary } from './quoridor-board-cells';
import type {
  BoardViewProps,
  createBoardSelection,
  TrialExample,
} from './quoridor-selection';

function routeSteps(game: Quoridor, player: number) {
  const steps = new Map<string, number>();
  for (const cell of routeSquares(game, player))
    steps.set(quoridorCellName(cell), quoridorDistance(game, player, cell));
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
  const canUndo = () =>
    props.board.interactive &&
    !props.selected &&
    props.board.training &&
    trialRounds(game(), props.board.training.start) > 0;

  return (
    <>
      <Show when={props.board.training?.hint}>
        {(hint) => <Narrative purpose="instruction">{hint()}</Narrative>}
      </Show>
      <Show when={props.board.training?.example}>
        {(example) => <ExampleControls example={example()} />}
      </Show>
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
          <Command
            intent="undo-round"
            label={t`Undo round`}
            dataSet={{ testid: 'undo-round' }}
            run={() => props.board.onAction('undo')}
          />
        </Show>
      </Section>
      <Show when={props.routes.player() !== null}>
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

function explain(before: Quoridor, after: Quoridor, trial: RouteTrial) {
  const name = quoridorPlayerName(before, before.turn);
  const move = present(after.actions.at(-1), 'example action');
  if (move === 'pass') return t`${name} passes.`;
  if (move.length === 3) {
    const wall = quoridorBoundary(move);
    if (trial !== 'detour') return t`${name} · ${wall}`;
    const north = before.mode === 'hill' ? 2 : 1;
    const from = quoridorDistance(before, north);
    const to = quoridorDistance(after, north);
    return t`${wall}. North’s route grows from ${from} to ${to} steps.`;
  }
  return after.winner === 0
    ? t`${name} wins on ${move}.`
    : t`${name} moves to ${move}.`;
}

function ExampleControls(props: { example: TrialExample }) {
  const describe = () => {
    const index = props.example.step() ?? 0;
    const length = props.example.line().length - 1;
    if (!index) return t`Example from the start. Your attempt stays unchanged.`;
    const before = present(
      props.example.line()[index - 1],
      'previous example frame'
    );
    const move = explain(
      before,
      present(props.example.frame(), 'example frame'),
      props.example.trial
    );
    return t`Example ${index} of ${length} · ${move}`;
  };
  return (
    <Show when={props.example.available()}>
      <Show
        when={props.example.step() !== null}
        fallback={
          <Action
            scope="item"
            purpose="support"
            label={t`Show example`}
            dataSet={{ testid: 'trial-example' }}
            run={() => props.example.seek(0)}
          />
        }
      >
        <Narrative
          purpose="instruction"
          update="event"
          testId="trial-example-step"
        >
          {describe()}
        </Narrative>
        <ExampleActions
          step={props.example.step() ?? 0}
          seek={props.example.seek}
          last={props.example.line().length - 1}
        />
      </Show>
    </Show>
  );
}

function ExampleActions(props: {
  step: number;
  seek: (step: number | null) => void;
  last: number;
}) {
  return (
    <Section purpose="pair">
      <Action
        scope="item"
        purpose="support"
        label={t`Previous`}
        disabled={props.step === 0}
        dataSet={{ testid: 'trial-previous' }}
        run={() => props.seek(Math.max(0, props.step - 1))}
      />
      <Action
        scope="item"
        purpose="support"
        label={t`Next`}
        disabled={props.step === props.last}
        dataSet={{ testid: 'trial-next' }}
        run={() => props.seek(Math.min(props.last, props.step + 1))}
      />
      <Action
        scope="item"
        purpose="alternative"
        label={t`Back to trial`}
        dataSet={{ testid: 'trial-return' }}
        run={() => props.seek(null)}
      />
    </Section>
  );
}
