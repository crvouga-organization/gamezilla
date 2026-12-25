import type { PuzzleRecommendationEntry } from '@libs/game-puzzle-shared-ts/recommendations';
import { UserUsername } from '@libs/profile-client-ts/user-username';
import { t } from '@lingui/core/macro';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Contributions } from '@pkgs/ui-semantic-client-ts/semantic-session';

import type { JSX } from '@solidjs/web';
import type { Accessor } from 'solid-js';

function suggestionLabel(entry: PuzzleRecommendationEntry): string {
  return `${entry.from}→${entry.to}`;
}

/**
 * Who suggested which move, in their arrow colour. The viewer's own chip can
 * be withdrawn; everyone else's clears when the host moves on.
 */
export function PuzzleRecommendationLegend(props: {
  entries: Accessor<readonly PuzzleRecommendationEntry[]>;
  myId: string;
  onClearMine: () => void;
}): JSX.Element {
  return (
    <Contributions
      entries={props.entries()}
      title={<Trans>Suggested</Trans>}
      viewer={props.myId}
      author={(entry) => (
        <UserUsername profileId={entry.by} withAt={false} purpose="author" />
      )}
      describe={suggestionLabel}
      withdraw={{
        name: t`Clear my suggestion`,
        run: props.onClearMine,
        testId: 'chess-puzzle-recommendation-clear',
      }}
      testId="chess-puzzle-recommendation-legend"
    />
  );
}
