import { useDenialView } from '@libs/permissions-client-ts/denial-surface';
import { useDecision } from '@libs/permissions-client-ts/use-can';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import type { Href } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import { useRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import type { JSX } from '@solidjs/web';
import { denialWithWayForward } from './catalogue-denial';
import {
  type CatalogueGameEntry,
  CatalogueGamesScreenView,
} from './catalogue-games-screen-view';

/**
 * The choice of game for loading puzzle catalogues, as a page under
 * administration: each row opens the game's loader at `gamePath(id)`.
 */
export function CatalogueGamesRoute(props: {
  readonly administration: Href;
  readonly games: readonly CatalogueGameEntry[];
  readonly gamePath: (gameId: string) => Href;
}): JSX.Element {
  const { t } = useLingui();
  const router = useRouter();
  const decision = useDecision(PERMISSION.puzzlesManage);
  const denial = useDenialView({
    get decision() {
      return decision();
    },
  });
  return (
    <CatalogueGamesScreenView
      administration={props.administration}
      games={props.games}
      denial={
        decision().allowed
          ? undefined
          : denialWithWayForward(denial(), {
              body: t`Ask an administrator for puzzle team access.`,
              action: {
                label: t`Back to Administration`,
                onPress: () => router.push(props.administration),
              },
            })
      }
      onOpen={(gameId) => router.push(props.gamePath(gameId))}
    />
  );
}
