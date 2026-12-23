import { MULTIPLAYER_SETTLED_GAMES } from '@libs/game-matchmaking-shared-ts/multiplayer-rating';
import {
  type ClockSpeed,
  MAX_INCREMENT_SECONDS,
  MULTIPLAYER_SPEEDS,
  TIME_CONTROLS,
  timeControlKey,
  timeControlOf,
} from '@libs/game-matchmaking-shared-ts/time-control';
import { t } from '@lingui/core/macro';
import { Plural, Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Collection } from '@pkgs/ui-semantic-client-ts/semantic-collection';
import {
  Narrative,
  Phrase,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Quantity } from '@pkgs/ui-semantic-client-ts/semantic-field';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { ChoiceOption } from '@pkgs/ui-semantic-client-ts/semantic-selection';
import { Pace } from '@pkgs/ui-semantic-client-ts/semantic-session';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import {
  anyProvisional,
  MultiplayerRatingFigure,
  MultiplayerRatingGameCount,
  type MultiplayerRatingView,
} from './multiplayer-ratings';
import { SpeedName } from './speed-name';
import { timeControlChoiceText, timeControlWords } from './time-control-name';

function Separator(): JSX.Element {
  return (
    <Phrase purpose="citation" meaning="inactive">
      ·
    </Phrase>
  );
}

function SpeedRating(props: {
  readonly rating: MultiplayerRatingView;
}): JSX.Element {
  return (
    <>
      <Separator />
      <Phrase
        purpose="reference"
        testId={`multiplayer-rating-${props.rating.pool}-value`}
      >
        <MultiplayerRatingFigure rating={props.rating} />
      </Phrase>
      <Separator />
      <MultiplayerRatingGameCount rating={props.rating} />
    </>
  );
}

function controlName(id: string): string {
  const label = timeControlChoiceText(id);
  const words = timeControlWords(id);
  return words.includes(label)
    ? words
    : [label, words].filter(Boolean).join(' · ');
}

function SpeedSection(props: {
  readonly speed: ClockSpeed;
  readonly rating: MultiplayerRatingView | undefined;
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
          <Show when={props.rating}>
            {(rating) => <SpeedRating rating={rating()} />}
          </Show>
        </Pace>
      }
      note={
        props.speed === 'daily' ? <Trans>Max time per move</Trans> : undefined
      }
      dataSet={
        props.rating === undefined
          ? undefined
          : { testid: `multiplayer-rating-${props.rating.pool}` }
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
            <Show
              when={clock.daysPerMove > 0}
              fallback={
                <Show
                  when={seconds === 0}
                  fallback={
                    <Trans>
                      {clock.minutes} min each, plus {seconds} sec per move.
                      About {estimate()} min in total.
                    </Trans>
                  }
                >
                  <Trans>
                    {clock.minutes} min each. No time added per move.
                  </Trans>
                </Show>
              }
            >
              <Plural
                value={clock.daysPerMove}
                one="Up to # day for each move. You can leave and come back."
                other="Up to # days for each move. You can leave and come back."
              />
            </Show>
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
          Each preset is matched separately. Choose a clock below to play the
          standard rules.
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
  readonly players: number;
  readonly customIncrement?: boolean | undefined;
  readonly presets?: readonly { id: string; name: string }[] | undefined;
  readonly timeControl: string;
  /** The person's rating at each speed, shown beside the speed it belongs to. */
  readonly ratings: readonly MultiplayerRatingView[];
  readonly onChoose: (timeControl: string) => void;
};

function SpeedChoices(props: {
  readonly speeds: readonly ClockSpeed[];
  readonly clock: TimeControlProps;
}): JSX.Element {
  return (
    <For each={props.speeds}>
      {(speed) => (
        <SpeedSection
          speed={speed}
          rating={props.clock.ratings.find((rating) => rating.pool === speed)}
          timeControl={props.clock.timeControl}
          onChoose={props.clock.onChoose}
        />
      )}
    </For>
  );
}

/**
 * The clock a search is for, inline on the setup: what the chosen clock
 * means in plain words, then every offered time control grouped by its
 * speed, each speed under the person's rating at it, the chosen one marked.
 */
export function MultiplayerTimeControlView(
  props: TimeControlProps
): JSX.Element {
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
      <SpeedChoices
        speeds={MULTIPLAYER_SPEEDS.filter((speed) => speed !== 'daily')}
        clock={props}
      />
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
      <SpeedChoices speeds={['daily']} clock={props} />
      <StillSettling ratings={props.ratings} />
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
