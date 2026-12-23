import { useDenialView } from '@product/permissions-client/denial-surface';
import type { Decision } from '@platform/permissions-shared/decision';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import type { JSX } from '@solidjs/web';
import { MultiplayerLinkScreenView } from './multiplayer-link-screen-view';
import { useMultiplayerLinkOpening } from './use-multiplayer-link-opening';

const ALLOWED: Decision = { allowed: true, policyVersion: '' };

/** `/multiplayer/:gameId`: wires `MultiplayerLinkScreenView` to opening the link. */
export function MultiplayerLinkScreen(props: { gameId: string }): JSX.Element {
  const router = useRouter();
  const link = useMultiplayerLinkOpening(props.gameId);
  const limited = (): Decision | null => {
    const current = link.opening();
    return current.kind === 'spaceLimited' ? current.decision : null;
  };
  const denial = useDenialView({
    get decision() {
      return limited() ?? ALLOWED;
    },
  });
  return (
    <MultiplayerLinkScreenView
      status={
        limited() !== null
          ? 'limited'
          : link.opening().kind === 'failed'
            ? 'failed'
            : 'opening'
      }
      denial={limited() === null ? undefined : denial()}
      onRetry={link.retry}
      onGoToSpaces={() => router.replace('/')}
    />
  );
}
