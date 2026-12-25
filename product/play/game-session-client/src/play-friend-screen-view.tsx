import type { JSX } from '@solidjs/web';
import type { GameSessionScreenViewProps } from './game-session-screen-view';
import { SessionScreenView } from './session-screen-view';

/** Choose a game to play with another person, then play the resulting session. */
export function PlayFriendScreenView(
  props: GameSessionScreenViewProps
): JSX.Element {
  return <SessionScreenView session={props} mode="vs-human" />;
}
