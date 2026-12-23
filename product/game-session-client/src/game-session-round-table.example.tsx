import { useParticipant } from '@platform/game-ui-client/participants';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { JSX } from '@solidjs/web';
import { ConnectFourStoryBoard } from './connect-four-story-board.example';

export function StoryRoundTable(props: {
  readonly moves: readonly number[];
}): JSX.Element {
  const player = useParticipant();
  return (
    <Section purpose="workflow">
      {player?.('red').content}
      {player?.('black').content}
      <ConnectFourStoryBoard moves={props.moves} />
      {player?.('blue').content}
      {player?.('white').content}
    </Section>
  );
}
