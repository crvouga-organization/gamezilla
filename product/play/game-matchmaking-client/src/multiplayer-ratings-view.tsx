import { Trans } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import { Pace } from '@platform/ui-semantic-client/semantic-session';

import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import {
  MultiplayerRatingFigure,
  MultiplayerRatingGameCount,
  MultiplayerRatingGames,
  MultiplayerRatingPoolName,
  type MultiplayerRatingView,
} from './multiplayer-ratings';
/** Ratings and game counts in setup or clock help. */
export function MultiplayerRatingsView(props: {
  readonly ratings: readonly MultiplayerRatingView[];
  readonly modeName?: string | undefined;
}): JSX.Element {
  return (
    <Collection
      scope="topic"
      title={
        <Show when={props.modeName} fallback={<Trans>Your ratings</Trans>}>
          {(mode) => <Trans>Your ratings · {mode()}</Trans>}
        </Show>
      }
    >
      <For each={props.ratings}>
        {(rating) => (
          <Entry
            behavior="read"
            identity={<Pace subject="rating" pool={rating.pool} />}
            subject="creation"
            title={<MultiplayerRatingPoolName pool={rating.pool} />}
            description={
              rating.pool === 'game' ? (
                <MultiplayerRatingGames rating={rating} />
              ) : (
                <MultiplayerRatingGameCount rating={rating} />
              )
            }
            value={
              <Phrase
                purpose="statistic"
                testId={`multiplayer-rating-${rating.pool}-value`}
              >
                <MultiplayerRatingFigure rating={rating} />
              </Phrase>
            }
            dataSet={{ testid: `multiplayer-rating-${rating.pool}` }}
          />
        )}
      </For>
    </Collection>
  );
}
