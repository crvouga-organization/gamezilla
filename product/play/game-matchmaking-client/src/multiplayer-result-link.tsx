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
import { multiplayerLinkRoute } from '@product/game-matchmaking-shared/multiplayer-link';
import { multiplayerSides } from '@product/game-matchmaking-shared/multiplayer-roster';
import { createFinishedMatches } from '@product/game-session-client/history-pagination';
import { usePrivateMatchData } from '@product/game-session-client/use-private-match-data';
import { PlaySession } from '@product/game-ui-client/game-activity';
import { TurnActions } from '@product/game-ui-client/game-command';
import { useDecisionRead } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { useEnsureGamesLoaded } from '@product/spaces-client/game-registry-source';
import {
  useGamePresentation,
  useTurnGames,
} from '@product/turn-game-client/turn-games-context';
import { createMemo, onSettled, Show } from 'solid-js';
import { MultiplayerBoard } from './multiplayer-board';
import { multiplayerResultShown } from './multiplayer-outcome';
import { MultiplayerStagePlace } from './multiplayer-place-frame';
import { MultiplayerResultCard } from './multiplayer-result-card';
import { timeControlText } from './time-control-name';
import { useOwnBoard } from './use-own-board';

type ResultTarget = { readonly gameId: string; readonly matchId: string };

function MissingResult(props: { pending: boolean }) {
  const router = useRouter();
  return (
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
  );
}

function CurrentMatchAction(props: { owner: string }) {
  const router = useRouter();
  const rules = useTurnGames();
  const current = createQuery(
    () => sql<Pick<MultiplayerGame, 'fen' | 'outcome'>>`
      SELECT g.fen, g.outcome FROM chess_multiplayer_players AS p
      JOIN chess_multiplayer_games AS g ON g.id = p.game_id
      WHERE p.owner_id = ${props.owner} AND p.deleted_at IS NULL AND g.deleted_at IS NULL
        AND (g.white_id = p.owner_id OR g.black_id = p.owner_id
          OR g.red_id = p.owner_id OR g.blue_id = p.owner_id)
        AND (g.outcome = 'ongoing' OR NOT EXISTS (
          SELECT 1 FROM chess_opponent_searches AS s
          WHERE s.owner_id = p.owner_id AND s.standing = 'waiting' AND s.deleted_at IS NULL))`
  );
  const target = createMemo(() => {
    if (current.isLoading() || current.rows().length !== 1) return;
    const row = current.rows()[0];
    if (!row) return;
    const id = findPositionRules(rules, row.fen)?.id;
    if (id === undefined || !rules.offers(id, 'matchmaking')) return;
    return {
      href: multiplayerLinkRoute(id),
      active: row.outcome === 'ongoing',
    };
  });
  return (
    <Show when={target()}>
      {(match) => (
        <TurnActions scope="result">
          <Action
            purpose="alternative"
            label={
              match().active ? (
                <Trans>Open current match</Trans>
              ) : (
                <Trans>Open latest match</Trans>
              )
            }
            run={() => router.push(match().href)}
          />
        </TurnActions>
      )}
    </Show>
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
            dataSet={{ testid: 'multiplayer-result-notifications' }}
            run={() => router.replace('/notifications')}
          />
        }
        commands={<CurrentMatchAction owner={props.owner} />}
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
  const pending = () =>
    matches.isLoading() ||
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
      {(match) => <PastResult game={match} owner={props.owner} />}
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
    <Page
      purpose="workbench"
      route="multiplayer-result-link"
      trail={[{ name: <Trans>Game result</Trans> }]}
    >
      <Show
        when={owner()}
        keyed
        fallback={<MissingResult pending={pending()} />}
      >
        {(id) => (
          <OwnedResult
            owner={id}
            gameId={props.gameId}
            matchId={props.matchId}
          />
        )}
      </Show>
    </Page>
  );
}
