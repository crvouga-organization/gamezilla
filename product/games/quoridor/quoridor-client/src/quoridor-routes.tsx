import { plural, t } from '@lingui/core/macro';
import { present } from '@platform/assert-shared/present';
import { createSteadySignal } from '@platform/clock-client/steady';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Supplement } from '@platform/ui-semantic-client/semantic-status';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import {
  participantMark,
  QuoridorPosition,
  quoridorPlayerName,
  RouteChart,
  type Square,
} from '@product/quoridor-board-client/position';
import { encodeQuoridor } from '@product/quoridor-shared/quoridor';
import { quoridorCenter } from '@product/quoridor-shared/quoridor-config';
import {
  type Quoridor,
  quoridorCellName,
  quoridorDistance,
} from '@product/quoridor-shared/quoridor-geometry';
import { QUORIDOR_SIDES } from '@product/quoridor-shared/quoridor-rules';
import {
  type RouteTrial,
  routeMargins,
  routePreview,
  routeSquares,
  trialRounds,
} from '@product/quoridor-shared/quoridor-training';
import type { WallChange } from '@product/quoridor-shared/quoridor-wall-review';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show } from 'solid-js';
import { quoridorBoardCells, quoridorBoundary } from './quoridor-board-cells';
import { RoutePicker } from './quoridor-board-tools';
import type {
  BoardViewProps,
  createBoardSelection,
  TrialExample,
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

function routeDistance(game: Quoridor, preview: Quoridor, seat: number) {
  const player = quoridorPlayerName(game, seat);
  const from = quoridorDistance(game, seat);
  if (preview === game)
    return { value: String(from), name: t`${player} distance ${from}` };
  const to = quoridorDistance(preview, seat);
  return {
    value: routeChange(from, to),
    name:
      to === from
        ? t`${player} distance stays at ${from} with this wall`
        : t`${player} distance ${from} now, ${to} with this wall`,
  };
}

export function createRoutes(
  board: BoardViewProps,
  selection: ReturnType<typeof createBoardSelection>
) {
  const [player, setPlayer] = createSignal<number | null>(null);
  const game = board.state.game;
  const compare = () => {
    const seat = board.viewer ? QUORIDOR_SIDES.indexOf(board.viewer) : 0;
    setPlayer(game().pawns[seat] === undefined ? 0 : seat);
  };
  const preview = createMemo(() =>
    player() === null ? game() : routePreview(game(), selection.previewAction())
  );
  const mark = createRouteMarker();
  const cells = createMemo(() => {
    const seat = player();
    if (seat === null) return selection.cells();
    return mark(preview(), seat, selection.cells());
  });
  const distance = (seat: number) => routeDistance(game(), preview(), seat);
  const previewing = () => preview() !== game();
  return { player, setPlayer, compare, cells, distance, previewing };
}

function RouteToggle(props: {
  routes: ReturnType<typeof createRoutes>;
  game: Quoridor;
}) {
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
      <For each={props.game.pawns.map((_, i) => i)}>
        {(seat) => <RouteButton routes={props.routes} seat={seat} />}
      </For>
    </Show>
  );
}

