import type { JSX } from '@solidjs/web';
import type { GameSessionScreenViewProps } from './game-session-screen-view';
import { SessionScreenView } from './session-screen-view';

/** Choose a game and bot opponent, then play the resulting session. */
export function PlayBotsScreenView(
  props: GameSessionScreenViewProps
): JSX.Element {
  return <SessionScreenView session={props} mode="vs-bot" />;
}
