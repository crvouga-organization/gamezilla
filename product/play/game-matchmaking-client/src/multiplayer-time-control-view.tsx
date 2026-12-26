import { t } from '@lingui/core/macro';
import { Plural, Trans } from '@platform/lingui-solid-client/macro';
import { Collection } from '@platform/ui-semantic-client/semantic-collection';
import {
  Details,
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { Quantity } from '@platform/ui-semantic-client/semantic-field';
import { Related } from '@platform/ui-semantic-client/semantic-section';
import {
  type ChoiceArtwork,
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
import { For, Show } from 'solid-js';
import {
  anyProvisional,
  type MultiplayerRatingView,
} from './multiplayer-ratings';
import { MultiplayerRatingsView } from './multiplayer-ratings-view';
import { SpeedName } from './speed-name';
import { timeControlChoiceText, timeControlWords } from './time-control-name';

function SpeedSection(props: {
  readonly speed: ClockSpeed;
  readonly extra?: boolean;
  readonly timeControl: string;
  readonly onChoose: (timeControl: string) => void;
}): JSX.Element {
  return (
    <Collection
      scope="directory"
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
              (index >= 3 && props.timeControl !== c.id) ===
              (props.extra === true)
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

export type GamePreset = { id: string; name: string; art?: ChoiceArtwork };

function PresetSection(props: {
  readonly presets: readonly GamePreset[];
  readonly timeControl: string;
  readonly onChoose: (timeControl: string) => void;
}): JSX.Element {
  return (
    <SetupChoice
      help={
        <Details
          purpose="help"
          title={t`How game presets work`}
          toggleTestId="multiplayer-preset-guide"
        >
          <Narrative purpose="metadata">
            <Trans>
              Each preset pairs you with players using the same rules. For a
              standard game, just choose a time.
            </Trans>
          </Narrative>
        </Details>
      }
      accessibleName={t`Game preset`}
      placeholder={t`Choose a preset`}
      value={props.timeControl}
      dataSet={{ testid: 'multiplayer-presets' }}
      options={props.presets.map((preset) => ({
        key: preset.id,
        art: preset.art,
        label: `${preset.name} · ${timeControlChoiceText(preset.id)}`,
        testid: `multiplayer-preset-${preset.id.split('/')[0]}`,
      }))}
      change={props.onChoose}
    />
  );
}

function StillSettling(props: {
  readonly ratings: readonly MultiplayerRatingView[];
}): JSX.Element {
  return (
    <Show when={anyProvisional(props.ratings)}>
      <Narrative purpose="metadata" testId="multiplayer-rating-settles">
        <Trans>
          Your rating is an estimate until you’ve played{' '}
          {MULTIPLAYER_SETTLED_GAMES} rated games.
        </Trans>
      </Narrative>
    </Show>
  );
}

type TimeControlProps = {
  readonly modeName?: string | undefined;
  readonly customIncrement?: boolean | undefined;
  readonly presets?: readonly GamePreset[] | undefined;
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

function MoreClocks(props: {
  clock: TimeControlProps;
  choose: (id: string) => void;
}) {
  const speeds = () =>
    MULTIPLAYER_SPEEDS.filter((speed) =>
      TIME_CONTROLS.filter((c) => c.speed === speed)
        .slice(3)
        .some((c) => c.id !== props.clock.timeControl)
    );
  return (
    <Show when={speeds().length || hasCustomIncrement(props.clock)}>
      <Details
        purpose="alternatives"
        title={t`More time controls`}
        toggleTestId="multiplayer-more-clocks"
      >
        <For each={speeds()}>
          {(speed) => (
            <SpeedSection
              extra
              speed={speed}
              timeControl={props.clock.timeControl}
              onChoose={props.choose}
            />
          )}
        </For>
        <Show when={hasCustomIncrement(props.clock)}>
          <IncrementChoice
            timeControl={props.clock.timeControl}
            onChoose={props.clock.onChoose}
          />
        </Show>
      </Details>
    </Show>
  );
}

function ClockMenu(props: {
  clock: TimeControlProps;
  close: () => void;
}): JSX.Element {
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
            presets={presets()}
            timeControl={props.clock.timeControl}
            onChoose={choose}
          />
        )}
      </Show>
      <For each={MULTIPLAYER_SPEEDS}>
        {(speed) => (
          <SpeedSection
            speed={speed}
            timeControl={props.clock.timeControl}
            onChoose={choose}
          />
        )}
      </For>
      <MoreClocks clock={props.clock} choose={choose} />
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
      title={t`Time control`}
      surfaceHelp={<ClockGuide clock={props} />}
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
