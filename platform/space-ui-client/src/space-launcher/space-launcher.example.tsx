import {
  SpaceLauncher,
  type SpaceLauncherAction,
  type SpaceLauncherGame,
} from '@platform/space-ui-client/space-launcher';
import { SpaceStageTemplate } from '@platform/space-ui-client/space-stage-template';
import type { JSX } from '@solidjs/web';
import { SPACE_EXAMPLE_LAUNCHER_GAMES } from '../../storybook/fixtures/launcher-games';
import {
  SpaceExampleFrame,
  type SpaceExampleSpies,
  spaceExampleChrome,
} from '../../storybook/fixtures/space-example-frame';
import {
  SPACE_EXAMPLE_HOST_NAME,
  spaceExamplePeople,
} from '../../storybook/fixtures/space-example-people';
import type {
  SpaceStorySeat,
  SpaceStoryViewpoint,
} from '../../storybook/fixtures/space-story-viewpoint';

export { SPACE_EXAMPLE_LAUNCHER_GAMES };

function withSuggestion(role: SpaceStorySeat): readonly SpaceLauncherGame[] {
  if (role === 'guest') return SPACE_EXAMPLE_LAUNCHER_GAMES;
  return SPACE_EXAMPLE_LAUNCHER_GAMES.map((game) =>
    game.key === 'pong'
      ? { ...game, suggestedBy: { name: 'ana', you: false } }
      : game
  );
}

export const SPACE_EXAMPLE_QUICK_ACTIONS: readonly SpaceLauncherAction[] = [
  {
    key: 'chess:puzzle',
    gameKey: 'chess',
    screen: 'puzzle',
    title: 'Chess',
    caption: 'Rated puzzles',
  },
  {
    key: 'chess:matchmaking',
    gameKey: 'chess',
    screen: 'matchmaking',
    title: 'Chess',
    caption: 'Find a match',
  },
  {
    key: 'light-cycles:matchmaking',
    gameKey: 'light-cycles',
    screen: 'matchmaking',
    title: 'Light Cycles',
    caption: 'Find a match',
  },
];

export type SpaceLauncherExampleProps = SpaceExampleSpies & {
  viewpoint: SpaceStoryViewpoint;
  onChoose: (key: string) => void;
  onAction?: ((action: SpaceLauncherAction) => void) | undefined;
  onSuggest?: ((key: string) => void) | undefined;
};

export default function SpaceLauncherExample(
  props: SpaceLauncherExampleProps
): JSX.Element {
  const people = () =>
    spaceExamplePeople({ role: props.viewpoint.seat, phase: 'choosing' });
  return (
    <SpaceExampleFrame viewpoint={props.viewpoint}>
      <SpaceStageTemplate {...spaceExampleChrome(props)}>
        <SpaceLauncher
          can={props.viewpoint.can}
          hostName={SPACE_EXAMPLE_HOST_NAME}
          present={people().length}
          people={people().map((person) => ({
            id: person.id,
            name: person.name,
            you: person.you,
            host: person.host,
            active: person.status !== 'away',
          }))}
          onMembers={props.onMembers}
          games={withSuggestion(props.viewpoint.seat)}
          quickActions={SPACE_EXAMPLE_QUICK_ACTIONS}
          lookingAt={undefined}
          onChoose={(key) => props.onChoose(key)}
          onAction={props.onAction}
          onSuggest={props.onSuggest}
        />
      </SpaceStageTemplate>
    </SpaceExampleFrame>
  );
}
