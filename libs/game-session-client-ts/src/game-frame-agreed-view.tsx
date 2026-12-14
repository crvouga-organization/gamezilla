import { GameInformation } from '@pkgs/game-ui-client-ts/game-activity';
import { GameCommand, GameRule } from '@pkgs/game-ui-client-ts/game-command';
import { PreparationStep } from '@pkgs/game-ui-client-ts/game-menu-screen';
import {
  MatchSettings,
  SetupDecision,
} from '@pkgs/game-ui-client-ts/game-subject';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Collection } from '@pkgs/ui-semantic-client-ts/semantic-collection';
import {
  Narrative,
  Phrase,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Field } from '@pkgs/ui-semantic-client-ts/semantic-field';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Surface } from '@pkgs/ui-semantic-client-ts/semantic-surface';

import type { JSX } from '@solidjs/web';
import { createSignal, Match, Show, Switch, untrack } from 'solid-js';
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

function PrivateSetupStatus(props: {
  readonly complete: boolean;
}): JSX.Element {
  return (
    <Narrative
      purpose="instruction"
      update="event"
      dataSet={{ testid: 'game-session-setup-status' }}
    >
      <Show
        when={props.complete}
        fallback={<Trans>Your private setup is incomplete.</Trans>}
      >
        <Trans>Your private setup is complete.</Trans>
      </Show>
    </Narrative>
  );
}

function PrivateSetupHint(props: {
  readonly complete: boolean;
  readonly ready: boolean;
}): JSX.Element {
  return (
    <Phrase purpose="citation" testId="game-session-setup-hint">
      <Switch
        fallback={<Trans>Place every piece, or take a random setup.</Trans>}
      >
        <Match when={props.ready}>
          <Trans>It is locked while you are ready.</Trans>
        </Match>
        <Match when={props.complete}>
          <Trans>You can still move pieces until you are ready.</Trans>
        </Match>
      </Switch>
    </Phrase>
  );
}

function PrivateSetupReady(
  props: Pick<Props, 'onChoose' | 'onReady'> & {
    readonly onClose: () => void;
    readonly ready: boolean;
  }
): JSX.Element {
  return (
    <GameCommand
      intent="readiness"
      ready={props.ready}
      label={
        <Show when={props.ready} fallback={<Trans>I'm ready</Trans>}>
          <Trans>I'm not ready</Trans>
        </Show>
      }
      dataSet={{ testid: 'game-session-ready' }}
      run={async () => {
        if (props.ready) {
          await props.onChoose({ operation: 'unready' });
          return;
        }
        await props.onReady();
        props.onClose();
      }}
    />
  );
}

type PrivateSetup = {
  readonly session: Pick<
    Props,
    'setup' | 'setupBoard' | 'onChoose' | 'onReady' | 'onRandomSetup'
  >;

  readonly own: { readonly complete: boolean; readonly locked: boolean };
  readonly open: boolean;
  readonly onClose: () => void;
};
/**
 * The person's own private setup, in a sheet over Setup: what getting
 * ready still needs, the game's own setup board, and under it whether it
 * is complete, getting ready with it and a random setup. Readiness that
 * cannot be given yet (an incomplete setup) is not offered. It locks while
 * they are ready or offline. Closing it returns to Setup.
 */
export function FramePrivateSetupSheet(props: PrivateSetup): JSX.Element {
  const ready = (): boolean =>
    props.session.setup?.start.readiness?.ready === true;
  const offered = (): boolean =>
    ready() || props.session.setup?.start.readiness?.blocked === false;
  return (
    <Surface
      purpose="setup"
      visible={props.open}
      onClose={props.onClose}
      title={<Trans>Your private setup</Trans>}
      dataSet={{ testid: 'game-session-private-setup' }}
    >
      <Section purpose="workflow">
        <Narrative purpose="metadata">
          <Trans>Only you see it.</Trans>{' '}
          <PrivateSetupHint complete={props.own.complete} ready={ready()} />
        </Narrative>
        {props.session.setupBoard}
        <PreparationStep
          task="placement"
          progress={<PrivateSetupStatus complete={props.own.complete} />}
        >
          <Show when={offered()}>
            <PrivateSetupReady
              onChoose={props.session.onChoose}
              onReady={props.session.onReady}
              onClose={props.onClose}
              ready={ready()}
            />
          </Show>
          <SetupDecision
            task="arrange"
            locked={props.own.locked}
            randomize={() => props.session.onRandomSetup()}
            done={() => props.onClose()}
          />
        </PreparationStep>
      </Section>
    </Surface>
  );
}
