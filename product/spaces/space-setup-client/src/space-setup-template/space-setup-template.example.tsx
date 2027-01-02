import { SpaceSetupTemplate } from '@product/space-setup-client/space-setup-template';
import {
  SpaceExampleFrame,
  type SpaceExampleSpies,
  spaceExampleChrome,
} from '@product/space-ui-client/fixtures/space-example-frame';
import {
  type SpaceExampleGameKey,
  spaceExampleBots,
  spaceExampleGame,
} from '@product/space-ui-client/fixtures/space-example-games';
import {
  SPACE_EXAMPLE_HOST_NAME,
  spaceExamplePeople,
} from '@product/space-ui-client/fixtures/space-example-people';
import type { SpaceStoryViewpoint } from '@product/space-ui-client/fixtures/space-story-viewpoint';
import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';

export type SpaceSetupTemplateExampleProps = SpaceExampleSpies & {
  game: SpaceExampleGameKey;
  viewpoint: SpaceStoryViewpoint;
  ready: boolean;
  onReadyChange: (ready: boolean) => void;
  onStart: () => void;
  onChangeGame: () => void;
  onGameAction: (id: string) => void;
};

export default function SpaceSetupTemplateExample(
  props: SpaceSetupTemplateExampleProps
): JSX.Element {
  const game = createMemo(() =>
    spaceExampleGame(props.game, props.viewpoint.seat, (id) =>
      props.onGameAction(id)
    )
  );
  const people = () =>
    spaceExamplePeople({
      role: props.viewpoint.seat,
      phase: 'settingUp',
      bots: spaceExampleBots(props.game),
      ready: props.ready,
    });
  return (
    <SpaceExampleFrame viewpoint={props.viewpoint}>
      <SpaceSetupTemplate
        {...spaceExampleChrome(props)}
        game={game()}
        can={props.viewpoint.can}
        hostName={SPACE_EXAMPLE_HOST_NAME}
        people={people()}
        onReadyChange={(ready) => props.onReadyChange(ready)}
        onStart={() => props.onStart()}
        canStart={props.ready}
        startNote={
          props.ready ? 'Everyone is ready.' : 'Waiting for ana to be ready.'
        }
        onChangeGame={() => props.onChangeGame()}
      />
    </SpaceExampleFrame>
  );
}
