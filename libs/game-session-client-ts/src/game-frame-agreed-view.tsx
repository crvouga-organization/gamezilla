import { GameInformation } from '@pkgs/game-ui-client-ts/game-activity';
import { GameCommand, GameRule } from '@pkgs/game-ui-client-ts/game-command';
import { MatchSettings } from '@pkgs/game-ui-client-ts/game-subject';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Collection } from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Field } from '@pkgs/ui-semantic-client-ts/semantic-field';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';

import type { JSX } from '@solidjs/web';
import { createSignal, Show, untrack } from 'solid-js';
import {
  createFrameChoices,
  FrameChoiceRow,
  type FrameChoices,
} from './game-frame-choice';
import { GameFrameOptions } from './game-frame-options';
import type { FrameOptions } from './game-frame-view-types';
import type { FramePlaceProps } from './game-session-screen-view';

type Props = FramePlaceProps;

function FrameOptionsSection(props: {
  readonly options: FrameOptions;
  readonly onChoose: Props['onChoose'];
}): JSX.Element {
  return (
    <GameInformation topic="rules">
      <Section purpose="form">
        <Narrative purpose="metadata">
          <Show
            when={props.options.editable}
            fallback={<Trans>The host chooses these.</Trans>}
          >
            <Trans>Each change is saved as you make it.</Trans>
          </Show>
        </Narrative>
        <Show when={props.options.players}>
          {(players) => (
            <Section purpose="unit">
              <GameRule kind="seats" players={players()} />
              <Narrative purpose="metadata">
                <Trans>Players are set by the seats in setup.</Trans>
              </Narrative>
            </Section>
          )}
        </Show>
        <GameFrameOptions
          options={props.options.groups}
          position={props.options.position}
          editable={props.options.editable}
          apply={(choice) => props.onChoose({ operation: 'rules', choice })}
        />
      </Section>
    </GameInformation>
  );
}

function ClockTimeFields(props: {
  readonly minutes: string;
  readonly increment: string;
  readonly onMinutes: (value: string) => void;
  readonly onIncrement: (value: string) => void;
  readonly onSave: () => void;
}): JSX.Element {
  return (
    <Section purpose="form">
      <Field
        meaning="number"
        label={<Trans>Minutes per side</Trans>}
        value={props.minutes}
        onEdit={props.onMinutes}
        onCommit={props.onSave}
        dataSet={{ testid: 'game-session-minutes' }}
      />
      <Field
        meaning="number"
        label={<Trans>Seconds added after a move</Trans>}
        value={props.increment}
        onEdit={props.onIncrement}
        onCommit={props.onSave}
        dataSet={{ testid: 'game-session-increment' }}
      />
      <Narrative purpose="metadata">
        <Trans>Each time is saved as you leave its field.</Trans>
      </Narrative>
    </Section>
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
        title={<Trans>Timed</Trans>}
        caption={
          <Trans>
            {props.minutes} minutes a side, plus {props.increment} seconds a
            move
          </Trans>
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
    Number(minutes()) > 0 &&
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
      />
      <SidesSection choices={choices} onChoose={props.onChoose} />
    </Section>
  );
}

function hasRules(options: FrameOptions | null): options is FrameOptions {
  return (
    options !== null && (options.groups.length > 0 || options.players !== null)
  );
}

/** The clock and the game's options, inline on Setup. */
export function FrameAgreedSections(props: {
  readonly options: FrameOptions | null;
  readonly onChoose: Props['onChoose'];
}): JSX.Element {
  return (
    <Show when={props.options?.clock || hasRules(props.options)}>
      <MatchSettings clock={props.options?.clock ?? undefined}>
        <Show when={props.options?.clock}>
          {(clock) => (
            <FrameClockSection clock={clock()} onChoose={props.onChoose} />
          )}
        </Show>
        <Show when={hasRules(props.options) ? props.options : null}>
          {(options) => (
            <FrameOptionsSection
              options={options()}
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
