import type { JSX } from '@solidjs/web';
import { AccountAutomationBadge } from './account-automation-badge';
import { useProfileColumn } from './use-profile-column';

/**
 * Read the server-controlled classification from the profile already
 * synced by the screen that displays this label.
 */
export function AccountAutomationLabel(props: {
  profileId: string;
}): JSX.Element {
  const kind = useProfileColumn(() => props.profileId, 'accountKind');
  return (
    <AccountAutomationBadge
      profileId={props.profileId}
      isBot={!kind.isLoading() && kind.value() === 'synthetic'}
    />
  );
}
