import { useLingui } from '@platform/lingui-solid-client/macro';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { DinosaurPet } from '@platform/ui-semantic-client/semantic-portrait';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Status } from '@platform/ui-semantic-client/semantic-status';
import { useModeration } from '@product/moderation-client/moderation-context';
import { usernameText } from '@product/moderation-shared/display';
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
    pet: view.pet?.shared ? view.pet : null,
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
  readonly owner?: boolean;
  readonly children: JSX.Element;
}): JSX.Element {
  const { t } = useLingui();
  const moderation = useModeration();
  const name = () =>
    usernameText(moderation(), props.preferences.pet?.name, 'dinosaur');
  return (
    <Section
      purpose="sequence"
      dataSet={{
        testid: 'profile-appearance',
        kind: props.preferences.pet?.look.species ?? 'rex',
      }}
    >
      {props.children}
      <Show when={props.preferences.showBadge}>
        <ProfileBadge />
      </Show>
      <Show when={props.preferences.pet}>
        {(pet) => (
          <Section purpose="identity">
            <Show when={!props.owner}>
              <DinosaurPet
                compact
                look={pet().look}
                accessibleName={t`Pet ${name()}`}
                testId="profile-pet"
              />
            </Show>
            <Narrative purpose="annotation">{name()}</Narrative>
          </Section>
        )}
      </Show>
    </Section>
  );
}
