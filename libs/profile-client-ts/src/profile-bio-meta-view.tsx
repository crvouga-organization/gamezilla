import { useModeration } from '@libs/moderation-client-ts/moderation-context';
import { placeText } from '@libs/moderation-shared-ts/display';
import type { UserProfileViewResult } from '@libs/profile-shared-ts/social-result-queries';
import type { PlayStyle } from '@libs/profile-shared-ts/social-types';
import { Plural, Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Activate } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Narrative,
  Phrase,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Related, Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Status } from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

export type ProfileStatTab = 'friends' | 'matches' | 'stats';

function PlayStyleBadge(props: { readonly playStyle: PlayStyle }): JSX.Element {
  const { t } = useLingui();
  const label = () => {
    if (props.playStyle === 'competitive') return t`Competitive`;
    if (props.playStyle === 'social') return t`Social`;
    if (props.playStyle === 'learner') return t`Learner`;
    return t`Casual`;
  };
  return <Status label={label()} meaning="preference" />;
}

function hasTags(view: UserProfileViewResult): boolean {
  return (
    view.isPrivateAccount ||
    view.locationLabel !== null ||
    view.distanceKm !== null ||
    view.playStyle !== null
  );
}

function ProfileTags(props: {
  readonly view: UserProfileViewResult;
}): JSX.Element {
  const { t } = useLingui();
  const moderation = useModeration();
  const location = () =>
    placeText(moderation(), props.view.locationLabel, props.view.userId);
  return (
    <Section purpose="attributes">
      <Show when={props.view.isPrivateAccount}>
        <Status
          label={t`Private account`}
          meaning="neutral"
          signal="restricted"
        />
      </Show>
      <Show when={location()}>
        {(loc) => <Status label={loc()} meaning="neutral" signal="exploring" />}
      </Show>
      <Show when={props.view.distanceKm !== null}>
        <Status
          label={t`${String(props.view.distanceKm ?? 0)} km away`}
          meaning="info"
        />
      </Show>
      <Show when={props.view.playStyle}>
        {(playStyle) => <PlayStyleBadge playStyle={playStyle()} />}
      </Show>
    </Section>
  );
}

function ProfileAbout(props: {
  readonly view: UserProfileViewResult;
}): JSX.Element {
  return (
    <Show when={hasTags(props.view) || props.view.mutualFriendsCount > 0}>
      <Section purpose="progress">
        <Show when={hasTags(props.view)}>
          <ProfileTags view={props.view} />
        </Show>
        <Show when={props.view.mutualFriendsCount > 0}>
          <Narrative purpose="metadata">
            <Plural
              value={props.view.mutualFriendsCount}
              one="# mutual friend"
              other="# mutual friends"
            />
          </Narrative>
        </Show>
      </Section>
    </Show>
  );
}

function StatTile(props: {
  readonly label: JSX.Element;
  readonly value: string;
  readonly onPress: () => void;
}): JSX.Element {
  return (
    <Activate intent="inspect-statistic" run={props.onPress}>
      <Section purpose="fact">
        <Narrative purpose="byline" meaning="inactive">
          {props.label}
        </Narrative>
        <Phrase purpose="statistic">{props.value}</Phrase>
      </Section>
    </Activate>
  );
}

export const NO_MATCHES_YET = '—';

export function profileWinRate(
  view: UserProfileViewResult | null
): string | null {
  if (!view) return null;
  const { matchesCount, winsCount } = view;
  if (matchesCount === null || winsCount === null) return null;
  if (matchesCount === 0) return NO_MATCHES_YET;
  return `${String(Math.round((winsCount / matchesCount) * 100))}%`;
}

function ProfileStatTiles(props: {
  readonly view: UserProfileViewResult | null;
  readonly hideFriendsCount?: boolean | undefined;
  readonly onSelectTab?: ((tab: ProfileStatTab) => void) | undefined;
}): JSX.Element {
  const friends = () =>
    props.hideFriendsCount === true ? null : (props.view?.friendsCount ?? null);
  const wins = () =>
    props.hideFriendsCount === true ? props.view?.winsCount : null;
  const winRate = () => profileWinRate(props.view);
  return (
    <Show
      when={
        friends() !== null ||
        props.view?.matchesCount !== null ||
        winRate() !== null
      }
    >
      <Section purpose="results">
        <Related relationship="statistics">
          <Show when={friends() !== null}>
            <StatTile
              label={<Trans>Friends</Trans>}
              value={String(friends() ?? 0)}
              onPress={() => props.onSelectTab?.('friends')}
            />
          </Show>
          <Show when={props.view?.matchesCount !== null}>
            <StatTile
              label={<Trans>Matches</Trans>}
              value={String(props.view?.matchesCount ?? NO_MATCHES_YET)}
              onPress={() => props.onSelectTab?.('matches')}
            />
          </Show>
          <Show when={wins() !== null}>
            <StatTile
              label={<Trans>Wins</Trans>}
              value={String(wins() ?? NO_MATCHES_YET)}
              onPress={() => props.onSelectTab?.('stats')}
            />
          </Show>
          <Show when={!props.view || winRate() !== null}>
            <StatTile
              label={<Trans>Win rate</Trans>}
              value={winRate() ?? NO_MATCHES_YET}
              onPress={() => props.onSelectTab?.('stats')}
            />
          </Show>
        </Related>
      </Section>
    </Show>
  );
}

/**
 * What a person shares about themselves (place and play style), then their
 * numbers as tiles that open the tab each counts.
 */
export function ProfileBioMetaView(props: {
  readonly view: UserProfileViewResult | null;
  readonly reserveStats?: boolean;
  readonly hideFriendsCount?: boolean | undefined;
  readonly onSelectTab?: ((tab: ProfileStatTab) => void) | undefined;
}): JSX.Element {
  return (
    <Show when={props.view || props.reserveStats}>
      <Section purpose="chapter">
        <Show
          when={props.view}
          fallback={
            <ProfileStatTiles
              view={null}
              hideFriendsCount={props.hideFriendsCount}
              onSelectTab={props.onSelectTab}
            />
          }
        >
          {(view) => (
            <>
              <ProfileAbout view={view()} />
              <ProfileStatTiles
                view={view()}
                hideFriendsCount={props.hideFriendsCount}
                onSelectTab={props.onSelectTab}
              />
            </>
          )}
        </Show>
      </Section>
    </Show>
  );
}
