import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { useOutcome } from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  PreferenceToggle,
} from '@platform/ui-semantic-client/semantic-collection';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import { PreferenceSelection } from '@platform/ui-semantic-client/semantic-selection';
import { Loading } from '@platform/ui-semantic-client/semantic-state';
import type {
  FriendRequestPolicy,
  LocationVisibilityLevel,
  SocialPrivacySettings,
  SpaceInvitePolicy,
  VisibilityLevel,
} from '@product/profile-shared/social-types';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { AccountPrivacyEntry } from './account-privacy-entry';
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
      title={t`Location detail`}
      description={t`How much of your location your profile shows. Nobody sees your exact location.`}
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
    <Collection scope="topic" title={<Trans>Your account</Trans>}>
      <PreferenceToggle
        title={t`Private account`}
        description={t`Only your friends can see your profile details, activity, friends list, matches and stats.`}
        value={props.settings.accountPrivate}
        change={(accountPrivate) => props.onPatch({ accountPrivate })}
        switchDataSet={{ testid: 'privacy-private-account' }}
      />
      <PreferenceToggle
        title={t`Discoverable in search`}
        description={t`People who are not your friends can find you in search.`}
        value={props.settings.discoverableInSearch}
        change={(discoverableInSearch) =>
          props.onPatch({ discoverableInSearch })
        }
        switchDataSet={{ testid: 'privacy-discoverable-search' }}
      />
      <PreferenceToggle
        title={t`Appear in friend recommendations`}
        description={t`Your profile is suggested to friends of friends and nearby players.`}
        value={props.settings.discoverableInRecommendations}
        change={(discoverableInRecommendations) =>
          props.onPatch({ discoverableInRecommendations })
        }
        switchDataSet={{ testid: 'privacy-discoverable-recs' }}
      />
    </Collection>
  );
}

type VisibilityGroupProps = {
  readonly settings: SocialPrivacySettings;
  readonly onPatch: (partial: Partial<SocialPrivacySettings>) => void;
};

function useVisibilitySetter(props: VisibilityGroupProps) {
  return <K extends keyof SocialPrivacySettings>(k: K) =>
    (v: SocialPrivacySettings[K]) =>
      props.onPatch({ [k]: v });
}

function PlayRecordVisibility(props: VisibilityGroupProps): JSX.Element {
  const { t } = useLingui();
  const s = () => props.settings;
  const set = useVisibilitySetter(props);
  return (
    <>
      <VisibilityRow
        title={t`Match history`}
        description={t`Who sees your finished matches`}
        value={s().matchesVisibility}
        change={set('matchesVisibility')}
      />
      <VisibilityRow
        title={t`Stats & leaderboards`}
        description={t`Who sees your win rate, totals and standings`}
        value={s().statsVisibility}
        change={set('statsVisibility')}
      />
      <VisibilityRow
        title={t`Live spaces & online status`}
        description={t`Who can see you online and watch your live matches. Choose Nobody to turn off watching.`}
        value={s().presenceVisibility}
        change={set('presenceVisibility')}
      />
    </>
  );
}

function ProfileVisibility(props: VisibilityGroupProps): JSX.Element {
  const { t } = useLingui();
  const s = () => props.settings;
  const set = useVisibilitySetter(props);
  return (
    <Collection
      scope="topic"
      title={<Trans>What people see</Trans>}
      summary={
        s().accountPrivate ? (
          <Trans>
            Your account is private, so anything set to Everyone is shown to
            your friends only.
          </Trans>
        ) : undefined
      }
    >
      <VisibilityRow
        title={t`Profile details`}
        description={t`Who sees your location, play style, badge and theme`}
        value={s().profileVisibility}
        change={set('profileVisibility')}
      />
      <LocationVisibilityRow
        value={s().locationVisibility}
        change={set('locationVisibility')}
      />
      <VisibilityRow
        title={t`Activity feed`}
        description={t`Who sees your games and lessons in Friends and your activity on your profile`}
        value={s().activityVisibility}
        change={set('activityVisibility')}
      />
      <VisibilityRow
        title={t`Friends list`}
        description={t`Who sees the people you are friends with`}
        value={s().friendsVisibility}
        change={set('friendsVisibility')}
      />
      <PlayRecordVisibility settings={props.settings} onPatch={props.onPatch} />
    </Collection>
  );
}

function Interactions(props: {
  readonly settings: SocialPrivacySettings;
  readonly onPatch: (partial: Partial<SocialPrivacySettings>) => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Collection scope="topic" title={<Trans>Who can reach you</Trans>}>
      <PreferenceSelection<FriendRequestPolicy>
        title={t`Friend requests`}
        description={t`Who can send you a friend request`}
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
        description={t`Who can add or invite you to a space`}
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
  readonly loading?: boolean;
  readonly settings: SocialPrivacySettings;
  /** Saves one changed setting; the view tells its outcome in a toast. */
  readonly onPatch: (partial: Partial<SocialPrivacySettings>) => Promise<void>;
  readonly onOpenAccountPrivacy: (href: string) => void;
};

/**
 * Who may find the person, what each kind of visitor sees, and who may reach
 * them, each change saved at once and told in a toast (a failed one offers
 * Try again). A private account says how it narrows every "Everyone".
 */
export function SocialPrivacyScreenView(
  props: SocialPrivacyScreenViewProps
): JSX.Element {
  const { t } = useLingui();
  const report = useOutcome();
  const saved = () =>
    report({ result: 'completed', message: t`Privacy settings updated` });
  const failed = (retry?: () => void) =>
    report({
      result: 'failed',
      message: t`Couldn't update your privacy settings`,
      retry,
    });
  const patch = (partial: Partial<SocialPrivacySettings>) => {
    const again = () => void props.onPatch(partial).then(saved, () => failed());
    void props.onPatch(partial).then(saved, () => failed(again));
  };
  return (
    <Page
      purpose="settings"
      route="social-privacy"
      trail={[
        { name: <Trans>Profile</Trans>, href: '/profile' },
        { name: <Trans>Edit profile</Trans>, href: '/profile/edit' },
        { name: <Trans>Social privacy</Trans> },
      ]}
    >
      <Show
        when={!props.loading}
        fallback={
          <Loading
            scope="page"
            awaiting="list"
            caption={t`Loading your privacy settings…`}
          />
        }
      >
        <AccountDiscoverability settings={props.settings} onPatch={patch} />
        <ProfileVisibility settings={props.settings} onPatch={patch} />
        <Interactions settings={props.settings} onPatch={patch} />
        <Collection scope="topic" title={<Trans>Your data</Trans>}>
          <AccountPrivacyEntry navigate={props.onOpenAccountPrivacy} />
        </Collection>
      </Show>
    </Page>
  );
}

export function SocialPrivacyScreen(): JSX.Element {
  const router = useRouter();
  const { settings, isLoading, savePrivacy } = useOwnPrivacySettings();

  return (
    <SocialPrivacyScreenView
      loading={isLoading()}
      settings={settings()}
      onPatch={(partial) => savePrivacy({ ...settings(), ...partial })}
      onOpenAccountPrivacy={router.push}
    />
  );
}
