import { t } from '@lingui/core/macro';
import { Plural, Trans } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import {
  Details,
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { Quantity } from '@platform/ui-semantic-client/semantic-field';
import {
  Related,
  Section,
} from '@platform/ui-semantic-client/semantic-section';
import {
  ChoiceOption,
  SetupChoice,
} from '@platform/ui-semantic-client/semantic-selection';
import { Pace } from '@platform/ui-semantic-client/semantic-session';
import { MULTIPLAYER_SETTLED_GAMES } from '@product/game-matchmaking-shared/multiplayer-rating';
import {
  type ClockSpeed,
  MAX_INCREMENT_SECONDS,
  MULTIPLAYER_SPEEDS,
  TIME_CONTROLS,
  timeControlKey,
  timeControlOf,
} from '@product/game-matchmaking-shared/time-control';
import type { JSX } from '@solidjs/web';
import { createSignal, For, Show } from 'solid-js';
import {
  anyProvisional,
  type MultiplayerRatingView,
} from './multiplayer-ratings';
import { MultiplayerRatingsView } from './multiplayer-ratings-view';
import { SpeedName } from './speed-name';
import { timeControlChoiceText, timeControlWords } from './time-control-name';

function SpeedSection(props: {
  readonly help?: JSX.Element;
  readonly speed: ClockSpeed;
  readonly expanded: boolean;
  readonly timeControl: string;
  readonly onChoose: (timeControl: string) => void;
}): JSX.Element {
  return (
    <Collection
      scope="directory"
      help={props.help}
      title={
        <Pace subject="clock" speed={props.speed}>
          <Phrase purpose="citation">
            <SpeedName speed={props.speed} />
          </Phrase>
        </Pace>
      }
    >
      <Related relationship="presets">
        <For
          each={TIME_CONTROLS.filter((c) => c.speed === props.speed).filter(
            (c, index) =>
              props.expanded || index < 3 || props.timeControl === c.id
          )}
        >
          {(control) => (
            <ChoiceOption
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

export function ClockBudget(props: {
  readonly timeControl: string;
  readonly players: number;
}): JSX.Element {
  return (
    <Show when={timeControlOf(props.timeControl)} keyed>
      {(clock) => {
        const seconds = clock.incrementSeconds;
        const estimate = () =>
          Math.round(
            clock.minutes * props.players + (40 * seconds * props.players) / 60
          );
        return (
          <Narrative
            purpose="metadata"
            update="event"
            testId="multiplayer-clock-budget"
          >
            {clock.daysPerMove > 0 ? (
              <Plural
                value={clock.daysPerMove}
                one="Up to # day for each move. You can leave and come back."
                other="Up to # days for each move. You can leave and come back."
              />
            ) : seconds === 0 ? (
              <Trans>{clock.minutes} min each. No time added per move.</Trans>
            ) : (
              <Trans>
                {clock.minutes} min each, plus {seconds} sec per move. About{' '}
                {estimate()} min in total.
              </Trans>
            )}
          </Narrative>
        );
      }}
    </Show>
  );
}

function PresetSection(props: {
  readonly help: JSX.Element;
  readonly presets: readonly { id: string; name: string }[];
  readonly timeControl: string;
  readonly onChoose: (timeControl: string) => void;
}): JSX.Element {
  return (
    <Collection
      scope="directory"
      help={props.help}
      title={<Trans>Game presets</Trans>}
    >
      <Section purpose="commands">
        <For each={props.presets}>
          {(preset) => (
            <ChoiceOption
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
      </Section>
    </Collection>
  );
}

function StillSettling(props: {
  readonly ratings: readonly MultiplayerRatingView[];
}): JSX.Element {
  return (
    <Show when={anyProvisional(props.ratings)}>
      <Narrative purpose="metadata" testId="multiplayer-rating-settles">
        <Trans>
          A “?” marks a rating that is still settling. It goes after{' '}
          {MULTIPLAYER_SETTLED_GAMES} rated games.
        </Trans>
      </Narrative>
    </Show>
  );
}

type TimeControlProps = {
  readonly modeName?: string | undefined;
  readonly customIncrement?: boolean | undefined;
  readonly presets?: readonly { id: string; name: string }[] | undefined;
  readonly timeControl: string;
  readonly ratings: readonly MultiplayerRatingView[];
  readonly onChoose: (timeControl: string) => void;
};

function ClockGuide(props: { clock: TimeControlProps }): JSX.Element {
  return (
    <Details
      purpose="help"
      title={t`Time controls and ratings`}
      toggleTestId="multiplayer-clock-guide"
    >
      <Narrative purpose="metadata">
        <Trans>
          3 + 2 means 3 minutes each, plus 2 seconds per move. Daily clocks give
          you up to the chosen number of days per move.
        </Trans>
      </Narrative>
      <Show when={props.clock.presets?.length}>
        <Narrative purpose="metadata">
          <Trans>
            Each preset is matched separately. Choose a clock without a preset
            to play the standard rules.
          </Trans>
        </Narrative>
      </Show>
      <MultiplayerRatingsView
        ratings={props.clock.ratings}
        modeName={props.clock.modeName}
      />
      <StillSettling ratings={props.clock.ratings} />
    </Details>
  );
}

function hasCustomIncrement(clock: TimeControlProps) {
  return (
    clock.customIncrement && timeControlOf(clock.timeControl)?.daysPerMove === 0
  );
}

function ClockMenu(props: {
  clock: TimeControlProps;
  close: () => void;
}): JSX.Element {
  const [more, setMore] = createSignal(false);
  const choose = (id: string) => {
    props.clock.onChoose(id);
    props.close();
  };
  return (
    <>
      <Show
        when={props.clock.presets?.length ? props.clock.presets : undefined}
      >
        {(presets) => (
          <PresetSection
            help={<ClockGuide clock={props.clock} />}
            presets={presets()}
            timeControl={props.clock.timeControl}
            onChoose={choose}
          />
        )}
      </Show>
      <For each={MULTIPLAYER_SPEEDS}>
        {(speed) => (
          <SpeedSection
            help={
              speed === MULTIPLAYER_SPEEDS[0] &&
              !props.clock.presets?.length ? (
                <ClockGuide clock={props.clock} />
              ) : undefined
            }
            speed={speed}
            expanded={more()}
            timeControl={props.clock.timeControl}
            onChoose={choose}
          />
        )}
      </For>
      <Entry
        behavior="disclose"
        title={<Trans>More time controls</Trans>}
        expanded={more()}
        run={() => setMore(!more())}
        dataSet={{ testid: 'multiplayer-more-clocks' }}
      />
      <Show when={more() && hasCustomIncrement(props.clock)}>
        <IncrementChoice
          timeControl={props.clock.timeControl}
          onChoose={props.clock.onChoose}
        />
      </Show>
    </>
  );
}

export function MultiplayerTimeControlView(
  props: TimeControlProps
): JSX.Element {
  const preset = () =>
    props.presets?.find((item) => item.id === props.timeControl);
  const speed = () => timeControlOf(props.timeControl)?.speed ?? '';
  return (
    <SetupChoice
      title={t`Choose time`}
      dataSet={{ testid: 'multiplayer-clock-select' }}
      value={props.timeControl}
      label={
        <>
          {preset()?.name ?? <SpeedName speed={speed()} />} ·{' '}
          {timeControlChoiceText(props.timeControl)}
        </>
      }
    >
      {(close) => <ClockMenu clock={props} close={close} />}
    </SetupChoice>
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
