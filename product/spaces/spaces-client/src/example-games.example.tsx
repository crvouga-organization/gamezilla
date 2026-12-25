import type { GameClientDefinition } from '@libs/spaces-shared-ts/game';
import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import { Empty } from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import { GameScreenProvider, useVisitedGameScreen } from './use-game-screen';

const GAME = {
  id: 'example-puzzle',
  title: 'Path Finder',
  caption: 'Connect every pair',
  players: 1,
  bots: false,
  actions: [{ kind: 'puzzle-packs', screen: 'puzzle-library' }],
} satisfies Omit<GameClientDefinition, 'MainMenu'>;

function ExampleGameMenu(props: {
  readonly onBackToGames: () => void;
}): JSX.Element {
  const navigation = useVisitedGameScreen();
  return (
    <Empty
      subject="games"
      scope="section"
      title={GAME.title}
      body={GAME.caption}
      action={{
        label: 'Solve puzzles',
        onClick: () => navigation.show('puzzle-library'),
      }}
      secondaryAction={{
        label: 'Back to games',
        onClick: () => props.onBackToGames(),
      }}
    />
  );
}

export const EXAMPLE_GAME: GameClientDefinition = {
  ...GAME,
  MainMenu: (props) => (
    <GameScreenProvider game={GAME.id}>
      <ExampleGameMenu onBackToGames={props.onBackToGames} />
    </GameScreenProvider>
  ),
};

const NotDownloaded = deferredComponent(
  (): Promise<{ readonly Menu: () => JSX.Element }> =>
    Promise.reject(new TypeError('Importing a module script failed.')),
  'Menu'
);

export const NOT_DOWNLOADED_GAME: GameClientDefinition = {
  ...GAME,
  MainMenu: () => <NotDownloaded />,
};
