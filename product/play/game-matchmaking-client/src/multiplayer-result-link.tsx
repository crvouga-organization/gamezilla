import { Trans } from '@platform/lingui-solid-client/macro';
import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { findPositionRules } from '@platform/turn-game-shared/game-capabilities';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import { Empty } from '@platform/ui-semantic-client/semantic-state';
import { useMyId } from '@product/auth-client/use-current-user';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { stakesOf } from '@product/game-matchmaking-shared/match-choice';
import { multiplayerSides } from '@product/game-matchmaking-shared/multiplayer-roster';
import { createFinishedMatches } from '@product/game-session-client/history-pagination';
import { usePrivateMatchData } from '@product/game-session-client/use-private-match-data';
import { PlaySession } from '@product/game-ui-client/game-activity';
import { useDecisionRead } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { useEnsureGamesLoaded } from '@product/spaces-client/game-registry-source';
import {
  useGamePresentation,
  useTurnGames,
} from '@product/turn-game-client/turn-games-context';
import { createMemo, onSettled, Show, untrack } from 'solid-js';
import { MultiplayerBoard } from './multiplayer-board';
import { MultiplayerLinkScreen } from './multiplayer-link-screen';
import { multiplayerResultShown } from './multiplayer-outcome';
import { MultiplayerStagePlace } from './multiplayer-place-frame';
import { MultiplayerResultCard } from './multiplayer-result-card';
import { timeControlText } from './time-control-name';
import { useOwnBoard } from './use-own-board';

type ResultTarget = { readonly gameId: string; readonly matchId: string };

function MissingResult(props: { pending: boolean }) {
  const router = useRouter();
  return (
    <Page
      purpose="document"
      route="multiplayer-result-link"
      trail={[{ name: <Trans>Game result</Trans> }]}
    >
      <Empty
        scope="page"
        subject="history"
        read={{ pending: props.pending }}
        title={<Trans>This game result is unavailable</Trans>}
        body={
          <Trans>
            Sign in with the account you used to play this game and connect to
            sync your results.
          </Trans>
        }
        action={{
          label: <Trans>Go to Spaces</Trans>,
          onClick: () => router.replace('/'),
        }}
      />
    </Page>
  );
}

function PastResult(props: { game: MultiplayerGame; owner: string }) {
  const router = useRouter();
  const sync = useSyncEngine();
  const presentation = useGamePresentation();
  const view = useOwnBoard(() => props.game);
  const privateData = usePrivateMatchData(
    () => props.owner,
    () => [props.game]
  );
  const own = () => privateData.byGame().get(props.game.id);
  return (
    <MultiplayerStagePlace
      stage="finished"
      boardPending={privateData.loading()}
      title={presentation(props.game.fen).name()}
      clock={timeControlText(props.game.time_control)}
      stakes={stakesOf(props.game)}
    >
      <PlaySession
        task="match-result"
        seats={multiplayerSides(props.game).length}
        outcome={
          <MultiplayerResultCard
            result={multiplayerResultShown(props.game, props.owner)}
          />
        }
        next={
          <Action
            purpose="primary"
            label={<Trans>Notifications</Trans>}
            run={() => router.replace('/notifications')}
          />
        }
        commands={null}
      >
        <MultiplayerBoard
          game={props.game}
          myId={props.owner}
          room={null}
          connected={sync.status().online}
          moving={false}
          reviewing
          syncKey={0}
          arrival={null}
          view={view}
          ownSetup={own()?.setup ?? null}
          ownHand={own()?.hand ?? null}
          onMove={async () => undefined}
        />
      </PlaySession>
    </MultiplayerStagePlace>
  );
}

function OwnedResult(props: ResultTarget & { owner: string }) {
  const rules = useTurnGames();
  const sync = useSyncEngine();
  const startedSynced = untrack(
    () => sync.status().online && sync.status().hasSynced
  );
  const ensureGames = useEnsureGamesLoaded();
  onSettled(ensureGames);
  const matches = createFinishedMatches(
    () => props.owner,
    () => props.gameId,
    {
      namespace: () => rules.capability(props.gameId, 'matchmaking')?.namespace,
      saved: () => [props.matchId],
    },
    createQuery
  );
  const current = createQuery(
    () => sql<{ game_id: string }>`
    SELECT game_id FROM chess_multiplayer_players
    WHERE owner_id = ${props.owner} AND deleted_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM chess_opponent_searches
        WHERE owner_id = ${props.owner} AND standing = 'waiting' AND deleted_at IS NULL)`
  );
  const pending = () =>
    matches.isLoading() ||
    current.isLoading() ||
    (matches.rows().length > 0 && !rules.games.length && sync.status().online);
  const game = createMemo(() => {
    if (pending()) return;
    const row = matches.rows()[0];
    return row?.id === props.matchId &&
      findPositionRules(rules, row.fen)?.id === props.gameId
      ? row
      : undefined;
  });
  return (
    <Show when={game()} keyed fallback={<MissingResult pending={pending()} />}>
      {(match) => (
        <Show
          when={
            startedSynced &&
            sync.status().online &&
            current.rows().length === 1 &&
            current.rows()[0]?.game_id === match.id
          }
          fallback={<PastResult game={match} owner={props.owner} />}
        >
          <MultiplayerLinkScreen gameId={props.gameId} />
        </Show>
      )}
    </Show>
  );
}

export function MultiplayerResultLink(props: ResultTarget) {
  const myId = useMyId();
  const inbox = useDecisionRead(PERMISSION.notificationsReceive);
  const matches = useDecisionRead(PERMISSION.matchmakingView);
  const pending = () => inbox.isLoading() || matches.isLoading();
  const owner = () =>
    !pending() &&
    inbox.decision().allowed &&
    matches.decision().allowed &&
    props.matchId &&
    myId();
  return (
    <Show when={owner()} keyed fallback={<MissingResult pending={pending()} />}>
      {(id) => (
        <OwnedResult owner={id} gameId={props.gameId} matchId={props.matchId} />
      )}
    </Show>
  );
}
