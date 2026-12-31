import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Details,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { Tournament } from '@product/game-session-shared/space-tournament';
import { PreparationStep } from '@product/game-ui-client/game-menu-screen';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { ClockChoice, createClockChoice } from './clock-choice';
import { ArenaDuration } from './tournament-arena';
import {
  createTournamentOptions,
  TournamentOptions,
} from './tournament-options';
import { FormatChoice } from './tournament-rules';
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

export function useTournamentDraft(model: SetupModel, actions: Actions) {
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

export type TournamentDraft = ReturnType<typeof useTournamentDraft>;

function TournamentSetupForm(props: {
  model: SetupModel;
  draft: TournamentDraft;
  modeControl?: (() => JSX.Element) | undefined;
}) {
  const { model, draft } = props;
  return (
    <Section purpose="form">
      {props.modeControl?.()}
      <Section purpose="description">
        <FormatChoice format={model.format()} change={model.setFormat} />
      </Section>
      <Show when={model.arena()}>
        <ArenaDuration minutes={draft.minutes()} change={draft.setMinutes} />
      </Show>
      <Details
        purpose="alternatives"
        title={
          draft.invalid()
            ? t`Check tournament settings`
            : model.timed()
              ? t`Clock, game rules and start time`
              : t`Game rules and start time`
        }
        toggleTestId="tournament-settings"
      >
        <Section purpose="form">
          <Show when={model.timed()}>
            <ClockChoice choices={draft.choice} />
          </Show>
          <TournamentOptions choice={draft.rules} />
          <StartDelay choice={draft.start} />
        </Section>
      </Details>
    </Section>
  );
}

function mayCreate(model: SetupModel, actions: Actions): boolean {
  return actions.host() && model.available();
}

/** Opens registration with the choices of {@link CreateTournament}. */
export function CreateTournamentStep(props: {
  model: SetupModel;
  draft: TournamentDraft;
  actions: Actions;
}) {
  return (
    <Show when={mayCreate(props.model, props.actions)}>
      <PreparationStep task="opening">
        <Action
          purpose="primary"
          scope="step"
          task="create"
          label={t`Create tournament`}
          dataSet={{ testid: 'tournament-create' }}
          disabled={props.actions.disabled('create') || props.draft.invalid()}
          run={props.draft.create}
        />
      </PreparationStep>
    </Show>
  );
}

export function CreateTournament(props: {
  model: SetupModel;
  draft: TournamentDraft;
  actions: Actions;
  modeControl?: (() => JSX.Element) | undefined;
}) {
  return (
    <Show
      when={mayCreate(props.model, props.actions)}
      fallback={
        <Section purpose="description">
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
        draft={props.draft}
        modeControl={props.modeControl}
      />
    </Show>
  );
}
