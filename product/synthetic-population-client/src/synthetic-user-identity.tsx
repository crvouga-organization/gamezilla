import { AccountAutomationBadge } from '@product/profile-client/account-automation-badge';
import { DeviceAvatar } from '@product/profile-client/device-avatar';
import { parseAvatarConfig } from '@product/profile-shared/avatar-config';
import type { SyntheticUserDetail } from '@product/synthetic-population-shared/population-views';
import { Heading, Phrase } from '@platform/ui-semantic-client/semantic-content';
import type { PortraitPurpose } from '@platform/ui-semantic-client/semantic-identity';
import { Section } from '@platform/ui-semantic-client/semantic-section';

import { Status } from '@platform/ui-semantic-client/semantic-status';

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
