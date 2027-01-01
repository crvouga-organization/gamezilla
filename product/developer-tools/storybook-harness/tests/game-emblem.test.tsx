import { expect, test } from 'bun:test';
import { games } from '@product/game-ui-client/fixtures/game-ids';
import { GameModeCard } from '@product/game-ui-client/game-lobby';
import { GameSearchStage } from '@product/game-ui-client/game-search-stage';
import { GamePicture, gameMotif } from '@product/game-ui-client/game-tile';
import { SpaceLauncher } from '@product/space-ui-client/space-launcher';
import { renderUi } from './render';
import { HOST_CAN } from './space-test-fixtures';

test.each(Object.values(games))(
  '%s keeps one illustration across the picker, heading, search, shortcut and game menu item',
  (id) => {
    const { container } = renderUi(() => (
      <>
        <GamePicture game={id} />
        <GameModeCard gameId={id} title={id} eyebrow="Game" />
        <GameSearchStage
          title="Searching"
          description={id}
          elapsed="1 second"
          motif={gameMotif(id)}
        />
        <SpaceLauncher
          controlsPainted
          can={HOST_CAN}
          hostName="host"
          present={1}
          games={[{ key: id, name: id, players: { counts: [2], bots: true } }]}
          quickActions={[
            { key: id + '-play', gameKey: id, screen: 'play', title: 'Play' },
          ]}
          onAction={() => {}}
          onChoose={() => {}}
        />
      </>
    ));
    const tiles = container.querySelectorAll('[data-component="GameTile"]');
    expect(tiles).toHaveLength(5);
    const images = Array.from(tiles, (tile) => {
      expect(tile).toHaveAttribute('aria-hidden', 'true');
      expect(tile.querySelector('img, image, canvas')).toBeNull();
      const art = tile.querySelector('svg[data-art]');
      expect(art).not.toBeNull();
      return art?.outerHTML;
    });
    expect(new Set(images).size).toBe(1);
  }
);
