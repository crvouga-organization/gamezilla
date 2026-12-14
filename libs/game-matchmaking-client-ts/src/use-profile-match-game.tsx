import { useGamesRegistry } from '@libs/spaces-client-ts/games-registry-context';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';

export function useProfileMatchGame() {
  const clients = new Map(useGamesRegistry().map((game) => [game.id, game]));
  const { t } = useLingui();
  return (id: string | null) => {
    const client = clients.get(id ?? '');
    return {
      id,
      name: client?.presentation?.name() ?? client?.title ?? t`Matched game`,
    };
  };
}
