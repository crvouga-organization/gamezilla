import type { JSX } from '@solidjs/web';
import { ConnectFourStoryBoard } from './connect-four-story-board.example';

const COLUMNS = 7;

export function StorySetupBoard(props: {
  readonly placed: number;
  readonly locked: boolean;
}): JSX.Element {
  return (
    <ConnectFourStoryBoard
      moves={Array.from({ length: props.placed }, (_, at) => at % COLUMNS)}
      interactive={!props.locked}
    />
  );
}
