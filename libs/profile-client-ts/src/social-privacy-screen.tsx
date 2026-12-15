import type {
  FriendRequestPolicy,
  LocationVisibilityLevel,
  SocialPrivacySettings,
  SpaceInvitePolicy,
  VisibilityLevel,
} from '@libs/profile-shared-ts/social-types';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { useOutcome } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Collection,
  Entry,
  PreferenceToggle,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { useRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import { Page } from '@pkgs/ui-semantic-client-ts/semantic-page';
import { PreferenceSelection } from '@pkgs/ui-semantic-client-ts/semantic-selection';
import { Subject } from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import { useOwnPrivacySettings } from './use-social-profile';

type VisibilityRowProps = Omit<
  Parameters<typeof PreferenceSelection<VisibilityLevel>>[0],
  'options'
>;

function VisibilityRow(props: VisibilityRowProps): JSX.Element {
  const { t } = useLingui();
  return (
    <PreferenceSelection<VisibilityLevel>
      title={props.title}
      description={props.description}
      value={props.value}
      change={props.change}
      options={[
        { value: 'everyone', label: t`Everyone` },
        { value: 'friends', label: t`Friends only` },
        { value: 'nobody', label: t`Only me` },
      ]}
    />
  );
}

function LocationVisibilityRow(props: {
  readonly value: LocationVisibilityLevel;
  readonly change: (value: LocationVisibilityLevel) => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <PreferenceSelection<LocationVisibilityLevel>
      title={t`Location visibility`}
      description={t`Street address, postal code, and coordinates are always private.`}
      value={props.value}
      change={props.change}
      options={[
        { value: 'city', label: t`City, region & country` },
        { value: 'region', label: t`Region & country` },
        { value: 'country', label: t`Country only` },
        { value: 'nobody', label: t`Hidden` },
      ]}
    />
  );
}

function AccountDiscoverability(props: {
  readonly settings: SocialPrivacySettings;
  readonly onPatch: (partial: Partial<SocialPrivacySettings>) => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Collection scope="topic" title={<Trans>Account & discoverability</Trans>}>
      <PreferenceToggle
        title={t`Private account`}
        description={t`Only approved friends can see your bio, activity, friends list, matches, and stats.`}
        value={props.settings.accountPrivate}
        change={(accountPrivate) => props.onPatch({ accountPrivate })}
        switchDataSet={{ testid: 'privacy-private-account' }}
      />
      <PreferenceToggle
        title={t`Discoverable in search`}
        description={t`Allow people who are not yet friends to find you by username.`}
        value={props.settings.discoverableInSearch}
        change={(discoverableInSearch) =>
          props.onPatch({ discoverableInSearch })
        }
        switchDataSet={{ testid: 'privacy-discoverable-search' }}
      />
      <PreferenceToggle
        title={t`Appear in friend recommendations`}
        description={t`Allow the recommendation engine to suggest your profile to mutual friends and nearby players.`}
        value={props.settings.discoverableInRecommendations}
        change={(discoverableInRecommendations) =>
          props.onPatch({ discoverableInRecommendations })
        }
        switchDataSet={{ testid: 'privacy-discoverable-recs' }}
      />
    </Collection>
  );
}

function ProfileVisibility(props: {
  readonly settings: SocialPrivacySettings;
  readonly onPatch: (partial: Partial<SocialPrivacySettings>) => void;
}): JSX.Element {
  const { t } = useLingui();
  const s = () => props.settings;
  const set =
    <K extends keyof SocialPrivacySettings>(k: K) =>
    (v: SocialPrivacySettings[K]) =>
      props.onPatch({ [k]: v });
  return (
    <Collection scope="topic" title={<Trans>Profile & info visibility</Trans>}>
      <VisibilityRow
        title={t`Profile details`}
        description={t`Location, timezone and play style`}
        value={s().profileVisibility}
        change={set('profileVisibility')}
      />
      <LocationVisibilityRow
        value={s().locationVisibility}
        change={set('locationVisibility')}
      />
      <VisibilityRow
        title={t`Activity feed`}
        description={t`Status updates, recent matches, and social milestones`}
        value={s().activityVisibility}
        change={set('activityVisibility')}
      />
      <VisibilityRow
        title={t`Friends list`}
        description={t`Who can view your list of friends`}
        value={s().friendsVisibility}
        change={set('friendsVisibility')}
      />
      <VisibilityRow
        title={t`Match history`}
        description={t`Recent finished matches on your profile`}
        value={s().matchesVisibility}
        change={set('matchesVisibility')}
      />
      <VisibilityRow
        title={t`Stats & leaderboards`}
        description={t`Win rate, totals, and opponent standings`}
        value={s().statsVisibility}
        change={set('statsVisibility')}
      />
      <VisibilityRow
        title={t`Live spaces & presence`}
        description={t`Show when you host or play in a space`}
        value={s().presenceVisibility}
        change={set('presenceVisibility')}
      />
    </Collection>
  );
}

function Interactions(props: {
  readonly settings: SocialPrivacySettings;
  readonly onPatch: (partial: Partial<SocialPrivacySettings>) => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Collection scope="topic" title={<Trans>Interactions</Trans>}>
      <PreferenceSelection<FriendRequestPolicy>
        title={t`Friend requests`}
        description={t`Control who can send you a friend request`}
        value={props.settings.friendRequestsPolicy}
        change={(friendRequestsPolicy) =>
          props.onPatch({ friendRequestsPolicy })
        }
        options={[
          { value: 'everyone', label: t`Everyone` },
          { value: 'friends_of_friends', label: t`Friends of friends` },
          { value: 'nobody', label: t`Nobody` },
        ]}
      />
      <PreferenceSelection<SpaceInvitePolicy>
        title={t`Space invites`}
        description={t`Control who can add or invite you to a space`}
        value={props.settings.spaceInvitesPolicy}
        change={(spaceInvitesPolicy) => props.onPatch({ spaceInvitesPolicy })}
        options={[
          { value: 'everyone', label: t`Everyone` },
          { value: 'friends', label: t`Friends only` },
          { value: 'nobody', label: t`Nobody` },
        ]}
      />
    </Collection>
  );
}

export type SocialPrivacyScreenViewProps = {
  readonly settings: SocialPrivacySettings;
  /** Saves one changed setting; the view tells its outcome in a toast. */
  readonly onPatch: (partial: Partial<SocialPrivacySettings>) => Promise<void>;
  readonly onOpenAccountPrivacy: () => void;
};

/**
 * Presentational view for configuring profile discoverability, activity
 * visibility, and invite privacy controls.
 */
export function SocialPrivacyScreenView(
  props: SocialPrivacyScreenViewProps
): JSX.Element {
  const { t } = useLingui();
  const report = useOutcome();
  const patch = (partial: Partial<SocialPrivacySettings>) => {
    void props.onPatch(partial).then(
      () =>
        report({ result: 'completed', message: t`Privacy settings updated` }),
      () =>
        report({
          result: 'failed',
          message: t`Couldn't update your privacy settings`,
        })
    );
  };
  return (
    <Page
      purpose="settings"
      route="social-privacy"
      trail={[
        { name: <Trans>Profile</Trans>, href: '/profile' },
        { name: <Trans>Social privacy</Trans> },
      ]}
    >
      <AccountDiscoverability settings={props.settings} onPatch={patch} />
      <ProfileVisibility settings={props.settings} onPatch={patch} />
      <Interactions settings={props.settings} onPatch={patch} />
      <Collection scope="topic" title={<Trans>Account data</Trans>}>
        <Entry
          behavior="open"
          title={t`Personal data export & account deletion`}
          description={t`Download your personal data or permanently delete your account`}
          identity={<Subject subject="archive" />}
          run={props.onOpenAccountPrivacy}
        />
      </Collection>
    </Page>
  );
}

export function SocialPrivacyScreen(): JSX.Element {
  const router = useRouter();
  const { settings, savePrivacy } = useOwnPrivacySettings();

  return (
    <SocialPrivacyScreenView
      settings={settings()}
      onPatch={(partial) => savePrivacy({ ...settings(), ...partial })}
      onOpenAccountPrivacy={() => router.push('/profile/privacy')}
    />
  );
}
