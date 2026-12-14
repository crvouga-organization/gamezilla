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
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import {
  Heading,
  Narrative,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { useRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import { Page } from '@pkgs/ui-semantic-client-ts/semantic-page';
import { Section, Task } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Selection } from '@pkgs/ui-semantic-client-ts/semantic-selection';
import { Subject } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { Setting } from '@pkgs/ui-semantic-client-ts/semantic-status';
import type { JSX } from '@solidjs/web';
import { useOwnPrivacySettings } from './use-social-profile';

function SelectRow(props: {
  readonly label: JSX.Element;
  readonly description: JSX.Element;
  readonly control: JSX.Element;
}): JSX.Element {
  return (
    <Section purpose="setting">
      <Section purpose="summary">
        <Narrative purpose="label">{props.label}</Narrative>
        <Narrative purpose="metadata">{props.description}</Narrative>
      </Section>
      {props.control}
    </Section>
  );
}

function VisibilityRow(props: {
  readonly label: string;
  readonly description: string;
  readonly value: VisibilityLevel;
  readonly onChange: (value: VisibilityLevel) => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <SelectRow
      label={props.label}
      description={props.description}
      control={
        <Selection<VisibilityLevel>
          purpose="answer"
          value={props.value}
          change={props.onChange}
          options={[
            { value: 'everyone', label: t`Everyone` },
            { value: 'friends', label: t`Friends only` },
            { value: 'nobody', label: t`Only me` },
          ]}
          accessibleName={props.label}
        />
      }
    />
  );
}

function ToggleRow(props: {
  readonly label: string;
  readonly description: string;
  readonly checked: boolean;
  readonly onChange: (next: boolean) => void;
  readonly testId?: string | undefined;
}): JSX.Element {
  return (
    <Section purpose="control">
      <Section purpose="summary">
        <Narrative purpose="label">{props.label}</Narrative>
        <Narrative purpose="metadata">{props.description}</Narrative>
      </Section>
      <Setting
        value={props.checked}
        change={props.onChange}
        accessibleName={props.label}
        dataSet={props.testId ? { testid: props.testId } : undefined}
      />
    </Section>
  );
}

function AccountDiscoverabilityCard(props: {
  readonly settings: SocialPrivacySettings;
  readonly onPatch: (partial: Partial<SocialPrivacySettings>) => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Task>
      <Section purpose="chapter">
        <Heading purpose="section">
          <Trans>Account & discoverability</Trans>
        </Heading>
        <ToggleRow
          label={t`Private account`}
          description={t`Only approved friends can see your bio, activity, friends list, matches, and stats.`}
          checked={props.settings.accountPrivate}
          onChange={(accountPrivate) => props.onPatch({ accountPrivate })}
          testId="privacy-private-account"
        />
        <ToggleRow
          label={t`Discoverable in search`}
          description={t`Allow people who are not yet friends to find you by username.`}
          checked={props.settings.discoverableInSearch}
          onChange={(discoverableInSearch) =>
            props.onPatch({ discoverableInSearch })
          }
          testId="privacy-discoverable-search"
        />
        <ToggleRow
          label={t`Appear in friend recommendations`}
          description={t`Allow the recommendation engine to suggest your profile to mutual friends and nearby players.`}
          checked={props.settings.discoverableInRecommendations}
          onChange={(discoverableInRecommendations) =>
            props.onPatch({ discoverableInRecommendations })
          }
          testId="privacy-discoverable-recs"
        />
      </Section>
    </Task>
  );
}

function LocationVisibilityRow(props: {
  readonly value: LocationVisibilityLevel;
  readonly onChange: (v: LocationVisibilityLevel) => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <SelectRow
      label={<Trans>Location visibility</Trans>}
      description={
        <Trans>
          Street address, postal code, and coordinates are always private.
        </Trans>
      }
      control={
        <Selection<LocationVisibilityLevel>
          purpose="answer"
          value={props.value}
          change={props.onChange}
          options={[
            { value: 'city', label: t`City, region & country` },
            { value: 'region', label: t`Region & country` },
            { value: 'country', label: t`Country only` },
            { value: 'nobody', label: t`Hidden` },
          ]}
          accessibleName={t`Location visibility`}
        />
      }
    />
  );
}

function ProfileVisibilityCard(props: {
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
    <Task>
      <Section purpose="chapter">
        <Heading purpose="section">
          <Trans>Profile & info visibility</Trans>
        </Heading>
        <VisibilityRow
          label={t`Profile details`}
          description={t`Location, timezone and play style`}
          value={s().profileVisibility}
          onChange={set('profileVisibility')}
        />
        <LocationVisibilityRow
          value={s().locationVisibility}
          onChange={set('locationVisibility')}
        />
        <VisibilityRow
          label={t`Activity feed`}
          description={t`Status updates, recent matches, and social milestones`}
          value={s().activityVisibility}
          onChange={set('activityVisibility')}
        />
        <VisibilityRow
          label={t`Friends list`}
          description={t`Who can view your list of friends`}
          value={s().friendsVisibility}
          onChange={set('friendsVisibility')}
        />
        <VisibilityRow
          label={t`Match history`}
          description={t`Recent finished matches on your profile`}
          value={s().matchesVisibility}
          onChange={set('matchesVisibility')}
        />
        <VisibilityRow
          label={t`Stats & leaderboards`}
          description={t`Win rate, totals, and opponent standings`}
          value={s().statsVisibility}
          onChange={set('statsVisibility')}
        />
        <VisibilityRow
          label={t`Live spaces & presence`}
          description={t`Show when you host or play in a space`}
          value={s().presenceVisibility}
          onChange={set('presenceVisibility')}
        />
      </Section>
    </Task>
  );
}

function InteractionsCard(props: {
  readonly settings: SocialPrivacySettings;
  readonly onPatch: (partial: Partial<SocialPrivacySettings>) => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Task>
      <Section purpose="chapter">
        <Heading purpose="section">
          <Trans>Interactions</Trans>
        </Heading>
        <SelectRow
          label={<Trans>Friend requests</Trans>}
          description={<Trans>Control who can send you a friend request</Trans>}
          control={
            <Selection<FriendRequestPolicy>
              purpose="answer"
              value={props.settings.friendRequestsPolicy}
              change={(friendRequestsPolicy) =>
                props.onPatch({ friendRequestsPolicy })
              }
              options={[
                { value: 'everyone', label: t`Everyone` },
                { value: 'friends_of_friends', label: t`Friends of friends` },
                { value: 'nobody', label: t`Nobody` },
              ]}
              accessibleName={t`Friend requests`}
            />
          }
        />
        <SelectRow
          label={<Trans>Space invites</Trans>}
          description={
            <Trans>Control who can add or invite you to a space</Trans>
          }
          control={
            <Selection<SpaceInvitePolicy>
              purpose="answer"
              value={props.settings.spaceInvitesPolicy}
              change={(spaceInvitesPolicy) =>
                props.onPatch({ spaceInvitesPolicy })
              }
              options={[
                { value: 'everyone', label: t`Everyone` },
                { value: 'friends', label: t`Friends only` },
                { value: 'nobody', label: t`Nobody` },
              ]}
              accessibleName={t`Space invites`}
            />
          }
        />
      </Section>
    </Task>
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
      purpose="profile"
      route="social-privacy"
      trail={[
        { name: <Trans>Profile</Trans>, href: '/profile' },
        { name: <Trans>Social privacy</Trans> },
      ]}
    >
      <Section purpose="directory">
        <AccountDiscoverabilityCard settings={props.settings} onPatch={patch} />
        <ProfileVisibilityCard settings={props.settings} onPatch={patch} />
        <InteractionsCard settings={props.settings} onPatch={patch} />
        <Collection scope="topic" title={<Trans>Account data</Trans>}>
          <Entry
            behavior="open"
            title={t`Personal data export & account deletion`}
            description={t`Download your personal data or permanently delete your account`}
            identity={<Subject subject="archive" />}
            run={props.onOpenAccountPrivacy}
          />
        </Collection>
      </Section>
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
