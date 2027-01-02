import { Trans } from '@platform/lingui-solid-client/macro';
import type { JSX } from '@solidjs/web';
import { type PlayScreenProps, WiredPlayScreen } from './game-session-screen';

/** Play Bots in a space: the other seats are bots. */
export function PlayBotsScreen(props: PlayScreenProps): JSX.Element {
  return (
    <WiredPlayScreen
      gameId={props.gameId}
      onBack={props.onBack}
      title={props.title}
      presets={props.presets}
      onHistory={props.onHistory}
      onBackFromBoard={props.onBackFromBoard}
      mode="vs-bot"
      fallbackTitle={<Trans>Play against bots</Trans>}
    />
  );
}
