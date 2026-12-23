import { Handles } from '@product/test-ids-shared/handles';
import { Trans } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Activity } from '@platform/ui-semantic-client/semantic-session';
import { Subject } from '@platform/ui-semantic-client/semantic-state';

import type { JSX } from '@solidjs/web';
import { SHARED_GAME_SCREEN } from './shared-game-screens';

export type GameHistoryHomeScreenViewProps = {
  /** Opens one of the looks back by its key in the space. */
  readonly onOpen: (screen: string) => void;
};

/**
 * History and stats for a game offering both played games and puzzles,
 * presentational: a hub whose rows lead to the games' history and to the
 * puzzle stats, each a screen of its own. Each row names its control like
 * a menu choice (`game-choice-<screen>`).
 */
export function GameHistoryHomeScreenView(
  props: GameHistoryHomeScreenViewProps
): JSX.Element {
  return (
    <Activity
      purpose="task"
      route="game-history-home"
      title={<Trans>History and stats</Trans>}
      description={<Trans>Look back at your games and puzzles.</Trans>}
      dataSet={{ testid: 'game-history-home' }}
    >
      <Collection scope="topic">
        <Entry
          behavior="open"
          identity={<Subject subject="history" />}
          title={<Trans>Game history</Trans>}
          description={<Trans>Review your games, wins and draws</Trans>}
          run={() => props.onOpen(SHARED_GAME_SCREEN.historyGames)}
          dataSet={{
            testid: Handles.gameChoice(SHARED_GAME_SCREEN.historyGames),
          }}
        />
        <Entry
          behavior="open"
          identity={<Subject subject="stats" />}
          title={<Trans>Puzzle stats</Trans>}
          description={<Trans>Puzzle rating trend and game log</Trans>}
          run={() => props.onOpen(SHARED_GAME_SCREEN.puzzleStats)}
          dataSet={{
            testid: Handles.gameChoice(SHARED_GAME_SCREEN.puzzleStats),
          }}
        />
      </Collection>
    </Activity>
  );
}
