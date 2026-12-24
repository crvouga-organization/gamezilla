import { useGamesRegistry } from '@product/spaces-client/games-registry-context';
import { plural } from '@lingui/core/macro';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { createMemo } from 'solid-js';

export function useProfileMatchGame() {
  const games = useGamesRegistry();
  const { i18n, t } = useLingui();
  const clients = createMemo(() => {
    i18n();
    return games.map(({ id, mode, players, presentation, title }) => ({
      id,
      mode,
      players,
      name: presentation?.name() ?? title,
    }));
  });
  return (id: string | null) => {
    const client = clients().find((game) => game.id === id);
    if (!client) return { id, name: t`Matched game` };
    const { name, mode, players } = client;
    if (!mode) return { id, name };
    const siblings = clients().filter(
      (game) =>
        game.id !== id && game.mode?.game === mode.game && game.name === name
    );
    if (!siblings.length) return { id, name, modeName: name };
    const detail =
      players && !siblings.some((game) => game.players === players)
        ? plural(players, { one: '# player', other: '# players' })
        : mode.name;
    const modeName = t`${name} · ${detail}`;
    return { id, name: modeName, modeName };
  };
}
