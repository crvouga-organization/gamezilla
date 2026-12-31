import { Plural, Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Activate } from '@platform/ui-semantic-client/semantic-action';
import {
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import {
  Related,
  Section,
} from '@platform/ui-semantic-client/semantic-section';
import { Status } from '@platform/ui-semantic-client/semantic-status';
import { useModeration } from '@product/moderation-client/moderation-context';
import { placeText } from '@product/moderation-shared/display';
import type { UserProfileViewResult } from '@product/profile-shared/social-result-queries';
import type { PlayStyle } from '@product/profile-shared/social-types';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import {
  ProfileAppearanceCard,
  visibleAppearance,
} from './profile-appearance-card';
import type { ProfileTabKey } from './social-profile-tabs-view';

export type ProfileTabChoice = {
  readonly active: ProfileTabKey;
  readonly choose: (tab: ProfileTabKey) => void;
};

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
  readonly tab: ProfileTabKey;
  readonly tabs: ProfileTabChoice | undefined;
}): JSX.Element {
  const isOpen = () => props.tabs?.active === props.tab;
  return (
    <Activate
      intent="inspect-statistic"
      selected={isOpen()}
      run={() => props.tabs?.choose(props.tab)}
    >
      <Section purpose="fact">
        <Narrative purpose="byline" meaning={isOpen() ? 'active' : 'inactive'}>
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

function RecordNotStarted(): JSX.Element {
  return (
    <Section purpose="results" testId="profile-record-not-started">
      <Section purpose="fact">
        <Phrase purpose="statistic">
          <Trans>No matches yet</Trans>
        </Phrase>
        <Narrative purpose="metadata">
          <Trans>Your record starts with your first match.</Trans>
        </Narrative>
      </Section>
    </Section>
  );
}

type StatTilesProps = {
  readonly view: UserProfileViewResult | null;
  readonly hideFriendsCount?: boolean | undefined;
  readonly tabs?: ProfileTabChoice | undefined;
};

function StatTileRow(props: StatTilesProps): JSX.Element {
  const friends = () =>
    props.hideFriendsCount === true ? null : (props.view?.friendsCount ?? null);
  const wins = () =>
    props.hideFriendsCount === true ? props.view?.winsCount : null;
  const winRate = () => profileWinRate(props.view);
  return (
    <Section purpose="results">
      <Related relationship="statistics">
        <Show when={friends() !== null}>
          <StatTile
            label={<Trans>Friends</Trans>}
            value={String(friends() ?? 0)}
            tab="friends"
            tabs={props.tabs}
          />
        </Show>
        <Show when={props.view?.matchesCount !== null}>
          <StatTile
            label={<Trans>Matches</Trans>}
            value={String(props.view?.matchesCount ?? NO_MATCHES_YET)}
            tab="matches"
            tabs={props.tabs}
          />
        </Show>
        <Show when={wins() !== null}>
          <StatTile
            label={<Trans>Wins</Trans>}
            value={String(wins() ?? NO_MATCHES_YET)}
            tab="stats"
            tabs={props.tabs}
          />
        </Show>
        <Show when={!props.view || winRate() !== null}>
          <StatTile
            label={<Trans>Win rate</Trans>}
            value={winRate() ?? NO_MATCHES_YET}
            tab="stats"
            tabs={props.tabs}
          />
        </Show>
      </Related>
    </Section>
  );
}

function ProfileStatTiles(props: StatTilesProps): JSX.Element {
  const hasFigures = () =>
    (props.hideFriendsCount !== true &&
      (props.view?.friendsCount ?? null) !== null) ||
    props.view?.matchesCount !== null ||
    profileWinRate(props.view) !== null;
  const ownRecordNotStarted = () =>
    props.hideFriendsCount === true && props.view?.matchesCount === 0;
  return (
    <Show when={hasFigures()}>
      <Show when={!ownRecordNotStarted()} fallback={<RecordNotStarted />}>
        <StatTileRow
          view={props.view}
          hideFriendsCount={props.hideFriendsCount}
          tabs={props.tabs}
        />
      </Show>
    </Show>
  );
}

type ProfileBioProps = {
  readonly view: UserProfileViewResult | null;
  readonly reserveStats?: boolean;
  readonly hideFriendsCount?: boolean | undefined;
  readonly tabs?: ProfileTabChoice | undefined;
};

/**
 * What a person shares about themselves (place and play style), then their
 * numbers as tiles that open the tab each counts. The person's own profile
 * names the record that has not started yet instead of counting zeros.
 */
export function ProfileBioFacts(props: ProfileBioProps): JSX.Element {
  return (
    <Show when={props.view || props.reserveStats}>
      <Section purpose="chapter">
        <Show
          when={props.view}
          fallback={
            <ProfileStatTiles
              view={null}
              hideFriendsCount={props.hideFriendsCount}
              tabs={props.tabs}
            />
          }
        >
          {(view) => (
            <>
              <ProfileAbout view={view()} />
              <ProfileStatTiles
                view={view()}
                hideFriendsCount={props.hideFriendsCount}
                tabs={props.tabs}
              />
            </>
          )}
        </Show>
      </Section>
    </Show>
  );
}

/** Another player's summary is the first card below their identity and friend actions. */
export function ProfileBioMetaView(props: ProfileBioProps): JSX.Element {
  return (
    <ProfileAppearanceCard preferences={visibleAppearance(props.view)}>
      <ProfileBioFacts
        view={props.view}
        reserveStats={props.reserveStats === true}
        hideFriendsCount={props.hideFriendsCount}
        tabs={props.tabs}
      />
    </ProfileAppearanceCard>
  );
}
