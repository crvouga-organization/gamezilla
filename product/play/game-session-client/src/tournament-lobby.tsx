import { t } from '@lingui/core/macro';
import type { Tournament } from '@product/game-session-shared/space-tournament';
import { TournamentSetup } from '@product/game-ui-client/game-menu-screen';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { RegistrationStep } from './tournament-registration';
import { formatName } from './tournament-rules';
import {
  CreateTournament,
  CreateTournamentStep,
  type SetupModel,
  useTournamentDraft,
} from './tournament-setup';
import type { Actions } from './use-tournament-actions';

type LobbyModel = SetupModel & {
  readonly entry: () => Tournament | undefined;
  readonly cancellation: { readonly open: () => boolean };
  readonly name: (game: string) => string;
  readonly size: () => { readonly min: number; readonly max: number };
};

function players(size: { readonly min: number; readonly max: number }) {
  return size.min === size.max
    ? t`${size.min} players`
    : t`${size.min}–${size.max} players`;
}

/** A tournament before its first game: opening it, then waiting for its players. */
export function TournamentLobby(props: {
  model: LobbyModel;
  actions: Actions;
  me: string;
  rules: JSX.Element;
  modeControl?: (() => JSX.Element) | undefined;
  /** What the tournament shows, around the form that opens it. */
  children: (setup: () => JSX.Element) => JSX.Element;
}) {
  const { model, actions } = props;
  const draft = useTournamentDraft(model, actions);
  return (
    <TournamentSetup
      gameId={model.game()}
      title={model.name(model.game())}
      format={
        <>
          {formatName(model.selected())} · {players(model.size())}
        </>
      }
      help={props.rules}
      next={
        <Show
          when={model.entry()}
          fallback={
            <CreateTournamentStep
              model={model}
              draft={draft}
              actions={actions}
            />
          }
        >
          {(entry) => (
            <Show when={entry().limit === null}>
              <RegistrationStep
                entry={entry()}
                actions={actions}
                me={props.me}
                cancelling={model.cancellation.open()}
              />
            </Show>
          )}
        </Show>
      }
    >
      {props.children(() => (
        <CreateTournament
          model={model}
          draft={draft}
          actions={actions}
          modeControl={props.modeControl}
        />
      ))}
    </TournamentSetup>
  );
}
