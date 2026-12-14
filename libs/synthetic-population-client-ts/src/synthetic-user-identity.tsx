import { AccountAutomationBadge } from '@libs/profile-client-ts/account-automation-badge';
import { DeviceAvatar } from '@libs/profile-client-ts/device-avatar';
import { parseAvatarConfig } from '@libs/profile-shared-ts/avatar-config';
import type { SyntheticUserDetail } from '@libs/synthetic-population-shared-ts/population-views';
import { Heading, Phrase } from '@pkgs/ui-semantic-client-ts/semantic-content';
import type { PortraitPurpose } from '@pkgs/ui-semantic-client-ts/semantic-identity';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';

import { Status } from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { AvailabilityBadge, useActivityLabel } from './synthetic-user-labels';

/** The face beside a Synthetic User's name: its persona's avatar. */
export function SyntheticUserAvatar(props: {
  user: Pick<SyntheticUserDetail, 'id' | 'username' | 'persona'>;
  purpose: PortraitPurpose;
}): JSX.Element {
  return (
    <DeviceAvatar
      avatarConfig={parseAvatarConfig(props.user.persona?.avatar ?? null)}
      seedFallback={props.user.id}
      name={props.user.username}
      purpose={props.purpose}
    />
  );
}

/**
 * Who a Synthetic User is, at the top of its control panel: its name with
 * the Bot tag every synthetic account carries, then whether it is paused,
 * what it is doing and where, each its own tag.
 */
export function SyntheticUserIdentity(props: {
  user: SyntheticUserDetail;
}): JSX.Element {
  const activity = useActivityLabel();
  return (
    <>
      <Section purpose="identity">
        <Heading purpose="topic">
          <Phrase purpose="name">{props.user.username}</Phrase>
        </Heading>
        <AccountAutomationBadge
          profileId={props.user.account_id ?? props.user.id}
          isBot
        />
      </Section>
      <Section purpose="tools">
        <AvailabilityBadge paused={props.user.paused} />
        <Status
          subject="participant"
          label={activity(props.user.activity)}
          meaning="neutral"
        />
        <Status
          subject="participant"
          label={props.user.region}
          meaning="neutral"
        />
      </Section>
    </>
  );
}
