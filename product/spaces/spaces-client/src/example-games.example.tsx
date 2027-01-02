import { deferredComponent } from '@platform/async-client/deferred-component';
import { Empty } from '@platform/ui-semantic-client/semantic-state';
import { capabilityIdsMap } from '@product/spaces-shared/capability';
import type { GameClientDefinition } from '@product/spaces-shared/game';
import type { SpaceModeDefinition } from '@product/spaces-shared/space-mode';
import type { JSX } from '@solidjs/web';
import { SpaceGameSelect } from './game-setup-mode';

function ExamplePuzzlePacksMode(props: {
  readonly title: string;
  readonly caption: string;
  readonly onOpenBuild: () => void;
  readonly onBack: () => void;
}): JSX.Element {
  return (
    <>
      <SpaceGameSelect />
      <Empty
        subject="games"
        scope="section"
        title={props.title}
        body={props.caption}
        action={{
          label: 'Create puzzles',
          onClick: props.onOpenBuild,
        }}
        secondaryAction={{
          label: 'Back to modes',
          onClick: props.onBack,
        }}
      />
    </>
  );
}

const EXAMPLE_PACKS_MODE: SpaceModeDefinition = {
  id: 'puzzle-library',
  order: 40,
  group: 'puzzles',
  subject: 'archive',
  label: () => 'Puzzle Packs',
  requiredCapabilities: ['puzzle-packs'],
  offlineCapable: true,
  Render: (props) => (
    <ExamplePuzzlePacksMode
      title={props.game.title}
      caption={props.game.caption ?? ''}
      onOpenBuild={() => props.navigation.show('puzzle-build')}
      onBack={props.navigation.backToModes}
    />
  ),
};

const NotDownloaded = deferredComponent(
  (): Promise<{ readonly Menu: () => JSX.Element }> =>
    Promise.reject(new TypeError('Importing a module script failed.')),
  'Menu'
);

const NOT_DOWNLOADED_MODE: SpaceModeDefinition = {
  ...EXAMPLE_PACKS_MODE,
  Render: () => <NotDownloaded />,
};

const BASE_GAME = {
  id: 'example-puzzle',
  title: 'Path Finder',
  caption: 'Connect every pair',
  players: 1,
  bots: false,
  actions: [{ kind: 'puzzle-packs', screen: 'puzzle-library' }],
  capabilities: capabilityIdsMap(['puzzle-packs']),
} satisfies GameClientDefinition;

export const EXAMPLE_GAME: GameClientDefinition = {
  ...BASE_GAME,
  modes: [EXAMPLE_PACKS_MODE],
};

export const NOT_DOWNLOADED_GAME: GameClientDefinition = {
  ...BASE_GAME,
  modes: [NOT_DOWNLOADED_MODE],
};
