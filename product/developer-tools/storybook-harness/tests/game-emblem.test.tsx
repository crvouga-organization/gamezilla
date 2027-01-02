import { expect, test } from 'bun:test';
import { games } from '@product/game-ui-client/fixtures/game-ids';
import { GameModeCard } from '@product/game-ui-client/game-lobby';
import { GameSearchStage } from '@product/game-ui-client/game-search-stage';
import { GamePicture, gameMotif } from '@product/game-ui-client/game-tile';
import { renderUi } from './render';

test.each(Object.values(games))(
  '%s keeps one illustration across the picture, mode card, and search stage',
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
      </>
    ));
    const tiles = container.querySelectorAll('[data-component="GameTile"]');
    expect(tiles).toHaveLength(3);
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
