import { useGamesRegistry } from '@libs/spaces-client-ts/games-registry-context';
import { GAME_TILE_MOTIFS } from '@pkgs/game-ui-client-ts/game-tile';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { createMemo } from 'solid-js';

export function useProfileMatchGame() {
  const games = useGamesRegistry();
  const clients = createMemo(
    () => new Map(games.map((game) => [game.id, game]))
  );
  const { t } = useLingui();
  return (id: string | null) => {
    const client = clients().get(id ?? '');
    return {
      id,
      name: client?.presentation?.name() ?? client?.title ?? t`Matched game`,
      motif: GAME_TILE_MOTIFS.find((motif) => motif === client?.motif),
    };
  };
}
