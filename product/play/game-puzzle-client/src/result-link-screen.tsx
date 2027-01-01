import { t } from '@lingui/core/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  useLocalSearchParams,
  useRouter,
} from '@platform/ui-semantic-client/semantic-navigation';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import { Empty } from '@platform/ui-semantic-client/semantic-state';
import {
  GameActivity,
  Playfield,
  PlaySession,
} from '@product/game-ui-client/game-activity';
import { PLAY_PATH } from '@product/quick-play-client/quick-play-kind';
import { useGamesRegistry } from '@product/spaces-client/games-registry-context';
import type { GameClientDefinition } from '@product/spaces-shared/game';
import { useTurnGames } from '@product/turn-game-client/turn-games-context';
import { createMemo, Show } from 'solid-js';
import { readBoard } from './result-board';
import { usePrepareGames } from './use-prepare-games';

type Board = NonNullable<GameClientDefinition['presentation']>['Board'];

type ResultBoard = {
  title: string;
  position: string;
  Board: Board;
  gameId: string;
};

function SharedPosition(
  props: ResultBoard & { play: (href: string) => void }
) {
  return (
    <GameActivity activity="result" name={null} facts={t`Final position`}>
      <PlaySession
        task="practice"
        commands={
          <Action
            purpose="primary"
            label={t`Play ${props.title}`}
            run={() => props.play(`${PLAY_PATH}/${props.gameId}`)}
            dataSet={{ testid: 'play-shared-game' }}
          />
        }
      >
        <Playfield source="practice">
          <props.Board
            position={props.position}
            orientation="white"
            interactive={false}
            replay
            sound={false}
            hand={null}
            setup={null}
            committed={[]}
            commitment={null}
            syncKey={0}
            onAction={() => undefined}
            testId="shared-final-position"
          />
        </Playfield>
      </PlaySession>
    </GameActivity>
  );
}

export function ResultLinkScreen() {
  usePrepareGames();
  const params = useLocalSearchParams<{ board?: string }>();
  const router = useRouter();
  const games = useGamesRegistry();
  const rules = useTurnGames();
  const target = createMemo(() => {
    const board = readBoard(params().board ?? '');
    if (!board) return null;
    const game = games.find((g) => g.id === board.gameId);
    const entry = rules.games.find((g) => g.rules.id === board.gameId);
    if (!game?.presentation || !entry?.rules.recognizes(board.position))
      return null;
    return { ...board, title: game.title, Board: game.presentation.Board };
  });
  return (
    <ResultLinkScreenView
      target={target()}
      pending={!games.length || !rules.games.length}
      onGoHome={() => router.replace('/')}
      onPlay={(href) => router.push(href)}
    />
  );
}

/**
 * Show a validated shared position as a read-only board with a way to start
 * a new game. Without a position, show loading while games are pending and
 * offer a return home once the link is known to be unavailable.
 */
export function ResultLinkScreenView(props: {
  target: ResultBoard | null;
  pending: boolean;
  onGoHome: () => void;
  onPlay: (href: string) => void;
}) {
  return (
    <Page
      purpose="workbench"
      route="result-link"
      trail={[
        { name: t`Spaces`, href: '/' },
        { name: props.target?.title ?? t`Shared game` },
      ]}
    >
      <Show
        when={props.target}
        keyed
        fallback={
          <Empty
            scope="page"
            subject="history"
            read={{ pending: props.pending }}
            title={t`This position is unavailable`}
            body={t`Check that you opened the whole link.`}
            action={{
              label: t`Go to home`,
              onClick: props.onGoHome,
              dataSet: { testid: 'result-link-home' },
            }}
          />
        }
      >
        {(board) => (
          <SharedPosition
            Board={board.Board}
            position={board.position}
            title={board.title}
            gameId={board.gameId}
            play={props.onPlay}
          />
        )}
      </Show>
    </Page>
  );
}
