import {
  type Rank,
  Standings,
} from '@platform/game-ui-client/game-result/completion';
import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';
import { FrameHolderAvatar } from './game-frame-people';
import type { FramePeople, FrameResult } from './game-frame-view-types';

export function FrameResultView(props: {
  readonly result: FrameResult;
  readonly people?: FramePeople | undefined;
}): JSX.Element {
  const rows = createMemo((): readonly Rank[] =>
    props.result.standings.map((standing) => ({
      id: standing.id,
      place: standing.place,
      name: standing.name,
      score: standing.score,
      you: standing.you,
      testId: standing.testId,
      avatar: (
        <FrameHolderAvatar
          holder={standing.holder}
          plainName={standing.name}
          purpose="seat"
          people={props.people}
        />
      ),
      readiness:
        standing.readiness === null
          ? null
          : {
              label: <>{standing.readiness.label}</>,
              ready: standing.readiness.ready,
            },
    }))
  );
  return (
    <Standings
      results={rows()}
      scoreLabel={props.result.scoreLabel}
      unfinished={props.result.stopped}
      testId="game-session-result"
    />
  );
}
