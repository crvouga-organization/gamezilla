import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Details,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { Tournament } from '@product/game-session-shared/space-tournament';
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

function useTournamentDraft(model: SetupModel, actions: Actions) {
  const choice = createClockChoice(true);
  const start = createStartDelay();
  const [minutes, setMinutes] = createSignal(15);
  const rules = createTournamentOptions(model.game);
  const clock = () => (model.timed() ? choice.selection() : undefined);
  const invalid = () =>
    clock() === null || start.delay() === null || rules.selection() === null;
  const create = () => {
    const time = clock();
    const delayMinutes = start.delay();
    const options = rules.selection();
    if (time !== null && delayMinutes !== null && options !== null)
      void actions.send({
        operation: 'create',
        ...(options ? { options } : {}),
        ...(delayMinutes ? { delayMinutes } : {}),
        ...(model.selected() ? { format: model.selected() } : {}),
        ...(model.arena() ? { durationMinutes: minutes() } : {}),
        game: model.game(),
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
  const model = props.model;
  const draft = useTournamentDraft(model, props.actions);
  return (
    <Section purpose="report">
      {props.modeControl?.()}
      <Section purpose="description">
        <FormatChoice format={model.format()} change={model.setFormat} />
        <FormatRules
          seats={model.seats()}
          arena={model.arena()}
          swiss={model.selected() === 'swiss'}
        />
      </Section>
      <Show when={model.arena()}>
        <ArenaDuration minutes={draft.minutes()} change={draft.setMinutes} />
      </Show>
      <Show when={model.timed()}>
        <Section purpose="description">
          <ClockChoice choices={draft.choice} />
        </Section>
      </Show>
      <Details
        purpose="alternatives"
        title={
          draft.start.delay() === null || draft.rules.selection() === null
            ? t`Check game rules and start time`
            : t`Game rules and start time`
        }
        toggleTestId="tournament-settings"
      >
        <Section purpose="form">
          <TournamentOptions choice={draft.rules} />
          <StartDelay choice={draft.start} />
        </Section>
      </Details>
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
  const model = props.model;
  return (
    <Show
      when={props.actions.host() && model.available()}
      fallback={
        <Section purpose="introduction">
          <FormatRules
            seats={model.seats()}
            arena={model.arena()}
            swiss={model.selected() === 'swiss'}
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
        model={model}
        actions={props.actions}
        modeControl={props.modeControl}
      />
    </Show>
  );
}