export function RouteControls(props: {
  review?: JSX.Element;
  reviewKey?: string | undefined;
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
  const controlsKey = () =>
    `${props.reviewKey ?? 'none'}:${Boolean(canUndo())}:${props.board.finalPosition !== undefined}`;

  return (
    <>
      <Show when={props.board.training?.hint}>
        {(hint) => <Narrative purpose="instruction">{hint()}</Narrative>}
      </Show>
      <Show when={props.board.training?.example}>
        {(example) => <ExampleControls example={example()} />}
      </Show>
      <Section purpose="centeredBoardControls">
        <Show when={controlsKey()} keyed>
          {(_key) => (
            <Show
              when={props.board.training}
              fallback={
                <RoutePicker game={game()} routes={props.routes}>
                  <RouteHistory game={game()} routes={props.routes} />
                </RoutePicker>
              }
            >
              <RouteToggle routes={props.routes} game={game()} />
            </Show>
          )}
        </Show>
        {props.review}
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
      <Show when={props.board.training && props.routes.player() !== null}>
        <RouteHistory game={game()} routes={props.routes} />
        <Narrative purpose="distance">{t`Steps left, ignoring pawns. Tap the selected route to hide.`}</Narrative>
      </Show>
    </>
  );
}

function raceStanding(name: string, lead: number): string {
  if (lead === 0) return t`${name} is tied for the shortest route.`;
  const steps = plural(Math.abs(lead), { one: '# step', other: '# steps' });
  return lead > 0
    ? t`${name} leads by ${steps}.`
    : t`${name} trails by ${steps}.`;
}

function RouteHistory(props: {
  game: Quoridor;
  routes: ReturnType<typeof createRoutes>;
}) {
  const seat = () => props.routes.player() ?? 0;
  const history = createMemo(() => routeMargins(props.game, seat()));
  const name = () => quoridorPlayerName(props.game, seat());
  const standing = () => raceStanding(name(), history().at(-1) ?? 0);
  return (
    <Show when={history().length > 1}>
      <Narrative purpose="distance" update="event">
        {props.routes.previewing()
          ? t`Before this wall, ${standing()}`
          : standing()}
      </Narrative>
      <RouteChart name={name()} leads={history()} />
    </Show>
  );
}

function RouteButton(props: {
  routes: ReturnType<typeof createRoutes>;
  seat: number;
}) {
  const distance = createMemo(() => props.routes.distance(props.seat));
  const selected = () => props.routes.player() === props.seat;
  return (
    <Action
      scope="item"
      purpose={selected() ? 'alternative' : 'support'}
      label={`${participantMark(props.seat)} ${distance().value}`}
      name={distance().name}
      selected={selected()}
      dataSet={{ testid: `route-${props.seat}` }}
      run={() => props.routes.setPlayer(selected() ? null : props.seat)}
    />
  );
}

function createRouteMarker() {
  const markers = new WeakMap<
    Square,
    { count: number; name: string; marked: Square }
  >();
  return (game: Quoridor, seat: number, cells: readonly Square[]) => {
    const steps = routeSteps(game, seat);
    const name = quoridorPlayerName(game, seat);
    return cells.map((cell) => {
      const count = steps.get(cell.id);
      if (count === undefined) return cell;
      const saved = markers.get(cell);
      if (saved?.count === count && saved.name === name) return saved.marked;
      const marked = { ...cell, route: { name, distance: count } };
      markers.set(cell, { count, name, marked });
      return marked;
    });
  };
}

function explain(before: Quoridor, after: Quoridor, trial: RouteTrial) {
  const name = quoridorPlayerName(before, before.turn);
  const move = present(after.actions.at(-1), 'example action');
  if (move === 'pass') return t`${name} passes.`;
  if (move.length === 3) {
    const wall = quoridorBoundary(move);
    if (trial !== 'detour' && trial !== 'trap') return t`${name} · ${wall}`;
    const north = before.mode === 'classic' ? 1 : 2;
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
    <Section purpose="centeredBoardControls">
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

const ignoreInput = () => undefined;

function RouteBoard(props: { game: Quoridor; seat: number; testId: string }) {
  const name = () => quoridorPlayerName(props.game, props.seat);
  const mark = createRouteMarker();
  const cells = createMemo(() => {
    const board = quoridorBoardCells(props.game, 'move', false, {
      legalMoves: false,
      goalPlayer: props.seat,
    });
    return mark(props.game, props.seat, board);
  });
  return (
    <QuoridorPosition
      revision={encodeQuoridor(props.game)}
      syncKey={0}
      dimension={props.game.size}
      tool="move"
      direct={false}
      interactive={false}
      lastMove={null}
      pawn={quoridorCellName(
        present(props.game.pawns[props.seat], 'pawn'),
        props.game.size
      )}
      label={t`Shortest routes for ${name()}`}
      testId={props.testId}
      preferences={{ coordinates: () => true, replayMoves: () => false }}
      squares={cells()}
      canRotate={false}
      canUndo={false}
      onRotate={ignoreInput}
      onUndo={ignoreInput}
      onCancel={ignoreInput}
      onWallPreview={ignoreInput}
      onWall={ignoreInput}
      onIllegalPawn={ignoreInput}
      onPreview={ignoreInput}
      onDrop={ignoreInput}
    />
  );
}

function routeChange(from: number, to: number): string {
  return from === to ? String(from) : `${from}→${to}`;
}

function RouteComparison(props: { wall: WallChange; testId: string }) {
  const [seat, select] = createSteadySignal(() =>
    props.wall.routes.findIndex(({ from, to }) => to > from)
  );
  const [before, setBefore] = createSignal(false);
  const game = () => (before() ? props.wall.before : props.wall.after);
  const name = () => quoridorPlayerName(game(), seat());
  const goal = () =>
    game().mode === 'hill'
      ? t`Fewest steps to the hill at ${quoridorCellName(quoridorCenter(game().size), game().size)}, ignoring other pawns.`
      : game().mode === 'four'
        ? t`Fewest steps to the opposite edge, ignoring other pawns.`
        : t`Fewest steps to the opposite row, ignoring other pawns.`;
  return (
    <>
      <Narrative purpose="metadata">{goal()}</Narrative>
      <Section purpose="pair">
        <For each={props.wall.routes}>
          {({ seat: player, from, to }) => (
            <Action
              scope="item"
              purpose={seat() === player ? 'alternative' : 'support'}
              selected={seat() === player}
              label={`${participantMark(player)} ${routeChange(from, to)}`}
              name={t`${quoridorPlayerName(game(), player)} distance ${routeChange(from, to)}`}
              run={() => select(player)}
            />
          )}
        </For>
      </Section>
      <Section purpose="pair">
        <Narrative purpose="distance" update="event">
          {before() ? t`${name()} · Before wall` : t`${name()} · After wall`}
        </Narrative>
        <Action
          scope="item"
          purpose="alternative"
          label={before() ? t`Show after` : t`Show before`}
          run={() => setBefore(!before())}
        />
      </Section>
      <Supplement purpose="description" id={`${props.testId}-wall-status`}>
        {goal()}
      </Supplement>
      <RouteBoard game={game()} seat={seat()} testId={props.testId} />
    </>
  );
}

function WallExplorer(props: {
  changes: readonly WallChange[];
  testId: string;
}) {
  const [index, setIndex] = createSignal(0);
  const wall = () => present(props.changes[index()], 'reviewed wall');
  const description = () => {
    const { before, after, action } = wall();
    const player = quoridorPlayerName(before, before.turn);
    return t`Move ${after.actions.length} · ${player} · ${quoridorBoundary(action)}`;
  };
  return (
    <Section purpose="description">
      <Show when={props.changes.length > 1}>
        <Section purpose="navigation">
          <Action
            task="previous"
            purpose="alternative"
            label={t`Previous wall`}
            disabled={index() === 0}
            run={() => setIndex(index() - 1)}
          />
          <Action
            task="next"
            purpose="alternative"
            label={t`Next wall`}
            disabled={index() === props.changes.length - 1}
            run={() => setIndex(index() + 1)}
          />
        </Section>
      </Show>
      <Narrative purpose="instruction" update="event">
        {description()}
      </Narrative>
      <Show when={wall()} keyed>
        {(change) => <RouteComparison wall={change} testId={props.testId} />}
      </Show>
    </Section>
  );
}

export function WallReview(props: {
  changes: readonly WallChange[];
  testId: string;
}) {
  return (
    <Show when={props.changes.length ? props.changes : null} keyed>
      {(walls) => <ReviewButton changes={walls} testId={props.testId} />}
    </Show>
  );
}

function ReviewButton(props: {
  changes: readonly WallChange[];
  testId: string;
}) {
  const [open, setOpen] = createSignal(false);
  return (
    <>
      <Action
        task="review"
        purpose="alternative"
        opens="dialog"
        label={t`Review wall detours`}
        run={() => setOpen(true)}
        dataSet={{ testid: `${props.testId}-review-walls` }}
      />
      <Surface
        purpose="review"
        visible={open()}
        onClose={() => setOpen(false)}
        title={t`Walls that lengthened routes`}
        closeDataSet={{ testid: `${props.testId}-review-close` }}
      >
        <WallExplorer
          changes={props.changes}
          testId={`${props.testId}-review`}
        />
      </Surface>
    </>
  );
}
