import { ThemeBanner } from '@platform/ui-semantic-client/semantic-identity';
import { Status } from '@platform/ui-semantic-client/semantic-status';
import { useMembershipName } from '@product/permissions-client/unlock-copy';
import {
  DEFAULT_PROFILE_APPEARANCE,
  type ProfileAppearance,
} from '@product/profile-shared/profile-appearance';
import type { UserProfileViewResult } from '@product/profile-shared/social-result-queries';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

export function visibleAppearance(
  view: UserProfileViewResult | null | undefined
): ProfileAppearance {
  if (!view?.canViewProfile) return DEFAULT_PROFILE_APPEARANCE;
  return {
    showMembershipBadge: view.showMembershipBadge === true,
    profileTheme: view.profileTheme ?? 'default',
  };
}

export function MembershipBadge(): JSX.Element {
  const name = useMembershipName();
  return (
    <Status
      subject="identity"
      meaning="membership"
      label={name()}
      dataSet={{ testid: 'profile-membership-badge' }}
    />
  );
}

export function ProfileAppearanceCard(props: {
  readonly preferences: ProfileAppearance;
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <ThemeBanner
      palette={props.preferences.profileTheme}
      testId="profile-appearance"
    >
      {props.children}
      <Show when={props.preferences.showMembershipBadge}>
        <MembershipBadge />
      </Show>
    </ThemeBanner>
  );
}
