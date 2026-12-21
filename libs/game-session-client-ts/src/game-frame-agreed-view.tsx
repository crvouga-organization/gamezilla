import { GameInformation } from '@pkgs/game-ui-client-ts/game-activity';
import { GameCommand } from '@pkgs/game-ui-client-ts/game-command';
import { MatchSettings } from '@pkgs/game-ui-client-ts/game-subject';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import type { GameOptionGroup } from '@pkgs/turn-game-shared-ts/game-frame';
import { Collection } from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { createSignal, Show, untrack } from 'solid-js';
import { ClockTimeFields, validClock } from './clock-time-fields';
import {
  createFrameChoices,
  FrameChoiceRow,
  type FrameChoices,
} from './game-frame-choice';
import { GameFrameOptions } from './game-frame-options';
import type { FrameOptions } from './game-frame-view-types';
import type { FramePlaceProps } from './game-session-screen-view';

type Props = FramePlaceProps;

function shortLabel(text: string): string {
  const split = text.indexOf(' · ');
  return split > 0 ? text.slice(0, split) : text;
}

function optionValueLabel(
  option: GameOptionGroup,
  position: string
): { readonly text: string; readonly changed: boolean } {
  if (option.kind === 'count') {
    const value = option.read(position);
    return {
      text: `${option.label()}: ${String(value)}`,
      changed: value !== option.default,
    };
  }
  const value = option.read(position);
  const chosen = option.options.find((each) => each.value === value);
  return {
    text: shortLabel(chosen ? chosen.label() : value),
    changed: value !== option.default,
  };
}

export function rulesSummary(
  groups: readonly GameOptionGroup[],
  position: string
): string | undefined {
  if (groups.length === 0) return undefined;
  const entries = groups.map((group) => optionValueLabel(group, position));
  const changed = entries.filter((entry) => entry.changed);
  const picked = (changed.length > 0 ? changed : entries).slice(0, 2);
  return picked.map((entry) => entry.text).join(' · ');
}

export function primaryRuleOption(
  options: FrameOptions | null
): GameOptionGroup | null {
  if (options === null) return null;
  return (
    options.groups.find(
      (group) => group.kind === 'choice' && group.id === 'arena'
    ) ??
    options.groups.find((group) => group.kind === 'choice') ??
    null
  );
}

/** The game's primary pre-setup choice (such as map/arena or variant), inline before setup. */
export function FramePrimaryOption(props: {
  readonly options: FrameOptions | null;
  readonly onChoose: Props['onChoose'];
}): JSX.Element {
  const promoted = () => {
    const primary = primaryRuleOption(props.options);
    return props.options && primary
      ? { options: props.options, primary }
      : null;
  };
  return (
    <Show when={promoted()}>
      {(entry) => (
        <GameFrameOptions
          options={[entry().primary]}
          position={entry().options.position}
          editable={entry().options.editable}
          apply={(choice) => props.onChoose({ operation: 'rules', choice })}
        />
      )}
    </Show>
  );
}

function FrameOptionsSection(props: {
  readonly groups: readonly GameOptionGroup[];
  readonly position: string;
  readonly editable: boolean;
  readonly onChoose: Props['onChoose'];
}): JSX.Element {
  return (
    <GameInformation topic="rules">
      <Section purpose="form">
        <Show when={!props.editable}>
          <Narrative purpose="metadata">
            <Trans>The host chooses these.</Trans>
          </Narrative>
        </Show>
        <GameFrameOptions
          options={props.groups}
          position={props.position}
          editable={props.editable}
          apply={(choice) => props.onChoose({ operation: 'rules', choice })}
        />
      </Section>
    </GameInformation>
  );
}

type FrameClock = NonNullable<FrameOptions['clock']>;

function ClockModeSection(props: {
  readonly clock: FrameClock;
  readonly choices: FrameChoices;
  readonly minutes: string;
  readonly increment: string;
  readonly onChoose: Props['onChoose'];
}): JSX.Element {
  return (
    <Collection scope="topic" title={<Trans>Clock</Trans>}>
      <FrameChoiceRow
        choices={props.choices}
        id="game-session-untimed"
        title={<Trans>Play untimed</Trans>}
        caption={<Trans>No clock for either side</Trans>}
        selected={props.clock.minutes === 0}
        operation={() => props.onChoose({ operation: 'untimed' })}
      />
      <FrameChoiceRow
        choices={props.choices}
        id="game-session-timed"
        disabled={!validClock(props.minutes, props.increment)}
        title={<Trans>Timed</Trans>}
        caption={
          <Show
            when={validClock(props.minutes, props.increment)}
            fallback={<Trans>Check the clock settings below.</Trans>}
          >
            <Trans>
              {props.minutes} minutes a side, plus {props.increment} seconds a
              move
            </Trans>
          </Show>
        }
        selected={props.clock.minutes > 0}
        operation={() =>
          props.onChoose({
            operation: 'clock',
            minutes: Number(props.minutes),
            increment: Number(props.increment),
          })
        }
      />
    </Collection>
  );
}

