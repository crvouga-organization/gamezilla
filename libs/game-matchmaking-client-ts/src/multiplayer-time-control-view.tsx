import {
  type ClockSpeed,
  MAX_INCREMENT_SECONDS,
  MULTIPLAYER_SPEEDS,
  TIME_CONTROLS,
  timeControlKey,
  timeControlOf,
} from '@libs/game-matchmaking-shared-ts/time-control';
import { t } from '@lingui/core/macro';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Collection } from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Quantity } from '@pkgs/ui-semantic-client-ts/semantic-field';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { ChoiceOption } from '@pkgs/ui-semantic-client-ts/semantic-selection';
import { Pace } from '@pkgs/ui-semantic-client-ts/semantic-session';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { SpeedName } from './speed-name';
import { timeControlChoiceText, timeControlWords } from './time-control-name';

function controlName(id: string): string {
  const label = timeControlChoiceText(id);
  const words = timeControlWords(id);
  return words.includes(label)
    ? words
    : [label, words].filter(Boolean).join(' · ');
}

function SpeedSection(props: {
  readonly speed: ClockSpeed;
  readonly timeControl: string;
  readonly onChoose: (timeControl: string) => void;
}): JSX.Element {
  return (
    <Collection
      scope="directory"
      title={
        <Pace subject="clock" speed={props.speed}>
          <SpeedName speed={props.speed} />
        </Pace>
      }
      note={
        props.speed === 'daily' ? <Trans>Max time per move</Trans> : undefined
      }
    >
      <Section purpose="commands">
        <For each={TIME_CONTROLS.filter((c) => c.speed === props.speed)}>
          {(control) => (
            <ChoiceOption
              label={timeControlChoiceText(control.id)}
              name={controlName(control.id)}
              selected={props.timeControl === control.id}
              run={() => props.onChoose(control.id)}
              dataSet={{
                testid: `multiplayer-time-control-${timeControlKey(control.id)}`,
              }}
            />
          )}
        </For>
      </Section>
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

function PresetSection(props: {
  readonly presets: readonly { id: string; name: string }[];
  readonly timeControl: string;
  readonly onChoose: (timeControl: string) => void;
}): JSX.Element {
  return (
    <Collection
      scope="directory"
      title={<Trans>Game presets</Trans>}
      note={
        <Trans>
          Each preset has its own queue. Choose a clock below for standard
          rules.
        </Trans>
      }
    >
      <Section purpose="commands">
        <For each={props.presets}>
          {(preset) => (
            <ChoiceOption
              label={`${preset.name} · ${timeControlChoiceText(preset.id)}`}
              name={`${preset.name} · ${controlName(preset.id)}`}
              selected={props.timeControl === preset.id}
              run={() => props.onChoose(preset.id)}
              dataSet={{
                testid: `multiplayer-preset-${preset.id.split('/')[0]}`,
              }}
            />
          )}
        </For>
      </Section>
    </Collection>
  );
}

/**
 * The clock a search is for, inline on the setup: every offered time
 * control, grouped by its speed, the chosen one marked.
 */
export function MultiplayerTimeControlView(props: {
  readonly players: number;
  readonly customIncrement?: boolean | undefined;
  readonly presets?: readonly { id: string; name: string }[] | undefined;
  readonly timeControl: string;
  readonly onChoose: (timeControl: string) => void;
}): JSX.Element {
  return (
    <>
      <ClockBudget players={props.players} timeControl={props.timeControl} />
      <Show when={props.presets?.length ? props.presets : undefined}>
        {(presets) => (
          <PresetSection
            presets={presets()}
            timeControl={props.timeControl}
            onChoose={props.onChoose}
          />
        )}
      </Show>
      <For each={MULTIPLAYER_SPEEDS.filter((speed) => speed !== 'daily')}>
        {(speed) => (
          <SpeedSection
            speed={speed}
            timeControl={props.timeControl}
            onChoose={props.onChoose}
          />
        )}
      </For>
      <Show
        when={
          props.customIncrement &&
          timeControlOf(props.timeControl)?.daysPerMove === 0
        }
      >
        <IncrementChoice
          timeControl={props.timeControl}
          onChoose={props.onChoose}
        />
      </Show>
      <SpeedSection
        speed="daily"
        timeControl={props.timeControl}
        onChoose={props.onChoose}
      />
    </>
  );
}

function IncrementChoice(props: {
  readonly timeControl: string;
  readonly onChoose: (timeControl: string) => void;
}): JSX.Element {
  const clock = () => timeControlOf(props.timeControl);
  return (
    <Collection
      scope="directory"
      title={timeControlWords(props.timeControl)}
      note={<SpeedName speed={clock()?.speed ?? ''} />}
    >
      <Quantity
        meaning="count"
        label={t`Seconds added per move`}
        testId="chess-increment"
        min={0}
        max={MAX_INCREMENT_SECONDS}
        value={clock()?.incrementSeconds ?? 0}
        onChange={(seconds) => props.onChoose(`${clock()?.minutes}+${seconds}`)}
      />
    </Collection>
  );
}
