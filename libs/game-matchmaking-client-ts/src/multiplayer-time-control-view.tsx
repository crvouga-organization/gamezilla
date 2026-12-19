import {
  type ClockSpeed,
  MULTIPLAYER_SPEEDS,
  TIME_CONTROLS,
  timeControlKey,
  timeControlOf,
} from '@libs/game-matchmaking-shared-ts/time-control';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Collection } from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Related } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Pace } from '@pkgs/ui-semantic-client-ts/semantic-session';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { SpeedName } from './speed-name';
import { timeControlChoiceText, timeControlWords } from './time-control-name';

function SpeedSection(props: {
  readonly speed: ClockSpeed;
  readonly timeControl: string;
  readonly onChoose: (timeControl: string) => void;
}): JSX.Element {
  return (
    <Collection
      scope="topic"
      title={
        <Pace subject="clock" speed={props.speed}>
          <SpeedName speed={props.speed} />
        </Pace>
      }
      note={
        props.speed === 'daily' ? <Trans>Max time per move</Trans> : undefined
      }
    >
      <Related relationship="statistics">
        <For each={TIME_CONTROLS.filter((c) => c.speed === props.speed)}>
          {(control) => (
            <Action
              label={timeControlChoiceText(control.id)}
              name={timeControlWords(control.id)}
              selected={props.timeControl === control.id}
              run={() => props.onChoose(control.id)}
              dataSet={{
                testid: `multiplayer-time-control-${timeControlKey(control.id)}`,
              }}
            />
          )}
        </For>
      </Related>
    </Collection>
  );
}

function ClockBudget(props: {
  readonly timeControl: string;
  readonly players: number;
}): JSX.Element {
  return (
    <Show when={timeControlOf(props.timeControl)} keyed>
      {(clock) => {
        const base = () => clock.minutes * props.players;
        const seconds = clock.incrementSeconds;
        const estimate = () =>
          Math.round(base() + (40 * seconds * props.players) / 60);
        return (
          <Narrative
            purpose="metadata"
            update="event"
            testId="multiplayer-clock-budget"
          >
            {clock.daysPerMove > 0 ? (
              <Trans>
                Your clock resets each turn. You can leave and come back.
              </Trans>
            ) : seconds === 0 ? (
              <Trans>
                {base()} min on all clocks combined. No time added per move.
              </Trans>
            ) : (
              <Trans>
                +{seconds} sec per move. About {estimate()} min total at 40
                timed moves each.
              </Trans>
            )}
          </Narrative>
        );
      }}
    </Show>
  );
}

/**
 * The clock a search is for, inline on the setup: every offered time
 * control, grouped by its speed, the chosen one marked.
 */
export function MultiplayerTimeControlView(props: {
  readonly players: number;
  readonly timeControl: string;
  readonly onChoose: (timeControl: string) => void;
}): JSX.Element {
  return (
    <>
      <ClockBudget players={props.players} timeControl={props.timeControl} />
      <For each={MULTIPLAYER_SPEEDS}>
        {(speed) => (
          <SpeedSection
            speed={speed}
            timeControl={props.timeControl}
            onChoose={props.onChoose}
          />
        )}
      </For>
    </>
  );
}
