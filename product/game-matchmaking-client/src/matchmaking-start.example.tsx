import { GameSubject } from '@platform/game-ui-client/game-subject';
import { games } from '@platform/game-ui-client/testing/examples/game-ids';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';
import type { MatchmakingScreenViewProps } from './matchmaking-screen-view';
import {
  STORY_GAME,
  StoryAnnouncement,
  StoryPlaces,
  StoryStage,
  storyMoves,
} from './matchmaking-screen-view.example';

export function MatchmakingStartExample(props: {
  match: MatchmakingScreenViewProps;
}): JSX.Element {
  const [paired, setPaired] = createSignal(false);
  const [moves, setMoves] = createSignal<readonly number[]>([]);
  const ownTurn = () => moves().length === 0;
  return (
    <GameSubject gameId={games.connectFour}>
      <StoryPlaces
        match={props.match}
        stage={paired() ? 'playing' : 'idle'}
        onFind={async (control) => {
          await props.match.onFind(control);
          setPaired(true);
        }}
        game={
          paired()
            ? {
                ...STORY_GAME,
                leave: 'abort',
                moves: storyMoves(moves().length, moves()),
              }
            : null
        }
        board={(stage) => (
          <StoryStage
            preparation={stage.setup}
            feedback={stage.feedback}
            moves={moves()}
            active={ownTurn()}
            onDrop={(column) => setMoves([column])}
          />
        )}
        status={
          <StoryAnnouncement
            actor={ownTurn() ? 'viewer' : 'opponent'}
            title={ownTurn() ? 'Your turn.' : 'Bob to move.'}
          />
        }
      />
    </GameSubject>
  );
}
