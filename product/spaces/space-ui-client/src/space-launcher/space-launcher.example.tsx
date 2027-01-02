import {
  SpaceLauncher,
  type SpaceLauncherMode,
} from '@product/space-ui-client/space-launcher';
import { SpaceStageTemplate } from '@product/space-ui-client/space-stage-template';
import type { JSX } from '@solidjs/web';
import {
  SpaceExampleFrame,
  type SpaceExampleSpies,
  spaceExampleChrome,
} from '../../storybook/fixtures/space-example-frame';
import { SPACE_EXAMPLE_HOST_NAME } from '../../storybook/fixtures/space-example-people';
import type { SpaceStoryViewpoint } from '../../storybook/fixtures/space-story-viewpoint';

const SPACE_EXAMPLE_LAUNCHER_MODES: readonly SpaceLauncherMode[] = [
  {
    key: 'multiplayer',
    group: 'play',
    subject: 'matchmaking',
    title: 'Find a match',
    testId: 'space-mode-multiplayer',
  },
  {
    key: 'vs-human',
    group: 'play',
    subject: 'friends',
    title: 'Play with friends',
    testId: 'space-mode-vs-human',
  },
  {
    key: 'vs-bot',
    group: 'play',
    subject: 'automation',
    title: 'Play a bot',
    testId: 'space-mode-vs-bot',
  },
  {
    key: 'tournaments',
    group: 'play',
    subject: 'tournaments',
    title: 'Tournaments',
    testId: 'space-mode-tournaments',
  },
  {
    key: 'puzzle-library',
    group: 'puzzles',
    subject: 'archive',
    title: 'Puzzle Packs',
    testId: 'space-mode-puzzle-library',
  },
  {
    key: 'puzzle',
    group: 'puzzles',
    subject: 'puzzle',
    title: 'Puzzle Feed',
    testId: 'space-mode-puzzle',
  },
  {
    key: 'daily',
    group: 'puzzles',
    subject: 'calendar',
    title: 'Daily Puzzle',
    testId: 'space-mode-daily',
  },
  {
    key: 'classroom',
    group: 'support',
    subject: 'rules',
    title: 'How to play',
    testId: 'space-mode-classroom',
  },
  {
    key: 'history',
    group: 'support',
    subject: 'history',
    title: 'History and stats',
    testId: 'space-mode-history',
  },
  {
    key: 'settings',
    group: 'support',
    subject: 'settings',
    title: 'Settings',
    testId: 'space-mode-settings',
  },
];

export type SpaceLauncherExampleProps = SpaceExampleSpies & {
  viewpoint: SpaceStoryViewpoint;
  onChoose: (key: string) => void;
};

export default function SpaceLauncherExample(
  props: SpaceLauncherExampleProps
): JSX.Element {
  return (
    <SpaceExampleFrame viewpoint={props.viewpoint}>
      <SpaceStageTemplate {...spaceExampleChrome(props)}>
        <SpaceLauncher
          can={props.viewpoint.can}
          hostName={SPACE_EXAMPLE_HOST_NAME}
          modes={SPACE_EXAMPLE_LAUNCHER_MODES}
          onChoose={
            props.viewpoint.can.chooseGame && !props.viewpoint.readOnly
              ? (key) => props.onChoose(key)
              : undefined
          }
          testIds={{ modes: 'space-modes' }}
        />
      </SpaceStageTemplate>
    </SpaceExampleFrame>
  );
}
