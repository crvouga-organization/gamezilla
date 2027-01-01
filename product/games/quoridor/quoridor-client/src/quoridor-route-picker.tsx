import { t } from '@lingui/core/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import {
  participantMark,
  quoridorPlayerName,
} from '@product/quoridor-board-client/position';
import type { Quoridor } from '@product/quoridor-shared/quoridor-geometry';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For } from 'solid-js';

type RoutePickerProps = {
  readonly game: Quoridor;
  readonly routes: {
    readonly player: () => number | null;
    readonly compare: () => void;
    readonly distance: (seat: number) => string;
    readonly setPlayer: (seat: number | null) => void;
  };
  readonly children: JSX.Element;
};

function RouteSeats(props: Pick<RoutePickerProps, 'game' | 'routes'>) {
  return (
    <For each={props.game.pawns.map((_, seat) => seat)}>
      {(seat) => {
        const selected = () => props.routes.player() === seat;
        const player = () => quoridorPlayerName(props.game, seat);
        const distance = createMemo(() => props.routes.distance(seat));
        return (
          <Action
            scope="choice"
            purpose={selected() ? 'alternative' : 'support'}
            label={t`${player()} · ${distance()}`}
            name={t`${player()} distance ${distance()}`}
            selected={selected()}
            dataSet={{ testid: `route-${seat}` }}
            run={() => props.routes.setPlayer(selected() ? null : seat)}
          />
        );
      }}
    </For>
  );
}

function routeSummary(props: RoutePickerProps) {
  const seat = props.routes.player();
  if (seat === null) return { label: t`Routes`, name: t`Compare routes` };
  const distance = props.routes.distance(seat);
  const player = quoridorPlayerName(props.game, seat);
  return {
    label: `${participantMark(seat)} ${distance}`,
    name: t`Compare routes. ${player} distance ${distance}`,
  };
}

export function RoutePicker(props: RoutePickerProps) {
  const [open, setOpen] = createSignal(false);
  const player = () => props.routes.player();
  const summary = createMemo(() => routeSummary(props));
  return (
    <>
      <Action
        scope="choice"
        purpose="alternative"
        opens="dialog"
        label={summary().label}
        name={summary().name}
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
          <Narrative purpose="distance">{t`Steps left to the goal, ignoring pawns.`}</Narrative>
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
