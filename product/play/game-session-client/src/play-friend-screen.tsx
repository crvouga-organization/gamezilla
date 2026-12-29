import { Trans } from '@platform/lingui-solid-client/macro';
import { useServerNeed } from '@product/app-env-client/server-need';
import type { JSX } from '@solidjs/web';
import { type PlayScreenProps, WiredPlayScreen } from './game-session-screen';

/** Play a Friend in a space: people, invitations, and open seats. */
export function PlayFriendScreen(props: PlayScreenProps): JSX.Element {
  useServerNeed('play-together');
  return (
    <WiredPlayScreen
      gameId={props.gameId}
      onBack={props.onBack}
      title={props.title}
      onHistory={props.onHistory}
      onStandings={props.onStandings}
      onBackFromBoard={props.onBackFromBoard}
      mode="vs-human"
      fallbackTitle={<Trans>Play with friends</Trans>}
    />
  );
}
