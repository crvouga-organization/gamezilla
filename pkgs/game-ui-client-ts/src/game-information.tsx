import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import type { JSX } from '@solidjs/web';
import { GameSection } from './game-section/index';

type Topic =
  | {
      topic:
        | 'standings'
        | 'rules'
        | 'private-setup'
        | 'match-moves'
        | 'session-moves';
    }
  | { topic: 'progress'; subject: JSX.Element };

const chapters = {
  standings: { testid: 'profile-match-leaderboard' },
  rules: { testid: 'game-session-setup-options' },
  'private-setup': undefined,
  'session-moves': {
    component: 'GameSessionReview',
    testid: 'game-session-record',
  },
  'match-moves': undefined,
  progress: { testid: 'puzzle-attempt-panel' },
};

function chapterName(request: Topic): JSX.Element {
  switch (request.topic) {
    case 'rules':
      return <Trans>Options</Trans>;
    case 'standings':
      return <Trans>Match leaderboard</Trans>;
    case 'match-moves':
    case 'session-moves':
      return <Trans>Moves</Trans>;
    case 'private-setup':
      return <Trans>Private setups</Trans>;
    case 'progress':
      return request.subject;
  }
}

/** Associate supplemental information with its topic in the current game. */
export function GameInformation(
  props: Topic & { children: JSX.Element }
): JSX.Element {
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
