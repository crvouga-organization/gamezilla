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
  MultiplayerRatingGames,
  MultiplayerRatingPoolName,
  type MultiplayerRatingView,
} from './multiplayer-ratings';
/**
 * The person's own rating for a game with no clock to choose, inline on
 * the setup: the game's one rating, the number over how many rated games
 * stand behind it. A game with clock choices says each speed's rating
 * beside that speed instead.
 */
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
            description={<MultiplayerRatingGames rating={rating} />}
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
