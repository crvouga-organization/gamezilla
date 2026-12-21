import type { JSX } from '@solidjs/web';
import { ConnectFourStoryBoard } from './connect-four-story-board.example';

const TRICK = [3, 2, 4, 1];

export function StoryRoundTable(): JSX.Element {
  return <ConnectFourStoryBoard moves={TRICK} />;
}
