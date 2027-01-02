import { Trans } from '@platform/lingui-solid-client/macro';
import { findPositionRules } from '@platform/turn-game-shared/game-capabilities';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import { useMyId } from '@product/auth-client/use-current-user';
import { useCan } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { useSpaceRoomSessionId } from '@product/spaces-client/space-room-context';
import { useSpaceCan } from '@product/spaces-client/use-space-can';

import { useTurnGames } from '@product/turn-game-client/turn-games-context';
import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
import { useCurrentSearch } from './use-current-search';
import {
  useMultiplayerScopeQueries,
  useMultiplayerStandalone,
} from './use-multiplayer-data';
import { holdsBack, useUnfinishedGame } from './use-unfinished-game';

const FIND_OPPONENT_OFFER = 'game-choice-multiplayer-offer';

/**
 * What finding an opponent offers, said under its choice in the game's
 * choices (`data-offer`): seeking for the host who may seek, finishing the
 * unfinished game first (returning to it is offered in place of seeking),
 * or watching the host's search and game for anyone else in the space.
 */
export function FindOpponentOffer(props: {
  readonly gameId?: string | undefined;
  /** What seeking is for, as the game says it. */
  readonly children?: JSX.Element;
}): JSX.Element {
  const myId = useMyId();
  const rules = useTurnGames();
  const { game, isLoading } = useUnfinishedGame();
  const spaceId = useSpaceRoomSessionId();
  const { standalone } = useMultiplayerStandalone(spaceId);
  const spaceSeeks = useSpaceCan(
    () => spaceId() ?? '',
    PERMISSION.matchmakingSeekForSpace
  );
  const canUse = useCan(PERMISSION.matchmakingUse);
  const seeks = () => (standalone() ? canUse() : spaceSeeks());
  const scope = useMultiplayerScopeQueries(myId, spaceId, standalone);
  const search = useCurrentSearch(scope.searches.rows);
  const watchLive = () =>
    !seeks() &&
    scope.games.rows().some((row) => {
      if (row.outcome !== 'ongoing') return false;
      const rulesForGame = findPositionRules(rules, row.fen);
      return props.gameId === undefined
        ? rulesForGame !== undefined
        : rulesForGame?.id === props.gameId;
    });
  const offer = (): string => {
    if (holdsBack(game())) return 'return';
    return seeks() ? 'seek' : 'watch';
  };
  return (
    <Show
      when={!isLoading()}
      fallback={<Phrase purpose="citation">{props.children}</Phrase>}
    >
      <Phrase
        purpose="citation"
        testId={FIND_OPPONENT_OFFER}
        dataSet={{ offer: offer() }}
      >
        <Switch fallback={props.children}>
          <Match when={watchLive()}>
            <Trans>Watch live</Trans>
          </Match>
          <Match when={game()?.kind === 'custom'}>
            <Trans>Finish your game first</Trans>
          </Match>
          <Match when={game()?.kind === 'matched' && holdsBack(game())}>
            <Trans>Finish your matched game first</Trans>
          </Match>
          <Match when={search()?.standing === 'waiting'}>
            <Trans>Searching for an opponent…</Trans>
          </Match>
        </Switch>
      </Phrase>
    </Show>
  );
}
