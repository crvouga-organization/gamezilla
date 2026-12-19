import {
  type ClockSpeed,
  MULTIPLAYER_SPEEDS,
  TIME_CONTROLS,
  timeControlKey,
} from '@libs/game-matchmaking-shared-ts/time-control';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Collection } from '@pkgs/ui-semantic-client-ts/semantic-collection';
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

/**
 * The clock a search is for, inline on the setup: every offered time
 * control, grouped by its speed, the chosen one marked.
 */
export function MultiplayerTimeControlView(props: {
  readonly presets?: readonly { id: string; name: string }[] | undefined;
  readonly timeControl: string;
  readonly onChoose: (timeControl: string) => void;
}): JSX.Element {
  return (
    <>
      <Show when={props.presets?.length}>
        <Collection
          scope="topic"
          title={<Trans>Game presets</Trans>}
          note={
            <Trans>
              Each preset has its own queue. Choose a clock below for standard
              rules.
            </Trans>
          }
        >
          <Related relationship="statistics">
            <For each={props.presets}>
              {(preset) => (
                <Action
                  label={`${preset.name} · ${timeControlChoiceText(preset.id)}`}
                  name={`${preset.name} · ${timeControlWords(preset.id)}`}
                  selected={props.timeControl === preset.id}
                  run={() => props.onChoose(preset.id)}
                  dataSet={{
                    testid: `multiplayer-preset-${preset.id.split('/')[0]}`,
                  }}
                />
              )}
            </For>
          </Related>
        </Collection>
      </Show>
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
