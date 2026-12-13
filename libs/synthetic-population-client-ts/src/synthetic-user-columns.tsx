import type { SyntheticPopulationDirectoryPage } from '@libs/synthetic-population-shared-ts/population-views';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import type { Schema } from '@pkgs/ui-records-client-ts/register';
import {
  Narrative,
  Phrase,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Status } from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { useGameName } from './game-names';
import { SyntheticUserAvatar } from './synthetic-user-identity';
import { AvailabilityBadge, useActivityLabel } from './synthetic-user-labels';
import { useSkillLabel } from './synthetic-user-persona';

export type DirectoryUser = SyntheticPopulationDirectoryPage['users'][number];

function UserCell(props: { user: DirectoryUser }): JSX.Element {
  return (
    <Section purpose="heading">
      <SyntheticUserAvatar user={props.user} purpose="candidate" />
      <Narrative purpose="record">{props.user.username}</Narrative>
    </Section>
  );
}

function StatusCell(props: { user: DirectoryUser }): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="tools">
      <AvailabilityBadge paused={props.user.paused} />
      <Show when={props.user.activity === 'recovering'}>
        <Status subject="participant" label={t`Recovering`} meaning="warning" />
      </Show>
    </Section>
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

export function useSyntheticUserColumns(): () => Schema<DirectoryUser> {
  const { t } = useLingui();
  const activity = useActivityLabel();
  const skill = useSkillLabel();
  return () => [
    {
      key: 'user',
      label: t`Synthetic User`,
      meaning: 'identity',
      describe: (user) => <UserCell user={user} />,
    },
    {
      key: 'status',
      label: t`Status`,
      meaning: 'status',
      describe: (user) => <StatusCell user={user} />,
    },
    {
      key: 'activity',
      label: t`Activity`,
      meaning: 'description',
      describe: (user) => activity(user.activity),
    },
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
    {
      key: 'worker',
      label: t`Worker`,
      meaning: 'reference',
      describe: (user) =>
        user.worker_id === null ? t`Unassigned` : user.worker_id.slice(0, 8),
    },
  ];
}
