import type { Tournament } from '@libs/game-session-shared-ts/space-tournament';
import { t } from '@lingui/core/macro';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { ClockChoice, createClockChoice } from './clock-choice';
import { ArenaDuration } from './tournament-arena';
import {
  createTournamentOptions,
  TournamentOptions,
} from './tournament-options';
import { FormatChoice, FormatRules } from './tournament-rules';
import { createStartDelay, StartDelay } from './tournament-schedule';
import type { Actions } from './use-tournament-actions';

export type SetupModel = {
  readonly format: () => string;
  readonly setFormat: (value: string) => void;
  readonly selected: () => Tournament['format'];
  readonly arena: () => boolean;
  readonly seats: () => number;
  readonly game: () => string;
  readonly timed: () => boolean;
  readonly available: () => boolean;
};

function useTournamentDraft(model: () => SetupModel, actions: () => Actions) {
  const choice = createClockChoice(true);
  const start = createStartDelay();
  const [minutes, setMinutes] = createSignal(15);
  const rules = createTournamentOptions(() => model().game());
  const clock = () => (model().timed() ? choice.selection() : undefined);
  const invalid = () =>
    clock() === null || start.delay() === null || rules.selection() === null;
  const create = () => {
    const time = clock();
    const delayMinutes = start.delay();
    const options = rules.selection();
    if (time !== null && delayMinutes !== null && options !== null)
      void actions().send({
        operation: 'create',
        ...(options ? { options } : {}),
        ...(delayMinutes ? { delayMinutes } : {}),
        ...(model().selected() ? { format: model().selected() } : {}),
        ...(model().arena() ? { durationMinutes: minutes() } : {}),
        game: model().game(),
        ...(time ? { clock: time } : {}),
      });
  };
  return { choice, start, minutes, setMinutes, rules, invalid, create };
}

function TournamentSetupForm(props: {
  model: SetupModel;
  actions: Actions;
  modeControl?: (() => JSX.Element) | undefined;
}) {
  const draft = useTournamentDraft(
    () => props.model,
    () => props.actions
  );
  return (
    <Section purpose="report">
      {props.modeControl?.()}
      <Section purpose="description">
        <FormatChoice
          format={props.model.format()}
          change={props.model.setFormat}
        />
        <FormatRules
          seats={props.model.seats()}
          arena={props.model.arena()}
          swiss={props.model.selected() === 'swiss'}
        />
      </Section>
      <Show when={props.model.arena()}>
        <ArenaDuration minutes={draft.minutes()} change={draft.setMinutes} />
      </Show>
      <TournamentOptions choice={draft.rules} />
      <Section purpose="description">
        <StartDelay choice={draft.start} />
      </Section>
      <Show when={props.model.timed()}>
        <Section purpose="description">
          <ClockChoice choices={draft.choice} />
        </Section>
      </Show>
      <Action
        purpose="primary"
        scope="step"
        task="create"
        label={t`Create tournament`}
        dataSet={{ testid: 'tournament-create' }}
        disabled={props.actions.disabled() || draft.invalid()}
        run={draft.create}
      />
    </Section>
  );
}

export function CreateTournament(props: {
  model: SetupModel;
  actions: Actions;
  modeControl?: (() => JSX.Element) | undefined;
}) {
  return (
    <Show
      when={props.actions.host() && props.model.available()}
      fallback={
        <Section purpose="introduction">
          <FormatRules
            seats={props.model.seats()}
            arena={props.model.arena()}
            swiss={props.model.selected() === 'swiss'}
          />
          <Narrative purpose="metadata">
            <Trans>
              Ask the space host to open registration for a game with friends.
            </Trans>
          </Narrative>
        </Section>
      }
    >
      <TournamentSetupForm
        model={props.model}
        actions={props.actions}
        modeControl={props.modeControl}
      />
    </Show>
  );
}
