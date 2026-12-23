import type { SyntheticPopulationDirectoryPage } from '@product/synthetic-population-shared/population-views';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import type { Detail, Schema } from '@platform/ui-records-client/register';
import {
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Status } from '@platform/ui-semantic-client/semantic-status';

import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { useGameName } from './game-names';
import { SyntheticUserAvatar } from './synthetic-user-identity';
import { shortId, useActivityLabel } from './synthetic-user-labels';
import { useSkillLabel } from './synthetic-user-persona';

export type DirectoryUser = SyntheticPopulationDirectoryPage['users'][number];

function isRecovering(user: DirectoryUser): boolean {
  return user.activity === 'recovering';
}

function UserCell(props: { user: DirectoryUser }): JSX.Element {
  return (
    <Section purpose="heading">
      <SyntheticUserAvatar user={props.user} purpose="candidate" />
      <Narrative purpose="record">{props.user.username}</Narrative>
    </Section>
  );
}

function PausedBadge(): JSX.Element {
  const { t } = useLingui();
  return <Status subject="participant" label={t`Paused`} meaning="warning" />;
}

function RecoveringBadge(): JSX.Element {
  const { t } = useLingui();
  return (
    <Status subject="participant" label={t`Recovering`} meaning="warning" />
  );
}

function DoingCell(props: { user: DirectoryUser }): JSX.Element {
  const activity = useActivityLabel();
  return (
    <Section purpose="tools">
      <Show
        when={isRecovering(props.user)}
        fallback={
          <Phrase purpose="citation">{activity(props.user.activity)}</Phrase>
        }
      >
        <RecoveringBadge />
      </Show>
      <Show when={props.user.paused}>
        <PausedBadge />
      </Show>
    </Section>
  );
}

function FailureCell(props: { user: DirectoryUser }): JSX.Element {
  return (
    <Show
      when={props.user.last_error}
      fallback={
        <Phrase purpose="metadata">
          <Trans>None</Trans>
        </Phrase>
      }
    >
      {(failure) => (
        <Narrative purpose="detail" meaning="failure">
          {failure()}
        </Narrative>
      )}
    </Show>
  );
}

function FavoriteGamesCell(props: { user: DirectoryUser }): JSX.Element {
  const gameName = useGameName();
  const games = () => props.user.persona?.favoriteGames ?? [];
  return (
    <Section purpose="tools" testId="synthetic-user-favorite-games">
      <For
        each={games()}
        fallback={
          <Phrase purpose="annotation">
            <Trans>None recorded</Trans>
          </Phrase>
        }
      >
        {(game) => (
          <Status
            subject="participant"
            label={gameName(game)}
            meaning="neutral"
          />
        )}
      </For>
    </Section>
  );
}

function PersonaLine(props: { user: DirectoryUser }): JSX.Element {
  const { t } = useLingui();
  const skill = useSkillLabel();
  const gameName = useGameName();
  return (
    <Narrative purpose="description">
      <Show
        when={props.user.persona}
        fallback={
          <Phrase purpose="citation" testId="synthetic-user-favorite-games">
            <Trans>Persona not recorded</Trans>
          </Phrase>
        }
      >
        {(persona) => (
          <>
            {skill(persona().skillLevel)}
            {' · '}
            <Phrase purpose="citation" testId="synthetic-user-favorite-games">
              {persona().favoriteGames.length === 0
                ? t`No favorite games`
                : persona().favoriteGames.map(gameName).join(', ')}
            </Phrase>
          </>
        )}
      </Show>
    </Narrative>
  );
}

function FailureLine(props: { user: DirectoryUser }): JSX.Element {
  const { t } = useLingui();
  return (
    <Show when={props.user.last_error}>
      {(failure) => {
        const message = failure();
        return (
          <Narrative purpose="description" meaning="failure">
            {t`Last failure: ${message}`}
          </Narrative>
        );
      }}
    </Show>
  );
}

/**
 * A Synthetic User on a phone, in four lines at most: its face and name
 * with a tag only when it is paused or recovering, what it is doing and
 * where, its persona, and its last failure when it has one.
 */
export function SyntheticUserBrief(props: {
  user: DirectoryUser;
}): JSX.Element {
  const activity = useActivityLabel();
  const region = () => props.user.persona?.homeRegion ?? props.user.region;
  return (
    <Section purpose="item">
      <SyntheticUserAvatar user={props.user} purpose="candidate" />
      <Section purpose="details">
        <Section purpose="attributes">
          <Narrative purpose="listing">
            <Phrase purpose="name">{props.user.username}</Phrase>
          </Narrative>
          <Show when={props.user.paused}>
            <PausedBadge />
          </Show>
          <Show when={isRecovering(props.user)}>
            <RecoveringBadge />
          </Show>
        </Section>
        <Narrative purpose="description">
          <Show when={!isRecovering(props.user)}>
            {activity(props.user.activity)}
            {' · '}
          </Show>
          {region()}
        </Narrative>
        <PersonaLine user={props.user} />
        <FailureLine user={props.user} />
      </Section>
    </Section>
  );
}

function usePersonaColumns(): () => readonly Detail<DirectoryUser>[] {
  const { t } = useLingui();
  const skill = useSkillLabel();
  return () => [
    {
      key: 'skill',
      label: t`Skill level`,
      meaning: 'description',
      describe: (user) =>
        user.persona === null
          ? t`Not recorded`
          : skill(user.persona.skillLevel),
    },
    {
      key: 'region',
      label: t`Home region`,
      meaning: 'description',
      describe: (user) => user.persona?.homeRegion ?? user.region,
    },
    {
      key: 'games',
      label: t`Favorite games`,
      meaning: 'description',
      describe: (user) => <FavoriteGamesCell user={user} />,
    },
  ];
}

export function useSyntheticUserColumns(): () => Schema<DirectoryUser> {
  const { t } = useLingui();
  const persona = usePersonaColumns();
  return () => [
    {
      key: 'user',
      label: t`Synthetic User`,
      meaning: 'identity',
      describe: (user) => <UserCell user={user} />,
    },
    {
      key: 'doing',
      label: t`Doing`,
      meaning: 'description',
      describe: (user) => <DoingCell user={user} />,
    },
    {
      key: 'failure',
      label: t`Last failure`,
      meaning: 'description',
      describe: (user) => <FailureCell user={user} />,
    },
    ...persona(),
    {
      key: 'worker',
      label: t`Worker`,
      meaning: 'reference',
      describe: (user) =>
        user.worker_id === null ? t`Unassigned` : shortId(user.worker_id),
    },
  ];
}
