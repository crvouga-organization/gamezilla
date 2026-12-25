import {
  SpaceExampleFrame,
  type SpaceExampleSpies,
  spaceExampleChrome,
} from '@product/space-ui-client/fixtures/space-example-frame';
import type { SpaceStoryViewpoint } from '@product/space-ui-client/fixtures/space-story-viewpoint';
import { SpaceInGameTemplate } from '@product/space-ui-client/space-in-game-template';
import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';
import {
  spaceChessGame,
  spaceChessPeople,
} from './space-chess-fixture.example';

export type SpaceInGameChessExampleProps = SpaceExampleSpies & {
  viewpoint: SpaceStoryViewpoint;
  onGameAction: (id: string) => void;
};

export default function SpaceInGameChessExample(
  props: SpaceInGameChessExampleProps
): JSX.Element {
  const game = createMemo(() =>
    spaceChessGame(props.viewpoint.seat, (id) => props.onGameAction(id))
  );
  return (
    <SpaceExampleFrame viewpoint={props.viewpoint}>
      <SpaceInGameTemplate
        {...spaceExampleChrome(props)}
        game={game()}
        can={props.viewpoint.can}
        people={spaceChessPeople(props.viewpoint.seat)}
      />
    </SpaceExampleFrame>
  );
}
