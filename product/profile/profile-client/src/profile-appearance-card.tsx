import { ThemeBanner } from '@platform/ui-semantic-client/semantic-identity';
import { Status } from '@platform/ui-semantic-client/semantic-status';
import { useAccessContent } from '@product/permissions-client/access-content';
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
    showBadge: view.showBadge === true,
    profileTheme: view.profileTheme ?? 'default',
  };
}

export function ProfileBadge(): JSX.Element {
  const copy = useAccessContent();
  return (
    <Status
      subject="identity"
      meaning="badge"
      label={copy.badge}
      dataSet={{ testid: 'profile-badge' }}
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
      <Show when={props.preferences.showBadge}>
        <ProfileBadge />
      </Show>
    </ThemeBanner>
  );
}
