import { Trans } from '@platform/lingui-solid-client/macro';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { BoardMoves, type MoveMenuProps } from './game-screen/index';
import { GameSection } from './game-section/index';

type Topic =
  | {
      topic: 'standings' | 'private-setup' | 'match-moves' | 'session-moves';
    }
  | { topic: 'progress'; subject: JSX.Element };

const chapters = {
  standings: { testid: 'profile-match-leaderboard' },
  'private-setup': undefined,
  'session-moves': {
    component: 'GameSessionReview',
    testid: 'game-session-record',
  },
  'match-moves': undefined,
  progress: { testid: 'puzzle-attempt-panel' },
};

function chapterName(request: Topic): JSX.Element {
  if (request.topic === 'progress') return request.subject;
  return {
    standings: <Trans>Match leaderboard</Trans>,
    'match-moves': <Trans>Moves</Trans>,
    'session-moves': <Trans>Moves</Trans>,
    'private-setup': <Trans>Private setups</Trans>,
  }[request.topic];
}

function GameChapter(props: Topic & { children: JSX.Element }): JSX.Element {
  return (
    <GameSection
      title={chapterName(props)}
      description={
        props.topic === 'private-setup' ? (
          <Trans>
            Each side chooses a private setup before the first move.
          </Trans>
        ) : undefined
      }
      dataSet={chapters[props.topic]}
    >
      {props.children}
    </GameSection>
  );
}

/** Associate supplemental information with its topic in the current game. */
export function GameInformation(
  props:
    | (Topic & { children: JSX.Element })
    | (MoveMenuProps & { topic: 'move-history' })
): JSX.Element {
  return (
    <Show
      when={props.topic === 'move-history' ? props : undefined}
      fallback={
        <Show when={props.topic !== 'move-history' ? props : undefined}>
          {(chapter) => <GameChapter {...chapter()} />}
        </Show>
      }
    >
      {(menu) => <BoardMoves {...menu()} />}
    </Show>
  );
}
