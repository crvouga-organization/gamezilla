import { assert } from '@platform/assert-shared/singleton';
import { Trans } from '@platform/lingui-solid-client/macro';
import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import {
  findPositionRules,
  isTurnRules,
} from '@platform/turn-game-shared/game-capabilities';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { keptSessionOf } from '@product/game-session-app-module-shared/finished-sessions';
import { seatedIn } from '@product/game-session-app-module-shared/finished-sessions-query';
import { Playfield } from '@product/game-ui-client/game-activity';
import { GameSubject } from '@product/game-ui-client/game-subject';
import { useEnsureGamesLoaded } from '@product/spaces-client/game-registry-source';
import {
  useGamePresentation,
  useTurnGames,
} from '@product/turn-game-client/turn-games-context';
import { createMemo, dynamicComponent, onSettled, Show } from 'solid-js';

type Finish = {
  side: GameSide;
  fen: string | null;
  record: string | null;
};

export function personalPositionQuery(owner: string, key: string) {
  assert.ok(owner.length > 0, 'a personal result needs an account or guest');
  const side = sql`CASE WHEN white_id = ${owner} THEN 'white'
    WHEN black_id = ${owner} THEN 'black'
    WHEN red_id = ${owner} THEN 'red' ELSE 'blue' END`;
  if (key.startsWith('space:')) {
    return sql<Finish>`SELECT ${side} AS side, NULL AS fen, record
      FROM game_finished_sessions WHERE id = ${key.slice('space:'.length)}
      AND ${seatedIn(owner)} AND deleted_at IS NULL`;
  }
  assert.ok(
    key.startsWith('match:'),
    'only local finishes have a stored position'
  );
  return sql<Finish>`SELECT ${side} AS side, fen, NULL AS record
    FROM chess_multiplayer_games WHERE id = ${key.slice('match:'.length)}
    AND ${seatedIn(owner)} AND deleted_at IS NULL AND outcome NOT IN ('aborted','ongoing')`;
}

function FinalBoard(props: { position: string; side: GameSide }) {
  const games = useTurnGames();
  const present = useGamePresentation();
  onSettled(useEnsureGamesLoaded());
  const game = createMemo(() => {
    const rules = findPositionRules(games, props.position);
    if (!rules || !isTurnRules(rules) || rules.hands || rules.setup) return;
    return present(props.position);
  });
  return (
    <Show when={game()}>
      {(shown) => {
        const Board = dynamicComponent(() => shown().Board);
        return (
          <GameSubject gameId={shown().id}>
            <Narrative purpose="metadata">
              <Trans>Final position</Trans>
            </Narrative>
            <Playfield source="practice">
              <Board
                position={props.position}
                finalPosition={props.position}
                orientation={props.side}
                interactive={false}
                sound={false}
                replay
                completedReplay
                syncKey={0}
                onAction={() => {}}
                setup={null}
                hand={null}
                committed={[]}
                commitment={null}
                testId="personal-final-board"
              />
            </Playfield>
          </GameSubject>
        );
      }}
    </Show>
  );
}

export function PersonalPosition(props: { owner: string; id: string }) {
  const query = createQuery(() => personalPositionQuery(props.owner, props.id));
  const finish = createMemo(() => {
    const row = query.rows()[0];
    if (!row || query.isLoading()) return;
    const position = row.fen ?? keptSessionOf(row)?.fen;
    return position ? { position, side: row.side } : undefined;
  });
  return (
    <Show when={finish()}>
      {(board) => (
        <FinalBoard position={board().position} side={board().side} />
      )}
    </Show>
  );
}
