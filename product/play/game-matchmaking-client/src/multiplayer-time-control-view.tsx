import { t } from '@lingui/core/macro';
import { Plural, Trans } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import {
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
  readonly expanded: boolean;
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
              name={controlName(control.id)}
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
  readonly modeName?: string | undefined;
  readonly players: number;
  readonly customIncrement?: boolean | undefined;
  readonly presets?: readonly { id: string; name: string }[] | undefined;
  readonly timeControl: string;
  /** The person's rating at each speed, shown beside the speed it belongs to. */
  readonly ratings: readonly MultiplayerRatingView[];
  readonly onChoose: (timeControl: string) => void;
};

function GamePresets(props: {
  clock: TimeControlProps;
  choose: (id: string) => void;
}): JSX.Element {
  return (
    <>
      <Show when={props.clock.modeName}>
        {(mode) => (
          <Narrative purpose="metadata">
            <Trans>Your ratings · {mode()}</Trans>
          </Narrative>
        )}
      </Show>
      <Show
        when={props.clock.presets?.length ? props.clock.presets : undefined}
      >
        {(presets) => (
          <PresetSection
            presets={presets()}
            timeControl={props.clock.timeControl}
            onChoose={props.choose}
          />
        )}
      </Show>
    </>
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
      <GamePresets clock={props.clock} choose={choose} />
      <For each={MULTIPLAYER_SPEEDS}>
        {(speed) => (
          <SpeedSection
            speed={speed}
            expanded={more()}
            rating={props.clock.ratings.find((rating) => rating.pool === speed)}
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
      <Show
        when={
          more() &&
          props.clock.customIncrement &&
          timeControlOf(props.clock.timeControl)?.daysPerMove === 0
        }
      >
        <IncrementChoice
          timeControl={props.clock.timeControl}
          onChoose={props.clock.onChoose}
        />
      </Show>
      <StillSettling ratings={props.clock.ratings} />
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
    <>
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
      <ClockBudget players={props.players} timeControl={props.timeControl} />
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
