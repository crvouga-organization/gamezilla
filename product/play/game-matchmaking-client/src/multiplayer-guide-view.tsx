import { Trans } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { SearchGuide } from '@product/game-ui-client/game-menu-screen';

import type { JSX } from '@solidjs/web';

/** What a search does, in three short points, available from setup. */
export function MultiplayerGuideView(props: {
  children: JSX.Element;
}): JSX.Element {
  return (
    <SearchGuide>
      <Collection
        scope="topic"
        title={<Trans>How it works</Trans>}
        dataSet={{ testid: 'multiplayer-guide-points' }}
      >
        <Entry
          behavior="read"
          topic="ratedPlay"
          title={<Trans>Casual or rated, you choose</Trans>}
          description={
            <Trans>
              A match is rated only when everyone in it chose Rated. Then your
              rating moves once.
            </Trans>
          }
        />
        <Entry
          behavior="read"
          topic="takeBreak"
          title={<Trans>Stop whenever you like</Trans>}
          description={
            <Trans>A search waits until you stop it or are matched.</Trans>
          }
        />
        <Entry
          behavior="read"
          topic="playTogether"
          title={<Trans>Only people you can play</Trans>}
          description={
            <Trans>Never someone you've blocked, or who blocked you.</Trans>
          }
        />
      </Collection>
      {props.children}
    </SearchGuide>
  );
}