function SidesSection(props: {
  readonly choices: FrameChoices;
  readonly onChoose: Props['onChoose'];
}): JSX.Element {
  return (
    <Collection scope="topic" title={<Trans>Sides</Trans>}>
      <FrameChoiceRow
        choices={props.choices}
        id="game-session-swap"
        title={<Trans>Swap sides</Trans>}
        caption={<Trans>Everyone moves to the next side</Trans>}
        operation={() => props.onChoose({ operation: 'swap' })}
      />
    </Collection>
  );
}

function FrameClockSection(props: {
  readonly clock: FrameClock;
  readonly onChoose: Props['onChoose'];
}): JSX.Element {
  const [minutes, setMinutes] = createSignal(
    untrack(() => String(props.clock.minutes || 5))
  );
  const [increment, setIncrement] = createSignal(
    untrack(() => String(props.clock.increment))
  );
  const choices = createFrameChoices();
  const edited = (): boolean =>
    props.clock.minutes > 0 &&
    validClock(minutes(), increment()) &&
    (Number(minutes()) !== props.clock.minutes ||
      Number(increment()) !== props.clock.increment);
  const save = (): void => {
    if (!edited()) return;
    void props.onChoose({
      operation: 'clock',
      minutes: Number(minutes()),
      increment: Number(increment()),
    });
  };
  return (
    <Section purpose="form" testId="game-session-setup-clock">
      <ClockModeSection
        clock={props.clock}
        choices={choices}
        minutes={minutes()}
        increment={increment()}
        onChoose={props.onChoose}
      />
      <ClockTimeFields
        minutes={minutes()}
        increment={increment()}
        onMinutes={setMinutes}
        onIncrement={setIncrement}
        onSave={save}
        timed={props.clock.minutes > 0}
      />
      <Show when={!props.clock.fixedSeats}>
        <SidesSection choices={choices} onChoose={props.onChoose} />
      </Show>
    </Section>
  );
}

/** The clock and the game's options, inline on Setup. */
export function FrameAgreedSections(props: {
  readonly options: FrameOptions | null;
  readonly excludeOptionId?: string | undefined;
  readonly onChoose: Props['onChoose'];
}): JSX.Element {
  const groups = (): readonly GameOptionGroup[] => {
    const all = props.options?.groups ?? [];
    return props.excludeOptionId === undefined
      ? all
      : all.filter((group) => group.id !== props.excludeOptionId);
  };
  const summary = () =>
    props.options ? rulesSummary(groups(), props.options.position) : undefined;
  return (
    <Show when={props.options?.clock || groups().length > 0}>
      <MatchSettings
        clock={props.options?.clock ?? undefined}
        summary={summary()}
      >
        <Show when={props.options?.clock}>
          {(clock) => (
            <FrameClockSection clock={clock()} onChoose={props.onChoose} />
          )}
        </Show>
        <Show when={groups().length > 0 ? props.options : null}>
          {(options) => (
            <FrameOptionsSection
              groups={groups()}
              position={options().position}
              editable={options().editable}
              onChoose={props.onChoose}
            />
          )}
        </Show>
      </MatchSettings>
    </Show>
  );
}

export function FramePlacement(props: {
  session: Pick<FramePlaceProps, 'setup' | 'setupBoard' | 'onRandomSetup'>;
}): JSX.Element {
  return (
    <Show when={props.session.setup?.privateSetup}>
      {(own) => (
        <Section purpose="workflow" testId="game-session-private-setup">
          <Narrative
            purpose="metadata"
            testId="game-session-setup-status"
            update="event"
          >
            <Show
              when={own().complete}
              fallback={<Trans>Your private setup is incomplete.</Trans>}
            >
              <Trans>Your private setup is complete.</Trans>
            </Show>
          </Narrative>
          {props.session.setupBoard}
          <Show when={!own().locked}>
            <GameCommand
              intent="randomize"
              label={<Trans>Random setup</Trans>}
              run={props.session.onRandomSetup}
              dataSet={{ testid: 'game-session-setup-random' }}
            />
          </Show>
        </Section>
      )}
    </Show>
  );
}
