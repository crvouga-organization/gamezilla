import {
  type Competitor,
  type MatchVerdict,
  Outcome,
} from '@pkgs/game-ui-client-ts/game-result/completion';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

export type MultiplayerResultShown = {
  readonly verdict: MatchVerdict;
  readonly title: JSX.Element;
  readonly caption?: JSX.Element | undefined;
  readonly rating?: JSX.Element | undefined;
  readonly players?: readonly [Competitor, Competitor] | undefined;
};

export function MultiplayerResultCard(props: {
  readonly result: MultiplayerResultShown | undefined;
  readonly review?: JSX.Element;
}): JSX.Element {
  return (
    <Show when={props.result}>
      {(result) => (
        <Outcome
          activity="match"
          verdict={result().verdict}
          title={result().title}
          explanation={result().caption}
          players={result().players}
          rating={result().rating}
          review={props.review}
          testId="multiplayer-announcement"
        />
      )}
    </Show>
  );
}
